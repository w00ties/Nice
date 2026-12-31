import {Actor,HttpAgent} from '@icp-sdk/core/agent';
import {IDL} from '@icp-sdk/core/candid';
import {canonical} from '../client.js';
import {sha,unhex,hexOf,text,cat,base58,bech32,requireOk as ok} from '../codec.js';
import {verifyICP} from '../app/ic.js';
import {verifyBTC} from '../app/bitcoin.js';
import {observe,pathCheck} from '../app/network.js';
const blob=IDL.Vec(IDL.Nat8);
const service=()=>IDL.Service(Object.fromEntries(['status','publish','fetch','search'].map(k=>[k,IDL.Func([blob],[blob],[])])));
export const walletIndex=(network,address)=>unhex(sha(JSON.stringify(['Nice/claim-index/1',network,canonical(network,address,true).wallet])));
export const digest=b=>sha(JSON.stringify(b));
export function display(network,address){
 if(!address)return 'None';
 if(network==='solana:mainnet-beta')return base58.encode(unhex(address));
 if(network==='bitcoin:mainnet')return bech32.encode('bc',[0,...bech32.toWords(unhex(address.slice(4)))]);
 return address;
}
function u32(n){
 ok(Number.isInteger(n)&&n>=0&&n<=4294967295);
 const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n);return b;
}
const view=b=>new DataView(b.buffer,b.byteOffset,b.length);
export function board(id,transport){
 let pending;
 async function call(method,arg=new Uint8Array()){
  ok(id,'Public claims are not configured.');
  pending??=transport??HttpAgent.create({host:'https://icp-api.io',retryTimes:0}).then(agent=>Actor.createActor(service,{agent,canisterId:id}));
  return (await pending)[method](arg);
 }
 return {
  async status(){
   const b=await call('status');
   if(b.length===4&&view(b).getUint32(0)===0x4f50454e)return 'open';
   ok(b.length===8);
   const cutoff=view(b).getUint32(0);
   ok(!cutoff||cutoff===view(b).getUint32(4));
   return cutoff;
  },
  async publish(b){
   const data=text(JSON.stringify(b));
   ok(data.length<=196608,'Claim exceeds 192 KiB. Keep the file for independent review.');
   const result=await call('publish',cat(u32(b.cutoff),walletIndex(b.network,b.wallet),data));
   ok(result.length===4);
   return view(result).getUint32(0);
  },
  async search(network,wallet){
   const b=await call('search',walletIndex(network,wallet)),v=view(b);
   ok(b.length%12===0&&b.length<=49152);
   return Array.from({length:b.length/12},(_,i)=>({id:v.getUint32(i*12),at:new Date(Number(v.getBigUint64(i*12+4)/1000000n)).toISOString()})).reverse();
  },
  async get(slot,hash){
   const data=await call('fetch',u32(slot));
   ok(data.length<=196608);
   const b=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
   ok(!hash||digest(b)===hash,'Link does not match this claim.');
   return b;
  }
 };
}
export async function historyCheck(cfg,b,trusted,cutoff,block){
 const leaf=b.record.pin.root,root=b.evidence.record?pathCheck(leaf,b.evidence.record):leaf,e=b.evidence.record?b.evidence.evidence:b.evidence;
 ok(trusted===leaf,'Supply the exact root from an independent pre-migration record.');
 ok(cutoff===b.cutoff&&cutoff<=Date.now()/1000,'Check the independently established migration cutoff.');
 let seconds;
 if(e.format==='Nice-ICP-1'){
  seconds=Date.parse(await verifyICP(cfg.anchor,root,e))/1000;
 }else{
  const {asset,id}=e.observation;
  ok(block&&block===e.observation.block,'Enter the independently trusted transaction block hash.');
  const verify={BTC:verifyBTC}[asset];
  if(verify){
   verify(root,e,block);
   seconds=view(unhex(e.bitcoinProof.header)).getUint32(68,true);
  }else{
   ok(asset==='SOL'||asset==='ETH');
   const live=await observe(cfg,asset,root,e.spec.from??e.spec.signer,id);
   ok(live.observation.block===block,'Block mismatch');
   seconds=live.observation.time;
  }
 }
 ok(Number.isFinite(seconds)&&seconds>0&&seconds<cutoff,'Evidence does not predate the cutoff.');
 return new Date(seconds*1000).toISOString();
}
