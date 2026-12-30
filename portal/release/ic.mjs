import assert from 'node:assert/strict';
import {Actor,HttpAgent,CanisterStatus} from '@icp-sdk/core/agent';
import {Principal} from '@icp-sdk/core/principal';
import {IDL} from '@icp-sdk/core/candid';
import {writer,inspectHistory} from './suites.mjs';
import {sha} from '../codec.js';
export const moduleHash='9d24a3799c9b0f7f424766296661468a7a0f3df9e3e64bb239d5daa9d0bc38fc';
export async function connect(settings){
 const {canisterId}=settings;
 const id=Principal.fromText(canisterId);
 assert.equal(id.toText(),canisterId);
 const agent=await HttpAgent.create({host:'https://icp-api.io',shouldFetchRootKey:false,retryTimes:1});
 const meta=await CanisterStatus.request({agent,canisterId:id,paths:['module_hash']});
 assert([moduleHash,'f7a23ebb13072da5b27d53a63ab117ded1dea0a28e30e8d9b605608e1dc44d28'].includes(meta.get('module_hash')),'Deployed module does not match release');
 const f=(a=[])=>IDL.Func(a,[IDL.Text],[]);
 return Actor.createActor(()=>IDL.Service({head:f(),snapshot:f(),queue:f(),entry:f([IDL.Text]),lookup:f([IDL.Text])}),{agent,canisterId:id});
}
export const routeFor=q=>q.plan==='all'?'ALL':q.asset;
export async function queue(actor){
 const data=await actor.queue();
 if(!data)return [];
 return data.split('\n').map((line,i)=>{
  const [n,order,route,digest,...tail]=line.split('|');
  assert(!tail.length&&n===String(i+1)&&i<128&&/^[0-9a-f]{128}$/.test(order)&&['BTC','ETH','SOL','ALL'].includes(route));
  assert(digest==='-'||/^[0-9a-f]{128}$/.test(digest));
  return {number:i+1,order,route,digest};
 });
}
export function admission(q,events,verified){
 const s=writer(q.suite);
 assert.equal(s.journal.order(events),q.order);
 assert.equal(verified.asset,q.asset);
 const tag=sha(JSON.stringify(['QR6-payment',q.asset,verified.id]));
 return tag+'|'+routeFor(q)+'\n'+s.encode(events);
}
export async function history(actor,settings,through){
 const s=writer(settings.suite);
 const [head,...entries]=(await actor.snapshot()).split('\n\n');
 const [registry,n,root]=head.split('|');
 assert.equal(entries.length,+n);
 assert.equal(registry,settings.registry);
 assert(Number.isInteger(+n)&&+n>=0&&+n<=128);
 const end=through??+n;
 assert(Number.isInteger(end)&&end>=0&&end<=+n);
 const archive={registry,format:s.format,mode:s.id,blocks:[]};
 for(let i=1;i<=end;i++){
  const [blockRoot,...lines]=entries[i-1].split('\n');
  const order=lines.map(l=>{
   const [op,id,pk,stop,seal,...extra]=l.split('|');
   assert(op==='register'&&!extra.length,'Unexpected registry operation');
   return {op,id,pk,stop,seal};
  });
  archive.blocks.push({root:blockRoot,orders:[order]});
 }
 const pin={registry,mode:s.id,number:end,root:archive.blocks.at(-1)?.root??s.journal.genesis(registry)};
 if(end===+n)assert.equal(root,pin.root);
 const state=end?inspectHistory(archive,pin):{map:new Map()};
 return {archive,pin,state};
}
export async function available(actor,settings,events){
 const {pin,state}=await history(actor,settings);
 assert(pin.number<128,'Registry capacity exhausted');
 assert(!events.some(e=>state.map.has(e.id)),'Previously registered declaration');
 return 128-pin.number;
}
export async function recorded(actor,settings,q){
 const n=Number(await actor.lookup(q.order));
 assert(n>0,'Order not yet admitted');
 const {archive,pin}=await history(actor,settings,n);
 const row=(await queue(actor))[n-1];
 assert(row?.order===q.order&&row.route===routeFor(q),'Registry route mismatch');
 assert.equal(writer(q.suite).journal.order(archive.blocks[n-1].orders[0]),q.order);
 return {archive,pin};
}
