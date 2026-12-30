import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {IDL} from '@icp-sdk/core/candid';
import {request,hosts} from './wire.mjs';
import {response} from './client.js';
import {GENESIS} from '../readers.js';
const wasm=readFileSync(new URL('relay.wasm',import.meta.url));
let input,output,call,fee,callback,rejected;
const mem=()=>new Uint8Array(instance.exports.memory.buffer);
const take=(p,n)=>mem().slice(p,p+n);
const {instance}=await WebAssembly.instantiate(wasm,{ic0:{
 time:()=>1234567890123456789n,canister_cycle_balance128:p=>new DataView(mem().buffer).setBigUint64(p,1500000000000n,true),
 msg_arg_data_size:()=>input.length,msg_arg_data_copy:(p,o,n)=>mem().set(input.slice(o,o+n),p),
 msg_reply_data_append:(p,n)=>output=take(p,n),msg_reply:()=>{},msg_reject:(p,n)=>rejected=new TextDecoder().decode(take(p,n)),
 call_new:(p,n,m,l,c)=>{assert.equal(n,0);assert.equal(new TextDecoder().decode(take(m,l)),'http_request');callback=c},
 call_data_append:(p,n)=>call=take(p,n),call_cycles_add128:(h,l)=>fee=l,call_perform:()=>0
}});
function run(arg){
 input=IDL.encode([IDL.Text],[arg]);call=rejected=output=null;
 instance.exports['canister_update lookup']();
 if(!call)return null;
 const [r]=IDL.decode([request],call);assert.deepEqual(r.is_replicated,[false]);assert.deepEqual(r.method,{post:null});
 assert.equal(r.url,hosts[Number(arg[0])]);assert(fee>0n);return r;
}
for(const arg of ['2|getGenesisHash|','1|sendTransaction|test','0|getBlock|1,2','0|getTransaction|123','0|getLatestBlockhash|https://fake','1|getBlock|01'])assert(!run(arg)&&rejected);
for(const [m,a] of Object.entries({getSignatureStatuses:'3'.repeat(88),getBlock:340000000,getTransaction:'1'.repeat(64),getSignaturesForAddress:'2'.repeat(44),isBlockhashValid:GENESIS,getLatestBlockhash:'',getGenesisHash:''})){
 const r=run('1|'+m+'|'+a);assert.equal(JSON.parse(new TextDecoder().decode(r.body[0])).method,m);
}
async function lookup(i,m,a=''){
 const r=run([i,m,a].join('|'));
 const res=await fetch(r.url,{method:'POST',headers:{'content-type':'application/json'},body:r.body[0],signal:AbortSignal.timeout(15000)});
 assert.equal(res.status,200);
 const body=new Uint8Array(await res.arrayBuffer());assert(BigInt(body.length)<r.max_response_bytes[0]);
 input=IDL.encode([response],[{status:200n,headers:[],body}]);
 instance.exports.__indirect_function_table.get(callback)(0);
 const x=JSON.parse(new TextDecoder().decode(IDL.decode([response],output)[0].body));assert(!x.error);return x.result;
}
if(process.argv.includes('--live')){
 for(const i of [0,1])assert.equal(await lookup(i,'getGenesisHash'),GENESIS);
 const hash=(await lookup(0,'getLatestBlockhash')).value.blockhash;
 assert.equal((await lookup(1,'isBlockhashValid',hash)).value,true);
 const slot=Math.min(...await Promise.all(hosts.map(async url=>{
  const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getLatestBlockhash',params:[{commitment:'finalized'}]})});
  return (await r.json()).result.context.slot;
 })));
 const a=await lookup(0,'getBlock',String(slot)),b=await lookup(1,'getBlock',String(slot));
 assert(a.blockhash&&a.blockhash===b.blockhash);
 console.log('Finalized Solana block matched',slot);
 console.log('Mainnet genesis + cross-checked blockhash via simulated IC transport passed');
}
for(let i=0;i<61;i++)run('0|getGenesisHash|');
assert.match(rejected,/budget/);console.log('Wasm request allowlist, wire format and burst limit passed');
