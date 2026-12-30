import assert from 'node:assert/strict';
import {parseTx,verifyAnchor} from '../../v2/bitcoin.mjs';
import {writer,inspectHistory} from './suites.mjs';
export function offlineBitcoin(history,pin,evidence,block){
 inspectHistory(history,pin);
 assert.deepEqual(evidence.pin,pin);
 const btc=evidence.observations.BTC;
 assert.equal(btc.block,block);
 const txid=verifyAnchor(pin.root,evidence.bitcoinProof,block,writer(pin.mode).marker);
 assert.equal(txid,btc.id);
 return txid;
}
export async function bitcoinProof(pin,btc,client){
 const marker=writer(pin.mode).marker;
 const [raw,header,m]=await Promise.all([client('/tx/'+btc.id+'/hex'),client('/block/'+btc.block+'/header'),client('/tx/'+btc.id+'/merkle-proof')]);
 assert(m.block_height===btc.height&&Array.isArray(m.merkle)&&m.merkle.length<=24);
 const branch=m.merkle.map(v=>{
  assert(/^[a-f0-9]{64}$/.test(v));
  return Buffer.from(v,'hex').reverse().toString('hex');
 });
 const proof={header,index:m.pos,branch,stripped:parseTx(raw,pin.root,marker).stripped};
 assert.equal(verifyAnchor(pin.root,proof,btc.block,marker),btc.id);
 return proof;
}
