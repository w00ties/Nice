import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {summary,applyChange} from './operations.mjs';
import {panel} from './admin.mjs';
import {probe} from './probe.mjs';
import {moduleHash} from './ic.mjs';
import {createHash} from 'node:crypto';
const read=x=>JSON.parse(readFileSync(new URL(x,import.meta.url)));
const cfg=read('settings.example.json'),prices=read('pricing.json');
const id='ryjl3-tyaaa-aaaaa-aaaba-cai';
test('launch guide, configuration and compiled registry agree',()=>{
 const source=file=>readFileSync(new URL(file,import.meta.url),'utf8');
 assert.equal(createHash('sha256').update(readFileSync(new URL('registry.wasm',import.meta.url))).digest('hex'),moduleHash);
 for(const file of ['MANUAL-LAUNCH.md','icp.yaml']){
  assert(source(file).includes(moduleHash));assert(source(file).includes(cfg.registry));
 }
 for(const file of ['Start-Nice.cmd','Release-Checks.cmd','desk.cmd','wallet.cmd','README.md','admin.js','admin.css','admin.html'])assert(source(file).length>0);
});
test('manual workspace has no automatic task or deployment shortcut',()=>{
 const workspace=read('Nice.code-workspace');
 for(const task of workspace.tasks.tasks){
  assert(!task.runOptions);assert(!/deploy|admit|fulfill|complete|anchor/.test(task.args.join(' ')));
 }
});
test('configuration edits are scoped, versioned and redact endpoint secrets',()=>{
 const revision=summary(cfg,prices).revision;
 const {cfg:c}=applyChange(cfg,prices,{revision,action:'registry',id});
 assert.throws(()=>applyChange(c,prices,{action:'prices',revision}));
 const urls=['https://one.example/hidden-token','https://two.example?secret=hidden-token'];
 const addr='0x'+'11'.repeat(20);
 const {cfg:updated}=applyChange(c,prices,{action:'chain',revision:summary(c,prices).revision,asset:'ETH',address:addr,publisher:addr,urls});
 const view=summary(updated,prices);
 assert(!JSON.stringify(view).includes('hidden-token'));
 assert.equal(view.routes.filter(a=>a[2]).length,1);
 const {prices:next}=applyChange(updated,prices,{action:'prices',revision:view.revision,singleChainCents:100,threeChainCents:200,additionalAddressCents:0});
 assert.equal(next.revision,prices.revision+1);
 assert.equal(next.quoteSeconds,prices.quoteSeconds);
 assert.throws(()=>applyChange(updated,prices,{action:'registry',revision:view.revision,id}));
 assert.throws(()=>applyChange(updated,prices,{action:'chain',revision:view.revision,asset:'BTC',address:'bad',publisher:''}));
});
test('console requires local origin and session, rejects arbitrary paths and commands',async t=>{
 let writes=0;
 const {origin,token,server}=await panel({inventory:()=>({ready:true}),change:()=>++writes,remote:async()=>({height:1})});
 t.after(()=>{server.closeAllConnections();server.close()});
 const post=(p,extra={})=>fetch(origin+p,{method:'POST',headers:{origin,'x-qr-session':token,'content-type':'application/json',...extra},body:'{}'});
 assert.equal((await fetch(origin+'/private/settings.json')).status,403);
 assert.equal((await post('/save',{'x-qr-session':'wrong'})).status,403);
 assert.equal((await post('/save',{origin:'https://example.com'})).status,403);
 assert.equal((await post('/deploy')).status,404);
 assert.equal(writes,0);
 assert.equal((await post('/save')).status,200);assert.equal(writes,1);
 assert.deepEqual(await (await post('/summary')).json(),{ready:true});
 assert.deepEqual(await (await post('/sync')).json(),{height:1});
 assert.match(await (await fetch(origin)).text(),/Registration queue/);
});
test('probe rejects an incorrect chain before enabling live work',async()=>{
 const call=async name=>name==='eth_chainId'?'0x1':{number:'0x100'};
 assert.equal(await probe('ETH',[call,call]),256);
 await assert.rejects(probe('ETH',[call,async()=>'0xaa36a7']));
});
