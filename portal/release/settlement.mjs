import assert from 'node:assert/strict';
import {hexOf,text} from '../codec.js';
import {writer,inspectHistory} from './suites.mjs';
import {validateQuote,destination} from './fees.mjs';
import {PROGRAM} from '../readers.js';
export {evidence,consensus,providers} from '../readers.js';
function request(asset,tag,digest,to,units){
 const data=hexOf(text(tag))+digest;
 if(asset==='BTC')return {network:'bitcoin:mainnet',data,script:'6a44'+data,...to&&{address:to,sats:units}};
 if(asset==='ETH')return {chainId:'0x1',to,value:'0x'+BigInt(units).toString(16),data:'0x'+data,...units==='0'&&{from:to}};
 assert(asset==='SOL');
 return {network:'solana:mainnet-beta',programId:PROGRAM,memo:tag+':'+digest,...(units==='0'?{signer:to}:{to,lamports:units})};
}
export function payment(q,events){
 validateQuote(q,events);
 return request(q.asset,'QR6P',q.id,q.treasury,q.units);
}
export function anchors(archive,pin,q,publishers){
 const s=writer(pin.mode);
 inspectHistory(archive,pin);
 const orders=archive.blocks[pin.number-1].orders;
 assert.equal(orders.length,1);
 validateQuote(q,orders[0]);
 assert(pin.registry===q.registry&&pin.mode===q.suite);
 const assets=q.plan==='all'?['BTC','ETH','SOL']:[q.asset];
 return Object.fromEntries(assets.map(a=>{
  const addr=a==='BTC'?undefined:destination(a,publishers[a]);
  return [a,request(a,s.marker,pin.root,addr,'0')];
 }));
}
