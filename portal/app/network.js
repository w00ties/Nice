import {ethereumRead,pair} from '../evm-relay/client.js';
import {text,hexOf,bytes,base58,cat,sha,keccak_256,requireOk as ok} from '../codec.js';
import {consensus,providers,PROGRAM,GENESIS} from '../readers.js';
import {btcProof} from './bitcoin.js';
import {canonical} from '../client.js';
import contract from '../native/Nice.contract.json' with {type:'json'};
const digest=s=>'0x'+hexOf(keccak_256(text(s)));
const topic=digest('Committed(address,bytes32,bytes32)');
export function checksum(s){
 ok(/^0x[0-9a-fA-F]{40}$/.test(s)&&!/^0x0+$/.test(s),'Expected Ethereum address');
 const x=s.slice(2).toLowerCase(),mask=digest(x).slice(2);
 return '0x'+[...x].map((c,i)=>parseInt(mask[i],16)>=8?c.toUpperCase():c).join('');
}
export function spec(asset,root,address,to){
 ok(typeof root==='string'&&/^[0-9a-f]{128}$/.test(root)&&!/^0+$/.test(root));
 if(asset==='BTC')return {network:'bitcoin:mainnet',data:'51523036'+root,script:'6a4451523036'+root};
 if(asset==='SOL'){
  canonical('solana:mainnet-beta',address,true);ok(base58.decode(address).length===32);
  return {network:'solana:mainnet-beta',programId:PROGRAM,memo:'QR06:'+root,signer:address};
 }
 ok(asset==='ETH'&&to&&checksum(to)===to,'Ethereum needs a checksummed, deployed Nice contract in Settings.');
 return {chainId:'0x1',from:checksum(address),to,value:'0x0',data:digest('commit(bytes32,bytes32)').slice(0,10)+root};
}
const archive='https://eth-mainnet.public.blastapi.io';
export async function checkCode(config,at='finalized',blockHash){
 return ethereumRead(config,clients=>verifyCode(config,at,blockHash,clients));
}
async function verifyCode(config,at,blockHash,relay){
 const urls=config.endpoints.ETH,clients=relay??providers('ETH',urls);
 const defaults=urls[0]==='https://eth.drpc.org'&&urls[1]==='https://ethereum.public.blockpi.network/v1/rpc/public';
 const check=async(call,extra=false)=>{
  ok(await call('eth_chainId',[])==='0x1','Wrong Ethereum network');
  if(extra){
   const block=await call('eth_getBlockByNumber',[at,false]);
   ok(block?.number===at&&block.hash===blockHash,'Ethereum archive disagrees on the transaction block.');
  }
  ok(await call('eth_getCode',[config.contract,at])===contract.runtime,'Unexpected Nice bytecode');
 };
 if(relay){await pair(clients.map(call=>check(call)));return}
 const results=await Promise.allSettled(clients.map(call=>check(call)));
 const failures=results.filter(r=>r.status==='rejected');
 if(!failures.length)return;
 const mismatch=failures.find(r=>!r.reason?.unavailableHost);
 if(mismatch)throw mismatch.reason;
 // Substitute one unavailable default source only. Never substitute current state.
 if(!defaults||failures.length!==1||!/^0x[0-9a-f]+$/.test(at)||!/^0x[0-9a-f]{64}$/.test(blockHash))throw failures[0].reason;
 const healthy=urls[results.findIndex(r=>r.status==='fulfilled')];
 await check(providers('ETH',[healthy,archive])[1],true);
}
export function memoTx(s,block){
 const hash=base58.decode(block);ok(hash.length===32&&text(s.memo).length===133);
 return cat(bytes(1),new Uint8Array(64),bytes(1,0,1,2),base58.decode(s.signer),base58.decode(PROGRAM),hash,bytes(1,1,0,133,1),text(s.memo));
}
// Only read-only work is retried. Never restart a wallet operation or broadcast.
async function solRead(config,read){
 const urls=config.endpoints.SOL;
 try{return await read(urls)}
 catch(e){
  if(!config.solFallback||!e?.unavailableHost)throw e;
  const i=urls.findIndex(u=>new URL(u).hostname===e.unavailableHost);
  if(i<0)throw e;
  const replacement=urls.slice();
  replacement[i]=config.solFallback;
  providers('SOL',replacement);
  try{return await read(replacement)}
  catch(second){throw Error(e.message+' Fallback check failed. '+second.message)}
 }
}
export function solTx(s,config){
 return solRead(config,async urls=>({transaction:await prepareSol(s,urls),url:urls[0]}));
}
export async function diagnoseSol(config){
 const urls=config.endpoints.SOL;
 const probes=providers('SOL',urls);
 if(config.solFallback){
  for(const url of urls)providers('SOL',[url,config.solFallback]);
  probes.push(providers('SOL',[urls[0],config.solFallback])[1]);
 }
 return Promise.all(probes.map(async (rpc,i)=>{
  const name=new URL(urls[i]||config.solFallback).hostname;
  try{
   ok(await rpc('getGenesisHash',[])===GENESIS,'Wrong network');
   const {value:{blockhash}}=await rpc('getLatestBlockhash',[{commitment:'finalized'}]);
   ok(base58.decode(blockhash).length===32,'Invalid blockhash');
   ok((await rpc('isBlockhashValid',[blockhash,{commitment:'confirmed'}]))?.value===true,'Stale blockhash');
   return name+' OK (mainnet + recent blockhash)' ;
  }catch(e){return name+' failed. '+e.message}
 }));
}
export async function checkSol(config){
 const pair=await solRead(config,async urls=>{
  const clients=providers('SOL',urls);
  await Promise.all(clients.map(async rpc=>ok(await rpc('getGenesisHash',[])===GENESIS,'Wrong Solana cluster')));
  return urls;
 });
 return pair.map(u=>new URL(u).hostname);
}
async function prepareSol(s,urls){
 const clients=providers('SOL',urls);
 await Promise.all(clients.map(async rpc=>ok(await rpc('getGenesisHash',[])===GENESIS,'Wrong Solana cluster')));
 // A second node can be a few slots behind at finalized commitment.
 for(const i of [0,1]){
  const {value:{blockhash}}=await clients[i]('getLatestBlockhash',[{commitment:'finalized'}]);
  const wire=memoTx(s,blockhash);
  if((await clients[1-i]('isBlockhashValid',[blockhash,{commitment:'confirmed'}]))?.value===true)return wire;
 }
 throw Error('Solana providers disagree on blockhash. Wait a few seconds and retry.');
}
export function solSignature(raw){
 const signature=typeof raw==='string'?base58.decode(raw):raw;
 ok(signature instanceof Uint8Array&&signature.length===64&&signature.some(Boolean),'Wallet did not return a valid transaction signature.');
 return base58.encode(signature);
}
export async function findSol(config,s){
 const lists=await solRead(config,urls=>Promise.all(providers('SOL',urls).map(async rpc=>{
  ok(await rpc('getGenesisHash',[])===GENESIS,'Wrong Solana cluster');
  const rows=await rpc('getSignaturesForAddress',[s.signer,{limit:100,commitment:'confirmed'}]);
  return rows.filter(r=>r.err===null&&(r.memo===s.memo||r.memo==='[133] '+s.memo)).map(r=>solSignature(r.signature));
 })));
 const id=lists[0].find(id=>lists[1].includes(id));
 ok(id,'No shared match in the last 100 transactions. This does not rule out a submission. Check wallet history before retrying.');
 return id;
}
export async function observe(config,asset,root,publisher,id){
 const run=relay=>observeVia(config,asset,root,publisher,id,relay);
 return asset==='ETH'?ethereumRead(config,run):run();
}
async function observeVia(config,asset,root,publisher,id,relay){
 const s=spec(asset,root,publisher,config.contract),clients=relay??providers(asset,config.endpoints[asset]);
 const readers=clients.map(call=>async(m,p)=>{
  const r=await call(m,p);
  if(m==='eth_getTransactionReceipt')ok(r?.logs?.filter(l=>!l.removed&&l.address.toLowerCase()===s.to.toLowerCase()&&l.transactionHash===id&&l.blockHash===r.blockHash&&l.topics.length===2&&l.topics[0]===topic&&l.topics[1]==='0x'+s.from.slice(2).toLowerCase().padStart(64,'0')&&l.data==='0x'+root).length===1,'Missing Nice event');
  return r;
 });
 const observation=asset==='SOL'
  ?await solRead(config,urls=>consensus(asset,s,id,providers('SOL',urls)))
  :await consensus(asset,s,id,readers,undefined,relay?pair:undefined);
 if(asset==='ETH')await verifyCode(config,'0x'+observation.height.toString(16),observation.block,relay);
 const e={format:'Nice-native-1',root,spec:s,observation};
 if(asset==='BTC')e.bitcoinProof=await Promise.any(clients.map(call=>btcProof(e,call)));
 return e;
}
export function ref(e){return {asset:e.observation.asset,id:e.observation.id,publisher:e.spec.signer??e.spec.from??'',root:e.root}}
export function pathCheck(leaf,record){
 const {path,root}=record;
 let {count,index,siblings}=path;
 ok(path.leaf===leaf&&Number.isInteger(count)&&count>0&&count<=64&&Number.isInteger(index)&&index>=0&&index<count&&Array.isArray(siblings)&&siblings.length<=6);
 let h=sha('Nice/leaf/1|'+leaf);
 for(const x of siblings){
  ok(/^[0-9a-f]{128}$/.test(x)&&count>1);
  if((index^1)>=count)ok(x===h);
  h=sha('Nice/node/1|'+(index%2?x+'|'+h:h+'|'+x));
  count=Math.ceil(count/2);index>>=1;
 }
 ok(count===1&&sha('Nice/batch/1|'+path.count+'|'+h)===root,'Invalid batch inclusion');
 return root;
}
export async function coordinate(config,e,method){
 ok(config.observer,'Set an HTTPS observer in Settings to use optional mirrors.');
 const u=new URL(config.observer);ok(u.protocol==='https:'&&!u.username&&!u.password&&u.pathname==='/observe'&&!u.search&&!u.hash,'Set the operator HTTPS /observe address first.');
 if(method==='path')u.pathname='/path/'+e.root;
 const res=await fetch(u,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(120000),...(method==='path'?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ref:ref(e)})})});
 ok(res.ok,'Observer unavailable, source unconfirmed or batch still pending.');
 const result=await res.json();
 if(method==='path')pathCheck(e.root,result);
 else ok(Number.isInteger(result.batch));
 return result;
}
