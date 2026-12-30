import {buildReceipt,verifyEvent} from './ethereum.js';
import {requireOk as ok} from '../codec.js';
import {providers} from '../readers.js';
import {verifyMemo,fromParsed} from './solana.js';
export async function capture(e,urls){
 const {asset,id,block,height}=e.observation;
 let error;
 if(asset==='SOL'){
  for(const read of providers('SOL',urls)){
   try{return fromParsed(e,await read('getTransaction',[id,{encoding:'jsonParsed',commitment:'finalized',maxSupportedTransactionVersion:0}]))}
   catch(err){error=err}
  }
 }
 for(const url of urls){
  async function rpc(method,params){
   const u=new URL(url);ok(u.protocol==='https:'&&!u.username&&!u.password);
   const r=await fetch(u,{method:'POST',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(25000),headers:{'content-type':'application/json'},body:JSON.stringify({id:1,jsonrpc:'2.0',method,params})});
   ok(r.ok,'Provider HTTP '+r.status);const x=await r.json();ok(x.id===1&&x.result,method+' unavailable');return x.result;
  }
  try{
   if(asset==='ETH'){
    const at='0x'+height.toString(16);
    const [h,rows]=await Promise.all([rpc('eth_getBlockByNumber',[at,false]),rpc('eth_getBlockReceipts',[at])]);
    const proof=buildReceipt(h,rows,id);
    verifyEvent(e.root,e.spec.from,block,proof);return proof;
   }
   ok(asset==='SOL');
   const tx=await rpc('getTransaction',[id,{encoding:'base64',commitment:'finalized',maxSupportedTransactionVersion:0}]);
   ok(tx.slot===height&&tx.meta?.err===null);
   const proof={transaction:tx.transaction[0]};
   verifyMemo(e.root,e.spec.signer,id,proof.transaction);return proof;
  }catch(err){error=err}
 }
 throw Error('No archive proof retrieved. Keep your original receipt and retry with another provider. '+(error?.message||''));
}
