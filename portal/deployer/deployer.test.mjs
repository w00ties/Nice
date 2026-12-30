import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {IDL} from '@icp-sdk/core/candid';
import {secp256k1 as secp} from '@noble/curves/secp256k1.js';
import {signArgs,pubArgs,params,signResult,pubResult} from './interface.mjs';
import {transaction,digest,assemble,getKey,predicted,rlp} from './eth.mjs';
import {hexOf} from '../codec.js';
const wasm=readFileSync(new URL('candidate.wasm',import.meta.url));
const mod=new WebAssembly.Module(wasm);
const refund='0x'+'55'.repeat(20);
// Expose the function table to the test host in memory. Leave code and the release file untouched.
function withCallbacks(){
 let i=8;
 while(i<wasm.length){
  const tag=wasm[i++],start=i;let size=0,bits=0;
  do{size|=(wasm[i]&127)<<bits;bits+=7}while(wasm[i++]&128);
  if(tag===7){
   const entry=Buffer.from([2,99,98,1,0]),len=size+entry.length;
   assert(len>=128&&len<16384&&wasm[i]<127);
   return new WebAssembly.Module(Buffer.concat([wasm.subarray(0,start),Buffer.from([(len&127)|128,len>>7,wasm[i]+1]),wasm.subarray(i+1,i+size),entry,wasm.subarray(i+size)]));
  }
  i+=size;
 }
 throw Error('No export section');
}
function local(module=mod){
 let instance,input,answer,method,body,paid,okIndex,errIndex,auth=true;
 const buf=()=>Buffer.from(instance.exports.memory.buffer);
 const stable=Buffer.alloc(65536);
 const take=(i,n)=>Buffer.from(buf().subarray(i,i+n));
 const ic0={
  msg_caller_size:()=>29,msg_caller_copy:p=>buf().fill(1,p,p+29),is_controller:()=>Number(auth),
  msg_arg_data_size:()=>input.length,msg_arg_data_copy:(p,i,n)=>buf().set(input.slice(i,i+n),p),
  msg_reply_data_append:(p,n)=>answer=take(p,n),msg_reply:()=>{},
  stable64_grow:()=>0n,stable64_read:(p,i,n)=>stable.copy(buf(),Number(p),Number(i),Number(i+n)),
  stable64_write:(i,p,n)=>stable.set(take(Number(p),Number(n)),Number(i)),
  call_new:(p,n,m,l,ok,a,err,b)=>{assert.equal(n,0);assert(ok>0&&err>0&&err!==ok);okIndex=ok;errIndex=err;method=take(m,l).toString()},
  call_data_append:(p,n)=>body=take(p,n),call_cycles_add128:(h,l)=>{assert.equal(h,0n);paid=l},call_perform:()=>0
 };
 function reset(){instance=new WebAssembly.Instance(module,{ic0})}
 function call(name,arg){
  method=body=answer=null;paid=0n;
  input=IDL.encode(arg===undefined?[]:[IDL.Text],arg===undefined?[]:[arg]);
  try{instance.exports[name==='init'?'canister_init':'canister_update '+name]()}
  catch(e){reset();throw e}
  if(answer)return IDL.decode([IDL.Text],Uint8Array.from(answer))[0];
  return {method,body,paid};
 }
 reset();call('init','Nice/Deploy/1');
 function finish(result){
  input=result;
  instance.exports.cb.get(result?okIndex:errIndex)(0);
  return IDL.decode([IDL.Text],Uint8Array.from(answer))[0];
 }
 return {call,allow:a=>auth=a,reset,finish};
}
test('management callbacks deliver a verifiable signed deployment and a refund to the pinned wallet',()=>{
 const {call,finish}=local(withCallbacks()),sk=secp.utils.randomSecretKey();
 call('bind_refund',refund.slice(2));
 call('get_key');assert.equal(finish(null),'rejected');
 call('get_key');
 const k=getKey(finish(IDL.encode([pubResult],[{public_key:secp.getPublicKey(sk),chain_code:new Uint8Array(32)}])));
 for(const req of ['deploy|450000000','refund|1|450000000|200000000000']){
  const {body}=call('sign',req);
  const {message_hash}=IDL.decode([signArgs],Uint8Array.from(body))[0];
  const signature=secp.sign(message_hash,sk,{prehash:false});
  const response=finish(IDL.encode([signResult],[{signature}]));
  const signed=assemble(k,transaction(req,refund),response);
  assert.match(signed.id,/^0x[0-9a-f]{64}$/);
  if(req.startsWith('refund'))assert.throws(()=>assemble(k,transaction(req,'0x'+'44'.repeat(20)),response));
 }
});
test('local Wasm hash, controller access, persistent refund binding and actual management arguments',()=>{
 assert(readFileSync(new URL('icp.yaml',import.meta.url),'utf8').includes(createHash('sha256').update(wasm).digest('hex')));
 const {call,allow,reset}=local();
 allow(false);
 for(const [op,value] of [['get_key'],['bind_refund',refund.slice(2)],['sign','deploy|1']])assert.throws(()=>call(op,value));
 allow(true);
 assert.throws(()=>call('sign','deploy|1000'));
 assert.throws(()=>call('bind_refund','0'.repeat(40)));
 assert.equal(call('bind_refund',refund.slice(2)),refund.slice(2));
 reset();assert.throws(()=>call('bind_refund','33'.repeat(20)));
 const r=call('get_key');
 assert.equal(r.method,'ecdsa_public_key');assert.equal(r.paid,0n);
 assert.deepEqual(IDL.decode([pubArgs],Uint8Array.from(r.body))[0],{...params,canister_id:[]});
 for(const bad of ['deploy|0','deploy|10000000001','sign|100','deploy|1|2','refund|0|1234|12|extra'])assert.throws(()=>call('sign',bad));
 for(const arg of ['deploy|123456789','refund|1|500000000|3000000000000000','refund|0|1|1']){
  const s=call('sign',arg);
  assert.equal(s.method,'sign_with_ecdsa');assert.equal(s.paid,30000000000n);
  assert.deepEqual(IDL.decode([signArgs],Uint8Array.from(s.body))[0],{...params,message_hash:digest(transaction(arg,refund))});
 }
});
test('EIP-155 signing vector, signer recovery, creation address and signature binding',()=>{
 const tx=[9,20000000000,21000,'0x'+'35'.repeat(20),1000000000000000000n,'0x'];
 assert.equal(hexOf(rlp([...tx,1,0,0])),'ec098504a817c800825208943535353535353535353535353535353535353535880de0b6b3a764000080018080');
 const sk=Buffer.alloc(32,0x46);
 const k=getKey(hexOf(IDL.encode([pubResult],[{public_key:secp.getPublicKey(sk),chain_code:Buffer.alloc(32)}])));
 assert.equal(k.from.toLowerCase(),'0x9d8a62f656a8d1615c1294fd71e9cfb3e4855a4f');
 assert.equal(predicted('0x'+'00'.repeat(20)).toLowerCase(),'0xbd770416a3345f91e4b34576cb804a576fa48eb1');
 const sig=secp.sign(digest(tx),sk,{prehash:false});
 const response=hexOf(IDL.encode([signResult],[{signature:sig}]));
 assert(assemble(k,tx,response).raw.startsWith('0xf86c098504a817c80082520894'));
 assert.throws(()=>assemble(k,transaction('deploy|1',refund),response));
});
