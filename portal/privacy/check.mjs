import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {CanisterStatus,HttpAgent,Actor} from '@icp-sdk/core/agent';
import {Principal} from '@icp-sdk/core/principal';
import {IDL} from '@icp-sdk/core/candid';
import {owner} from '../app/treasury.js';
import {clean} from './sanitize.mjs';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const read=f=>fs.readFileSync(f),json=f=>JSON.parse(read(f));
const hash=b=>createHash('sha256').update(b).digest('hex');
const modules=json('privacy/modules.json');
const app='hy6rz-3qaaa-aaaae-qkxeq-cai';
const mapping=d=>Object.values(json(d+'/.icp/data/mappings/ic.ids.json'))[0];
assert.equal(mapping('app'),app);
for(const m of modules){
 const b=read(m.file);assert.equal(hash(b),m.next);
 assert.equal(clean(b).count,0);
 if(m.id)assert.equal(mapping(m.file.startsWith('community/')?'sponsor':m.file.split('/')[0]),m.id);
}
const html=read('app/dist/index.html');
assert.deepEqual(fs.readdirSync('app/dist').sort(),['.ic-assets.json5','index.html']);
for(const m of modules.slice(3,5))assert(html.includes(m.next)&&html.includes(m.old));
const [cmd='local',target]=process.argv.slice(2);
if(cmd==='local'){console.log('Checked nine local modules, canister mappings and website pins.');process.exit(0)}
const agent=await HttpAgent.create({host:'https://icp-api.io',retryTimes:0});
async function status(m){
 const canisterId=Principal.fromText(m.id);
 const cert=await CanisterStatus.request({agent,canisterId,paths:['controllers','module_hash']});
 assert.deepEqual(cert.get('controllers').map(String),[owner]);
 const h=cert.get('module_hash');
 assert(h&&(!m.file||[m.next,m.old].includes(h)),'Unexpected live module: '+m.id);
 return h===m.next?'clean':'original';
}
const live=modules.filter(m=>m.id);
if(cmd==='state'){
 const m=live.find(m=>m.id===target);assert(m);console.log(await status(m));
}else if(cmd==='site'||cmd==='before'){
 const r=await fetch('https://'+app+'.icp.net/',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
 assert(r.ok);const current=hash(new Uint8Array(await r.arrayBuffer()));
 if(cmd==='before')assert([hash(html),'d7ed8ee31853225859a2e3b64d9b691bc56fa6aa128cc2d11c3308a5280dc436'].includes(current),'Website changed, stop for review.');
 else assert.equal(current,hash(html),'Website has not propagated. Wait and retry.');
}else if(cmd==='list'){
 await status({id:app});
 const states=await Promise.all(live.map(status));
 live.forEach((m,i)=>console.log(m.id,m.file,states[i]));
}else if(cmd==='idle'){
 const worker=live[2],treasury=live[3];
 const get=async m=>{
  const a=Actor.createActor(()=>IDL.Service({status:IDL.Func([],[IDL.Text],['query'])}),{agent,canisterId:Principal.fromText(m.id)});
  return a.status()
 };
 const w=await get(worker),t=JSON.parse(await get(treasury)).state;
 assert(!t.busy&&!t.pending&&w.includes('busy: false'),'Operation running or pending. Wait for settlement.');
 console.log(w.includes('active: true')?'on':'off',t.active?'on':'off');
}else throw Error('Unknown check');
