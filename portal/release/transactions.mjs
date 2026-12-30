import assert from 'node:assert/strict';
import {base58,bytes,cat,text,base64} from '../codec.js';
import {solWallet} from '../local-ic/direct-solana.mjs';
import {payment} from './settlement.mjs';

export function checkout(invoice,events,now=Math.floor(Date.now()/1000)){
 const q=invoice.quote;
 assert(now>=q.issued&&now<q.expires,'Expired or future invoice');
 const spec=payment(q,events);
 assert.deepEqual(spec,invoice.payment);
 return {asset:q.asset,spec,expires:q.expires,order:q.order,cents:q.cents,plan:q.plan};
}

export function solWire(spec,payer,hash){
 solWallet(payer);
 const recent=base58.decode(hash);
 assert(recent.length===32&&base58.encode(recent)===hash);
 const key=base58.decode(payer),memo=text(spec.memo),program=base58.decode(spec.programId);
 assert(spec.programId==='MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
 assert(/^QR(6P|06):[0-9a-f]{128}$/.test(spec.memo));
 const pay=spec.memo.startsWith('QR6P');
 const memoIx=cat(bytes(pay?3:1,0,133,1),memo);
 let message;
 if(pay){
  solWallet(spec.to);
  assert(spec.to!==payer&&/^[1-9][0-9]*$/.test(spec.lamports));
  const units=BigInt(spec.lamports);
  assert(units<=BigInt(Number.MAX_SAFE_INTEGER));
  const amount=new Uint8Array(8);
  new DataView(amount.buffer).setBigUint64(0,units,true);
  const transfer=cat(bytes(2,2,0,1,12,2,0,0,0),amount);
  message=cat(bytes(1,0,2,4),key,base58.decode(spec.to),new Uint8Array(32),program,recent,bytes(2),transfer,memoIx);
 }else{
  assert(spec.signer===payer,'Connect the configured publisher');
  message=cat(bytes(1,0,1,2),key,program,recent,bytes(1),memoIx);
 }
 return base64.encode(cat(bytes(1),new Uint8Array(64),message));
}
export function btcOutputs(spec){
 assert(spec.network==='bitcoin:mainnet'&&/^(51523650|51523036)[0-9a-f]{128}$/.test(spec.data)&&spec.script==='6a44'+spec.data);
 const outputs=[{data:spec.data}];
 if(spec.data.startsWith('51523650')){
  assert(spec.address&&/^[1-9][0-9]*$/.test(spec.sats));
  const sats=BigInt(spec.sats);
  assert(sats>=546n&&sats<=2100000000000000n);
  outputs.push({[spec.address]:String(sats/100000000n)+'.'+String(sats%100000000n).padStart(8,'0')});
 }else assert(!spec.address&&!spec.sats);
 return outputs;
}
export function checkPSBT(spec,funded,decoded,cap){
 const outputs=btcOutputs(spec);
 const sats=v=>{const n=Math.round(v*1e8);assert(typeof v==='number'&&Number.isSafeInteger(n)&&n>=0&&n/1e8===v);return n};
 const fees=sats(decoded.fee);
 assert(Number.isSafeInteger(cap)&&fees>0&&fees<=cap&&sats(funded.fee)===fees,'Fee exceeds cap or mismatch');
 const v=decoded.tx.vout;
 assert(v.length===outputs.length+1&&funded.changepos>=0&&funded.changepos<v.length,'Expected change');
 const change=v[funded.changepos];
 assert(sats(change.value)>=546&&change.scriptPubKey.address,'Invalid change');
 const external=v.filter(x=>x!==change);
 assert(external.filter(o=>o.scriptPubKey.hex===spec.script&&sats(o.value)===0).length===1);
 if(spec.address)assert(external.some(o=>o.scriptPubKey.address===spec.address&&String(sats(o.value))===spec.sats));
 return {feeSats:fees,change:change.scriptPubKey.address};
}
