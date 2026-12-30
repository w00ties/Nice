import {IDL} from '@icp-sdk/core/candid';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
export function local(){
 const mod=new WebAssembly.Module(readFileSync(new URL('coordinator.wasm',import.meta.url)));
 let memory=Buffer.alloc(0),input,output,instance,role='admin',timer=0n;
 const heap=()=>Buffer.from(instance.exports.memory.buffer);
 const bytes=(m,i,n)=>{const b=m.subarray(Number(i),Number(i)+Number(n));assert.equal(b.length,Number(n));return b};
 const ic0={
  msg_arg_data_size:()=>input.length,msg_arg_data_copy:(p,i,n)=>bytes(input,i,n).copy(heap(),p),
  msg_reply_data_append:(p,n)=>output.push(Buffer.from(bytes(heap(),p,n))),msg_reply:()=>{},
  stable64_grow:n=>{const before=memory.length/65536;memory=Buffer.concat([memory,Buffer.alloc(Number(n)*65536)]);return BigInt(before)},
  stable64_read:(p,i,n)=>bytes(memory,i,n).copy(heap(),Number(p)),
  stable64_write:(i,p,n)=>bytes(heap(),p,n).copy(bytes(memory,i,n)),
  msg_caller_size:()=>role==='guest'?1:2,
  msg_caller_copy:p=>heap().set([role==='observer'?2:1,1],p),
  is_controller:()=>Number(role==='admin'),
  time:()=>1000n,global_timer_set:v=>{const old=timer;timer=v;return old}
 };
 function reset(){instance=new WebAssembly.Instance(mod,{ic0})}
 function run(name,arg){
  input=Buffer.from(IDL.encode(arg===undefined?[]:[IDL.Text],arg===undefined?[]:[arg]));output=[];
  const saved=Buffer.from(memory),prior=timer;
  try{
   instance.exports[name]();
   if(output.length)return IDL.decode([IDL.Text],Uint8Array.from(Buffer.concat(output)))[0];
  }catch(e){memory=saved;timer=prior;reset();throw e}
 }
 reset();run('canister_init','Nice/1');
 const ic=Object.fromEntries(['observe','attest','close','find','status','batch','set_observer'].map(k=>[k,async a=>run('canister_update '+k,a)]));
 return {ic,as:r=>role=r,timer:()=>timer,tick:()=>run('canister_global_timer'),upgrade:()=>{reset();timer=0n;run('canister_post_upgrade')}};
}
