import assert from 'node:assert/strict';
import {ed25519} from '@noble/curves/ed25519.js';
import {base58,base64,hexOf} from '../codec.js';
import {solanaPlan} from '../chains.js';
import {validate} from './direct-core.mjs';

export const DEVNET='EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const programId='MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
function decode(value,n){
 assert(typeof value==='string'&&value.length<=n*2,'Invalid base58 length');
 const bytes=base58.decode(value);
 assert(bytes.length===n&&base58.encode(bytes)===value,'Invalid base58 value');
 return bytes;
}
export function solWallet(address){
 const pub=decode(address,32);
 const point=ed25519.Point.fromHex(hexOf(pub));
 assert(point.isTorsionFree()&&!point.isSmallOrder(),'Use an Ed25519 signing wallet');
 return hexOf(pub);
}
export function solSignature(input){
 if(input.endsWith('==')){
  const bytes=base64.decode(input);
  assert(bytes.length===64&&base64.encode(bytes)===input,'Invalid base64 signature');
  return input;
 }
 return base64.encode(decode(input,64));
}
export function memo(d){
 const {pin}=validate(d);
 return {network:'solana:devnet',programId,memo:'QR05:'+pin.root};
}
async function network(rpc){
 assert.equal(await rpc('getGenesisHash',[]),DEVNET,'Expected Solana Devnet');
}
export async function unsignedSolana(d,payer,rpc){
 const spec=memo(d);
 solWallet(payer);
 await network(rpc);
 const {value}=await rpc('getLatestBlockhash',[{commitment:'finalized'}]);
 decode(value.blockhash,32);
 assert(Number.isSafeInteger(value.lastValidBlockHeight)&&value.lastValidBlockHeight>0);
 const plan=solanaPlan(d.pin.root,decode(payer,32),value.blockhash);
 return {...spec,feePayer:payer,genesisHash:DEVNET,...{blockhash:value.blockhash,lastValidBlockHeight:value.lastValidBlockHeight},
  unsignedTransactionBase64:base64.encode(plan.finish(new Uint8Array(64)))};
}
export function verifySolanaBytes(d,payer,signature,wire){
 validate(d);
 solWallet(payer);
 const sig=decode(signature,64);
 assert(typeof wire==='string'&&wire.length<=1644,'Invalid wire transaction');
 const raw=base64.decode(wire);
 assert(raw.length>165&&raw.length<=1232&&base64.encode(raw)===wire);
 // One signature, legacy header, two keys, recent blockhash. Rebuild the
 // entire message so extra transfers, accounts and instructions fail.
 const offset=1+64+3+1+2*32;
 const blockhash=base58.encode(raw.slice(offset,offset+32));
 const key=decode(payer,32);
 const plan=solanaPlan(d.pin.root,key,blockhash);
 assert(Buffer.from(raw).equals(Buffer.from(plan.finish(sig))),'Transaction differs from the exact memo-only request');
 assert(ed25519.verify(sig,plan.message,key,{zip215:false}),'Invalid transaction signature');
 return {signature,feePayer:payer,root:d.pin.root,blockhash};
}
export async function observeSolana(d,payer,signature,rpc){
 validate(d);
 solWallet(payer);
 decode(signature,64);
 await network(rpc);
 const tx=await rpc('getTransaction',[signature,{encoding:'base64',commitment:'finalized',maxSupportedTransactionVersion:0}]);
 assert(tx&&tx.meta?.err===null&&Number.isSafeInteger(tx.slot)&&tx.slot>0,'Transaction failed or not finalized');
 assert(tx.transaction?.[1]==='base64','Expected base64 transaction');
 const signed=verifySolanaBytes(d,payer,signature,tx.transaction[0]);
 const status=await rpc('getSignatureStatuses',[[signature],{searchTransactionHistory:true}]);
 const item=status.value?.[0];
 assert(item?.confirmationStatus==='finalized'&&item.err===null&&item.slot===tx.slot,'RPC status mismatch');
 await network(rpc);
 return {...signed,scope:'Devnet RPC observation only',genesisHash:DEVNET,slot:tx.slot,transactionBase64:tx.transaction[0]};
}
