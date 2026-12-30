import {IDL as I} from '@icp-sdk/core/candid';
import {fields,readJournal,MODE,FORMAT,requireOk as check} from '../journal.js';
import {j} from '../codec.js';
export const iface=I.Service(Object.fromEntries(['head','append','lookup','entry','probe'].map(m=>[m,I.Func(m==='head'?[]:[I.Text],[m==='probe'?I.Vec(I.Nat8):I.Text],[])])));
function decode(line){
 const [op,id,x,y,z,a]=line.split('|');
 if(op==='register')return {op,id,pk:x,stop:y,seal:z};
 if(op==='rotate')return {op,id,pk:x,prior:y,seal:z,auth:a};
 check(op==='revoke');return {op,id,by:x,auth:y};
}
export function registry(actor,id){
 async function head(){
  const [key,n,root]= (await actor.head()).split('|');
  check(key===id&&Number.isInteger(+n)&&+n>=0&&+n<=128,'Unexpected registry');
  return {registry:id,number:+n,mode:MODE,root};
 }
 async function submit(events){
  const key=j.order(events);
  const n=Number(await actor.append(events.map(e=>fields(e).join('|')).join('\n')));
  check(n>0&&n<=128);
  return {id:key,number:n};
 }
 async function history(){
  const pin=await head();check(pin.number>0,'No entries yet');
  const archive={format:FORMAT,mode:MODE,registry:id,blocks:[]};
  for(let k=1;k<=pin.number;k+=4){
   const results=await Promise.all(Array.from({length:Math.min(4,pin.number-k+1)},(_,i)=>actor.entry(String(k+i))));
   for(const data of results){
    const [root,...events]=data.split('\n');
    archive.blocks.push({root,orders:[events.map(decode)]});
   }
  }
  readJournal(archive,pin,j,()=>{});
  return {archive,pin};
 }
 async function receipt(key){
  check(/^[a-f0-9]{128}$/.test(key),'Expected public order ID');
  const n=Number(await actor.lookup(key));check(n>0,'Order not found');
  const {archive,pin}=await history();
  const b=archive.blocks[n-1];check(b&&key===j.order(b.orders[0]),'Order mismatch');
  const receipt={registry:id,id:key,number:n,root:b.root,delivery:{btc:'disabled',eth:'disabled',sol:'disabled'},localOnly:true};
  return {archive,pin,receipt};
 }
 return {head,submit,receipt,history};
}
