import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {IDL} from '@icp-sdk/core/candid';
import {registry} from './api.mjs';
export function localWasm({binary=new URL('journal.wasm',import.meta.url),id='offline-test',controller=false}={}){
const wasm=new WebAssembly.Module(readFileSync(binary));
const page=65536;
let stable=Buffer.alloc(0),arg,answer,instance;
function mem(){return Buffer.from(instance.exports.memory.buffer)}
function slice(b,p,n){
 const begin=Number(p),end=begin+Number(n);
 assert(begin>=0&&end>=begin&&end<=b.length);
 return b.subarray(begin,end);
}
const api={
 msg_caller_size:()=>2,
 msg_caller_copy:p=>mem().set([7,1],p),
 is_controller:()=>Number(controller),
 msg_arg_data_size:()=>arg.length,
 msg_arg_data_copy:(p,s,n)=>slice(arg,s,n).copy(slice(mem(),p,n)),
 stable64_size:()=>BigInt(stable.length/page),
 stable64_grow:n=>{
   const old=api.stable64_size();
   assert(n<=129n);
   stable=Buffer.concat([stable,Buffer.alloc(page*Number(n))]);
   return old;
 },
 stable64_read:(p,s,n)=>slice(stable,s,n).copy(slice(mem(),p,n)),
 stable64_write:(p,s,n)=>slice(mem(),s,n).copy(slice(stable,p,n)),
 msg_reply_data_append:(s,n)=>answer.push(Buffer.from(slice(mem(),s,n))),
 msg_reply:()=>{answer=Buffer.concat(answer)}
};
function reload(){
 const ic0=new Proxy(api,{get:(a,k)=>a[k]??(()=>{throw Error('Unsupported IC function '+k)})});
 instance=new WebAssembly.Instance(wasm,{ic0});
}
function dispatch(name,x){
 arg=Buffer.from(x===undefined?IDL.encode([],[]):IDL.encode([IDL.Text],[x]));
 answer=[];
 const old=Buffer.from(stable);
 try{
   instance.exports[name==='init'?'canister_init':'canister_update '+name]();
   if(name!=='init')return IDL.decode([IDL.Text],Uint8Array.from(answer))[0];
 }catch(e){stable=old;reload();throw e}
}
const actor=Object.fromEntries(['admit','append','entry','lookup','head','snapshot','queue','complete'].map(m=>[m,async x=>dispatch(m,x)]));
reload();
dispatch('init',id);
const ic=registry(actor,id);
return {ic,actor,reload};
}
