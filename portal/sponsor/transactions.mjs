import assert from 'node:assert/strict';
import {IDL} from '@icp-sdk/core/candid';
import {secp256k1 as secp} from '@noble/curves/secp256k1.js';
import {ed25519} from '@noble/curves/ed25519.js';
import {ripemd160} from '@noble/hashes/legacy.js';
import {hexOf,unhex,sha256,bech32,base58,base64,cat,bytes} from '../codec.js';
import {pubResult,signResult} from '../deployer/interface.mjs';
import {address,assemble} from '../deployer/eth.mjs';
import {spec,memoTx} from '../app/network.js';
export const contract='0x28Bba23A66b23E41fDE71476dD5C159883E95ddC';
const d=x=>sha256(sha256(x));
const l=b=>cat(bytes(b.length),b);
const le=(n,size)=>{assert(Number.isSafeInteger(n)&&n>=0&&n<2**(8*size));return bytes(...Array.from({length:size},(_,i)=>Math.floor(n/256**i)%256))};
export function identity(chain,pk){
 assert(pk.length===(chain==='SOL'?32:33));
 const tag=ripemd160(sha256(pk));
 return {pk,tag,from:chain==='BTC'?bech32.encode('bc',[0,...bech32.toWords(tag)]):chain==='ETH'?address(pk):base58.encode(pk)};
}
export async function keys(ic){
 const result={};
 for(const c of ['BTC','ETH','SOL']){
  const [k]=IDL.decode([pubResult],unhex(await ic.key(c)));
  result[c]=identity(c,k.public_key);
 }
 return result;
}
export function bitcoin(root,key,args){
 const [txid,...numbers]=args,[index,value,fee]=numbers.map(Number);
 assert(/^[a-f0-9]{64}$/.test(txid)&&fee>=190&&fee<=5000&&value>=fee+546);
 const point=cat(unhex(txid).reverse(),le(index,4)),seq=bytes(255,255,255,255);
 const outputs=cat(le(0,8),l(unhex(spec('BTC',root).script)),le(value-fee,8),l(cat(bytes(0,20),key.tag)));
 const version=le(2,4),lock=le(0,4),body=cat(bytes(1),point,bytes(0),seq,bytes(2),outputs);
 const script=l(cat(bytes(118,169,20),key.tag,bytes(136,172)));
 const hash=d(cat(version,d(point),d(seq),point,script,le(value,8),seq,d(outputs),lock,le(1,4)));
 const id=hexOf(d(cat(version,body,lock)).reverse());
 return {hash,id,wire:sig=>cat(version,bytes(0,1),body,bytes(2),l(cat(sig,bytes(1))),l(key.pk),lock)};
}
export function assembleTicket(chain,n,root,key,line){
 const [state,request,encoded]=line.split(':');
 assert.equal(state,'2','Signing incomplete or rejected. Inspect the ticket before retrying.');
 const [batch,c,...args]=request.split('|');
 assert.equal(c,chain);assert.equal(+batch,n);
 const [{signature}]=IDL.decode([signResult],unhex(encoded));
 if(chain==='ETH'){
  const tx=[BigInt(args[0]),BigInt(args[1]),60000n,contract,0n,spec('ETH',root,key.from,contract).data];
  return assemble({publicKey:hexOf(key.pk),from:key.from},tx,encoded);
 }
 if(chain==='SOL'){
  const tx=memoTx(spec('SOL',root,key.from),base58.encode(unhex(args[0])));
  assert(ed25519.verify(signature,tx.slice(65),key.pk,{zip215:false}));
  tx.set(signature,1);
  return {raw:base64.encode(tx),id:base58.encode(signature)};
 }
 const b=bitcoin(root,key,args);
 assert(secp.verify(signature,b.hash,key.pk,{prehash:false,lowS:false}));
 const s=secp.Signature.fromBytes(signature),low=s.hasHighS()?new secp.Signature(s.r,secp.Point.Fn.ORDER-s.s):s;
 return {raw:hexOf(b.wire(low.toBytes('der'))),id:b.id};
}
