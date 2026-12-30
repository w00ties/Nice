import assert from 'node:assert/strict';
import {Actor,HttpAgent,CanisterStatus} from '@icp-sdk/core/agent';
import {Principal} from '@icp-sdk/core/principal';
import {IDL} from '@icp-sdk/core/candid';
import {providers} from '../release/settlement.mjs';
import {observe,reference,merkle,inclusion,suite} from './protocol.mjs';

export const hash='0ac051dcb72ce027bd8ee25fbd8d5f8ce89d3a035ee2257d9d0c04523a989d04';
export const networks=['BTC','ETH','SOL'];
export async function connect(cfg,identity){
 const canisterId=Principal.fromText(cfg.coordinator);
 assert.equal(canisterId.toUint8Array().length,10);
 const agent=await HttpAgent.create({host:'https://icp-api.io',shouldFetchRootKey:false,retryTimes:1,...identity&&{identity}});
 const status=await CanisterStatus.request({agent,canisterId,paths:['module_hash']});
 assert.equal(status.get('module_hash'),hash,'Unexpected coordinator binary');
 const f=(types=[IDL.Text])=>IDL.Func(types,[IDL.Text],[]);
 return Actor.createActor(()=>IDL.Service({status:f([]),find:f(),batch:f(),observe:f(),attest:f()}),{agent,canisterId});
}
export function parseBatch(data,n){
 assert(Number.isInteger(n)&&n>=1&&n<=512);
 const [header,...rows]=data.split('\n');
 const [root,...items]=header.split('|'),refs={};
 assert.equal(items.length,3);
 const reports=items.map((x,i)=>{
  if(x==='-')return x;
  const [digest,id,publisher,...extra]=x.split(':'),asset=networks[i];
  assert(!extra.length&&/^[0-9a-f]{128}$/.test(digest));
  refs[asset]=validateReference({asset,root,id,publisher});return digest;
 });
 const records=rows.map(row=>{
  const [leaf,asset,digest,...extra]=row.split('|');
  assert(!extra.length&&networks.includes(asset)&&/^[a-f0-9]{128}$/.test(digest));
  return {leaf,asset,digest};
 });
 const m=merkle(records.map(x=>x.leaf));
 assert.equal(m.root,root,'Invalid batch root');
 return {number:n,root,records,paths:m.paths,refs,anchors:Object.fromEntries(networks.map((a,i)=>[a,reports[i]]))};
}
export async function getBatch(ic,n){
 const [count]= (await ic.status()).split('|');
 assert(Number.isInteger(n)&&n>0&&n<=Number(count),'Batch is pending or unknown');
 return parseBatch(await ic.batch(String(n)),n);
}
export function digest(e){
 const {asset,id,block,height,time}=e.observation;
 return suite.hash(JSON.stringify(['Nice/evidence/1',asset,e.root,id,block,height,time]));
}
export function validateReference(r){
 const {asset,id,root,publisher}=r;
 assert.deepEqual(r,{asset,id,root,publisher});
 assert(networks.includes(asset)&&typeof root==='string'&&/^[a-f0-9]{128}$/.test(root));
 assert(typeof publisher==='string'&&publisher.length<=90&&typeof id==='string'&&id.length<=90);
 if(asset==='BTC')assert(publisher==='');
 return r;
}
export async function verifyRef(cfg,r){
 const {asset,root,id,publisher}=validateReference(r);
 return observe(root,asset,id,publisher,cfg.contract,providers(asset,cfg.endpoints[asset]));
}
// Only observers submit. Holders never need an ICP login or a session key.
export async function relay(ic,cfg,job,verify=verifyRef){
 const {ref,batch}=job;assert.deepEqual(job,batch===undefined?{ref}:{ref,batch});
 const {root,asset}=validateReference(ref);
 if(batch!==undefined){
  const row=await getBatch(ic,batch);
  assert.equal(row.root,root);
 }
 const e=await verify(cfg,ref);
 assert.deepEqual(reference(e),ref);
 const proof=digest(e),entry=[root,asset,proof].join('|');
 if(batch!==undefined){
  assert.equal(await ic.attest(batch+'|'+entry+':'+ref.id+':'+ref.publisher),'ok');
  assert.equal((await getBatch(ic,batch)).anchors[asset],proof);
  return {batch,proof,kind:'anchor'};
 }
 const number=Number(await ic.observe(entry));
 assert(number>=1&&number<=512&&number===Number(await ic.find(root)));
 return {batch:number,proof,kind:'source'};
}
export async function pathFor(ic,root){
 const n=Number(await ic.find(root));assert(n>0,'No source observation yet');
 const row=await getBatch(ic,n),i=row.records.findIndex(x=>x.leaf===root);
 assert(i>=0);inclusion(row.paths[i],row.root);
 return {number:n,root:row.root,path:row.paths[i],source:row.records[i],anchors:row.anchors,refs:row.refs};
}
