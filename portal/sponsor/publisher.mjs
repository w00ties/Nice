import assert from 'node:assert/strict';
import {base58,hexOf} from '../codec.js';
import {checkCode,observe} from '../app/network.js';
import {choices,fund} from '../app/bitcoin.js';
import {providers,GENESIS} from '../readers.js';
import {anchorICP,receiptICP} from '../app/ic.js';
import {capture} from '../vault/capture.js';
import {compact,anchor} from '../vault/format.js';
import {assembleTicket,contract} from './transactions.mjs';
import {parse,chains} from './client.js';
async function rpc(url,method,params){
 const u=new URL(url);assert(u.protocol==='https:'&&!u.username&&!u.password);
 const opts={redirect:'error',signal:AbortSignal.timeout(30000),headers:{'content-type':'application/json'},method:'POST'};
 if(method==='btc'){
  u.pathname=u.pathname.replace(/\/$/,'')+'/tx';opts.headers['content-type']='text/plain';opts.body=params[0];
 }else opts.body=JSON.stringify({id:1,jsonrpc:'2.0',method,params});
 const r=await fetch(u,opts);assert(r.ok,method+' HTTP '+r.status);
 if(method==='btc')return (await r.text()).trim();
 const j=await r.json();assert(j.id===1&&!j.error&&j.result!=null,method+' rejected '+j.error?.code);return j.result;
}
export async function prepare(cfg,c,key,root){
 const urls=cfg.endpoints[c],calls=providers(c,urls),from=key.from;
 if(c==='BTC'){
  const {outputs,fee}=await choices(from,calls);
  assert(fee,'Fee estimate unavailable or above 5000 sats');
  const o=outputs.sort((a,b)=>b.value-a.value)[0];
  const funded=await fund(root,from,o.txid,o.index,fee,calls);assert.equal(funded.change+fee,o.value);
  return [o.txid,o.index,o.value,fee];
 }
 if(c==='ETH'){
  assert.equal(cfg.contract,contract);await checkCode(cfg);
  const pair=await Promise.all(urls.map(async u=>{
   const [nonce,price,balance,confirmed]=await Promise.all([rpc(u,'eth_getTransactionCount',[from,'pending']),rpc(u,'eth_gasPrice',[]),rpc(u,'eth_getBalance',[from,'latest']),rpc(u,'eth_getTransactionCount',[from,'latest'])]);
   assert.equal(nonce,confirmed,'Pending ETH transaction');
   return [BigInt(nonce),BigInt(price),BigInt(balance)];
  }));
  assert.equal(pair[0][0],pair[1][0]);
  const price=pair.reduce((v,r)=>r[1]>v?r[1]:v,0n)*125n/100n;
  assert(price>0n&&price<=5000000000n&&pair.every(r=>r[2]>=price*60000n),'ETH balance or gas cap');
  return [pair[0][0],price];
 }
 assert.equal(c,'SOL');
 await Promise.all(calls.map(async (call,i)=>{
  assert.equal(await call('getGenesisHash',[]),GENESIS);
  const {value}=await rpc(urls[i],'getBalance',[from,{commitment:'finalized'}]);
  assert(value>=1000000,'Insufficient SOL reserve');
 }));
 const {value:{blockhash}}=await calls[0]('getLatestBlockhash',[{commitment:'finalized'}]);
 assert((await calls[1]('isBlockhashValid',[blockhash,{commitment:'confirmed'}])).value===true);
 return [hexOf(base58.decode(blockhash))];
}
export async function broadcast(cfg,c,tx){
 const [method,args]=c==='BTC'?['btc',[tx.raw]]:c==='ETH'?['eth_sendRawTransaction',[tx.raw]]:['sendTransaction',[tx.raw,{encoding:'base64',skipPreflight:false,maxRetries:2}]];
 await Promise.any(cfg.endpoints[c].map(async u=>assert.equal(await rpc(u,method,args),tx.id)));
}
export async function processChain(ctx,n,c,root){
 const {ic,cfg,keys,journal}=ctx;
 const label=n+'|'+c;
 let evidence,proof=null;
 if(c==='ICP'){
  let id=journal.read('icp-'+n);
  if(!id){
   id=await (ctx.anchorICP??anchorICP)(anchor,root);
   journal.save('icp-'+n,id);
  }
  evidence=await (ctx.receiptICP??receiptICP)(anchor,root,id);
 }else{
  const key=keys[c];
  let line=await ic.signed(label);
  if(line==='0::'){
   const args=await (ctx.prepare??prepare)(cfg,c,key,root);
   await ic.sign([n,c,...args].join('|'));
   line=await ic.signed(label);
  }
  const tx=assembleTicket(c,n,root,key,line);
  const mark=c+'-'+n+'-'+tx.id;
  const last=journal.read(mark);
  if(!last)journal.save(mark,Date.now());
  const send=async()=>{await (ctx.broadcast??broadcast)(cfg,c,tx);console.log(ctx.broadcast?'Simulated broadcast':'Broadcast',label,tx.id)};
  if(!last){await send();return false}
  try{
   evidence=await (ctx.observe??observe)(cfg,c,root,key.from,tx.id);
  }catch(err){
   // Only replay the identical, already signed wire transaction. Never create a replacement.
   if(Date.now()-last>600000){
    journal.save(mark,Date.now());await send();
   }
   throw err;
  }
  if(c!=='BTC')proof=await (ctx.capture??capture)(evidence,cfg.endpoints[c]);
 }
 assert.equal(evidence.root,root);
 const data=JSON.stringify({evidence:compact(evidence),proof});
 journal.save('archive-'+n+'-'+c,data);
 assert.equal(await ic.store(label+'|'+data),'saved');
 return true;
}
export async function cycle(ctx){
 const [max,,,enabled]=(await ctx.ic.status()).split('|').map(Number);
 if(!enabled)return;
 const todo=new Set(chains);
 for(let n=ctx.journal.read('cursor')||1;n<=max&&todo.size;n++){
  const {root}=parse(await ctx.ic.batch(String(n)));
  let done=true;
  for(const c of chains){
   if(!todo.has(c)){done=false;continue}
   if(await ctx.ic.receipt(n+'|'+c))continue;
   todo.delete(c);done=false;
   try{await processChain(ctx,n,c,root)}
   catch(err){console.error('Batch',n,c,err.message.slice(0,160))}
  }
  if(done)ctx.journal.save('cursor',n+1);
 }
}
