import assert from 'node:assert/strict';
import {IDL} from '@icp-sdk/core/candid';
import {secp256k1 as secp} from '@noble/curves/secp256k1.js';
import {checksum} from '../app/network.js';
import {creation} from '../native/ethereum.mjs';
import {keccak_256 as hash,hexOf,unhex} from '../codec.js';
import {pubResult,signResult} from './interface.mjs';

export const hex=b=>'0x'+hexOf(b);
const bytes=s=>s.startsWith('0x')?unhex(s.slice(2)):unhex(s);
const num=n=>{const h=BigInt(n).toString(16);return h==='0'?Buffer.alloc(0):Buffer.from(h.length%2?'0'+h:h,'hex')};
export function rlp(x){
 const isList=Array.isArray(x);
 const b=isList?Buffer.concat(x.map(rlp)):typeof x==='string'?bytes(x):num(x);
 if(!isList&&b.length===1&&b[0]<128)return b;
 const prefix=isList?192:128;
 const len=num(b.length);
 return Buffer.concat([Buffer.from(b.length<56?[prefix+b.length]:[prefix+55+len.length,...len]),b]);
}
export function address(pk){
 const p=secp.Point.fromBytes(pk).toBytes(false);
 return checksum(hex(hash(p.slice(1)).slice(-20)));
}
export const predicted=from=>checksum(hex(hash(rlp([from,0])).slice(-20)));
export function getKey(s){
 const {public_key:pk,chain_code:chain}=IDL.decode([pubResult],unhex(s))[0];
 assert(pk.length===33&&chain.length===32);
 return {publicKey:hexOf(pk),from:address(pk)};
}
export function transaction(request,refund){
 const [verb,...fields]=request.split('|');
 assert(fields.every(n=>/^(0|[1-9][0-9]*)$/.test(n)));
 const args=fields.map(BigInt);
 const [nonce,price,value]=verb==='deploy'?[0n,args[0],0n]:args;
 assert(price>=1n&&price<=10000000000n);
 if(verb==='deploy'){
  assert(args.length===1);return [0n,price,90000n,'0x',0n,creation];
 }
 assert(verb==='refund'&&args.length===3&&value>0n&&value<2n**128n&&nonce<2n**64n&&checksum(refund)===refund);
 return [nonce,price,21000n,refund,value,'0x'];
}
export const digest=tx=>hash(rlp([...tx,1,0,0]));
export function assemble(key,tx,response){
 const {signature:raw}=IDL.decode([signResult],unhex(response))[0];
 const pk=unhex(key.publicKey),msg=digest(tx);
 assert.equal(address(pk),key.from);
 const parsed=secp.Signature.fromBytes(raw,'compact');
 assert(secp.verify(raw,msg,pk,{lowS:false,prehash:false}),'Signature mismatch');
 const s=parsed.hasHighS()?secp.Point.Fn.ORDER-parsed.s:parsed.s;
 const sig=new secp.Signature(parsed.r,s);
 const parity=[0,1].find(i=>{
  try{return hexOf(sig.addRecoveryBit(i).recoverPublicKey(msg).toBytes())===key.publicKey}catch{return false}
 });
 assert(parity!==undefined,'Cannot recover the canister signer');
 const wire=rlp([...tx,37+parity,sig.r,s]);
 return {raw:hex(wire),id:hex(hash(wire))};
}
