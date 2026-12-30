import {IDL} from '@icp-sdk/core/candid';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
export function local(handler){
 let now=1000n,request,callback,argnum,fee,data;
 let mod=new WebAssembly.Module(readFileSync(new URL('sponsor.wasm',import.meta.url)));
 let memory=Buffer.alloc(0),input,output,instance,role='admin',timer=0n;
 const heap=()=>Buffer.from(instance.exports.memory.buffer);
 const bytes=(m,i,n)=>{const b=m.subarray(Number(i),Number(i)+Number(n));assert.equal(b.length,Number(n));return b};
 const ic0={
  msg_arg_data_size:()=>input.length,msg_arg_data_copy:(p,i,n)=>bytes(input,i,n).copy(heap(),p),
  msg_reply_data_append:(p,n)=>output.push(Buffer.from(bytes(heap(),p,n))),msg_reply:()=>{},
  stable64_grow:n=>{const before=memory.length/65536;memory=Buffer.concat([memory,Buffer.alloc(Number(n)*65536)]);return BigInt(before)},
  stable64_read:(p,i,n)=>bytes(memory,i,n).copy(heap(),Number(p)),
  stable64_write:(i,p,n)=>bytes(heap(),p,n).copy(bytes(memory,i,n)),
  msg_caller_size:()=>Buffer.isBuffer(role)?role.length:role==='guest'?1:role==='observer'?29:2,
  msg_caller_copy:p=>heap().set(Buffer.isBuffer(role)?role:role==='observer'?Buffer.alloc(29,2):[1,1],p),
  is_controller:()=>Number(role==='admin'),
  canister_cycle_balance128:p=>heap().writeBigUInt64LE(2000000000000n,p),
  call_new:(p,n,m,z,cb,i)=>{assert.equal(n,0);request=bytes(heap(),m,z).toString();callback=cb;argnum=i;fee=0n},
  call_cycles_add128:(h,l)=>fee=l,call_data_append:(p,n)=>data=Uint8Array.from(bytes(heap(),p,n)),
  call_perform:()=>0,time:()=>now,global_timer_set:v=>{const old=timer;timer=v;return old}
 };
 function reset(){instance=new WebAssembly.Instance(mod,{ic0})}
 function run(name,arg){
  input=Buffer.from(IDL.encode(arg===undefined?[]:[IDL.Text],arg===undefined?[]:[arg]));output=[];
  const saved=Buffer.from(memory),prior=timer;
  try{
   request=null;instance.exports[name]();
   if(request){input=Buffer.from(handler(request,data,fee));instance.exports.__indirect_function_table.get(callback)(argnum)}
   if(output.length)return IDL.decode([IDL.Text],Uint8Array.from(Buffer.concat(output)))[0];
  }catch(e){memory=saved;timer=prior;reset();throw e}
 }
 reset();run('canister_init','Nice/Sponsor/1');
 const ic=Object.fromEntries(['join','find','batch','status','sign','key','signed','configure','receipt','store','reset','suggest','suggestions'].map(k=>[k,async a=>run('canister_update '+k,a)]));
 return {ic,as:r=>role=r,advance:ns=>now+=ns,timer:()=>timer,tick:()=>{now=timer||now;run('canister_global_timer')},upgrade:next=>{if(next)mod=new WebAssembly.Module(next);reset();timer=0n;run('canister_post_upgrade')}};
}
