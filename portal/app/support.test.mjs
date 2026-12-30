import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import pools from './pools.json' with {type:'json'};
const {chromium}=createRequire(import.meta.url)('playwright');
const b=await chromium.launch({channel:'chrome',headless:true});
try{
 const p=await b.newPage({offline:true});p.setDefaultTimeout(5500);
 const errors=[],calls=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))calls.push(r.url())});
 await p.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async x=>window.copied=x}});
  window.reads=[];
  window.fetch=async(url,options)=>{
   window.reads.push(url);
   if(window.offline)throw Error('offline');
   if(!options.body)return Response.json(url.endsWith('height')?100:[{status:{confirmed:true,block_height:95},value:100000},{status:{confirmed:false},value:30000}]);
   const q=JSON.parse(options.body);
   return Response.json({id:q.id,result:q.method==='eth_getBalance'?(window.disagree&&url.includes('blockpi')?'0x1':'0x0'):{value:1000000}});
  };
 });
 await p.goto(new URL('Nice.html',import.meta.url).href);
 await p.click('nav a[href="#support"]');
 const mappings=['app/nice_app','ic-anchor/nice_anchor','claims/nice_claims','sol-relay/nice_sol_reads','release/nice_registry','sponsor/nice_sponsor','autonomous/nice_worker'];
 assert(await p.isHidden('#refreshPools'));
 for(const [i,s] of mappings.entries()){
  const [dir,key]=s.split('/');
  const target=JSON.parse(readFileSync(new URL('../'+dir+'/.icp/data/mappings/ic.ids.json',import.meta.url)))[key];
  await p.selectOption('#service',String(i));
  assert.equal(await p.innerText('#canisterID'),target);
  assert.equal(await p.textContent('#topUp'),'icp canister top-up --amount 1T '+target+' -n ic');
  await p.click('#copyService');
  assert.equal(await p.evaluate(()=>window.copied),target);
 }
 await p.click('#nativePools>summary');
 for(const [c,entry] of Object.entries(pools)){
  await p.getByText('Donate '+c,{exact:true}).click();
  const box=p.locator('.pool').filter({hasText:'Donate '+c});
  assert.equal(await box.locator('code').innerText(),entry.address);
  assert((await box.locator('a').getAttribute('href')).endsWith(entry.address));
  await p.click('#copy'+c);
  assert.equal(await p.evaluate(()=>window.copied),entry.address);
  const d=await box.locator('.poolBody path').getAttribute('d');
  const grid=Array.from({length:33},()=>Array(33).fill('0'));
  for(const [,x,y] of d.matchAll(/M(\d+) (\d+)h1v1h-1z/g))grid[y-4][x-4]='1';
  assert.deepEqual(grid.map(r=>r.join('')),entry.bits);
 }
 for(const width of [1280,768,390,320]){
  await p.setViewportSize({width,height:850});
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),String(width));
 }
 assert.equal(await p.evaluate(()=>window.reads.length),0);
 await p.click('#refreshPools');
 await p.getByText(/3 of 3 pools/).waitFor();
 assert.match(await p.innerText('#fundsBTC'),/0.001 BTC.*19 batches/);
 assert.match(await p.innerText('#fundsSOL'),/0.001 SOL.*1 batch/);
 await p.evaluate(()=>window.disagree=true);await p.click('#refreshPools');
 await p.getByText(/2 of 3 pools/).waitFor();
 assert.match(await p.innerText('#fundsETH'),/unavailable/);
 await p.evaluate(()=>window.offline=true);await p.click('#refreshPools');
 await p.getByText(/0 of 3 pools/).waitFor();
 await p.click('nav a[href="#create"]');await p.waitForSelector('#connect');
 assert.deepEqual(calls,[]);assert.deepEqual(errors,[]);
 console.log('Support page OK: mobile, desktop, QR matrices, clipboard, history, opt-in checks, disagreement, outage and navigation.');
}finally{await b.close()}
