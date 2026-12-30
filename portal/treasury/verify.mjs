import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {targets,account,inspect,wasm,ready} from '../app/treasury.js';
const json=p=>JSON.parse(readFileSync(p,'utf8'));
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const mapping=d=>d+'/.icp/data/mappings/ic.ids.json';
assert.equal(hash('treasury.wasm'),wasm);
for(const [i,m] of ['app/nice_app','ic-anchor/nice_anchor','release/nice_registry','claims/nice_claims','sol-relay/nice_sol_reads'].entries()){
 const [dir,key]=m.split('/');
 assert.equal(json(mapping('../'+dir))[key],targets[i]);
}
const cmd=process.argv[2];
const id=existsSync(mapping('.'))?json(mapping('.')).nice_treasury:null;
if(existsSync('public.json'))assert.equal(json('public.json').id,id);
if(id)account(id);
if(cmd==='check')process.exit(0);
if(cmd==='id'){console.log(id||'');process.exit(0)}
assert(id,'No local treasury ID');
const x=await inspect(id),s=x.state;
switch(cmd){
 case 'status': console.log(JSON.stringify(x,null,2));break;
 case 'mode': console.log(s.active?'enabled':'paused');break;
 case 'missing':
  assert(!s.busy&&!s.active&&Math.abs(Date.now()/1000-s.last)<3600);
  console.log(targets.filter((_,i)=>s.targets[i].balance==null).join(' '));break;
 case 'configure':
  assert(s.active);
  if(!ready(s))console.warn('Address stays hidden until the first successful automatic scan.');
  writeFileSync('public.json',JSON.stringify({id})+'\n');break;
 case 'site':
  assert(s.active);
  assert.equal(json('public.json').id,id);
  assert(readFileSync('../app/dist/index.html','utf8').includes('"treasury":"'+id+'"'));
  break;
 default:throw Error('Unknown operation');
}
