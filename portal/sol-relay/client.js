import {Actor,HttpAgent} from '@icp-sdk/core/agent';
import {IDL} from '@icp-sdk/core/candid';
export const response=IDL.Record({status:IDL.Nat,headers:IDL.Vec(IDL.Record({name:IDL.Text,value:IDL.Text})),body:IDL.Vec(IDL.Nat8)});
const service=()=>IDL.Service({lookup:IDL.Func([IDL.Text],[response],[])});
import {GENESIS} from '../readers.js';
const methods=new Set(['getGenesisHash','getLatestBlockhash','isBlockhashValid','getSignatureStatuses','getTransaction','getSignaturesForAddress','getBlock']);
export function viaICP(canisterId){
 let actor;
 return relayReader(async key=>{
  actor??=HttpAgent.create({host:'https://icp-api.io',retryTimes:0})
    .then(agent=>Actor.createActor(service,{agent,canisterId}))
    .catch(error=>{actor=undefined;throw error});
  return (await actor).lookup(key);
 });
}
export function relayReader(lookup,pause=()=>new Promise(resolve=>setTimeout(resolve,1200+Math.random()*800))){
 const pending=new Map();
 async function read(key,label){
  for(let attempt=0;attempt<2;attempt++){
   if(attempt)await pause();
   let r;
   try{r=await lookup(key)}
   catch(error){
    const detail=[error?.message,error?.cause?.message,error?.cause?.reject_message,error?.reject_message].join(' ');
    if(/Nice relay budget unavailable/i.test(detail))
     throw Error(label+' reached a relay rate, daily spending or cycle reserve limit. Wait one minute before checking again.');
    const temporary=/HTTPS outcall rejected|Outcall unavailable|failed to fetch|fetch failed|network error|NetworkError|timeout|timed out|temporarily unavailable|ECONNRESET|load failed/i.test(detail);
    if(temporary&&!attempt)continue;
    throw Error(label+(temporary?' failed twice.':' failed.')+' Try the read again later. If you already submitted, keep your transaction ID and retry verification only.');
   }
   if(r.status!==200n){
    if(!attempt&&(r.status===408n||r.status===429n||(r.status>=500n&&r.status<600n)))continue;
    throw Error(label+' returned HTTP '+r.status);
   }
   let x;
   try{x=JSON.parse(new TextDecoder().decode(r.body))}catch{throw Error(label+' returned invalid JSON')}
   if(x?.jsonrpc!=='2.0'||x.id!==1||x.error||!Object.hasOwn(x,'result'))throw Error(label+' returned an invalid or unsuccessful RPC response.');
   return x.result;
  }
 }
 return async (i,method,params)=>{
  if(![0,1].includes(i)||!methods.has(method))throw Error('Unsupported Solana read');
  const arg=method==='getSignatureStatuses'?params[0][0]:['getGenesisHash','getLatestBlockhash'].includes(method)?'':params[0];
  const key=[i,method,arg].join('|'),label='ICP relay '+method+' for Solana provider '+(i+1);
  if(method!=='getGenesisHash')return read(key,label);
  // Share overlapping checks only. Every subsequent verification checks mainnet afresh.
  if(!pending.has(i))pending.set(i,read(key,label).finally(()=>pending.delete(i)));
  const genesis=await pending.get(i);
  if(genesis!==GENESIS)throw Error(label+' returned another network.');
  return genesis;
 };
}
