import assert from 'node:assert/strict';
import {batch,inclusion,publicRoot,request,archive,report,sealed,enqueue} from './dist/nice.mjs';
import {merkle} from '../native/protocol.mjs';
import {base58} from '../codec.js';
import {ed25519} from '@noble/curves/ed25519.js';
globalThis.fetch=()=>{throw Error('Network forbidden in tests')};
const roots=Array.from({length:64},(_,i)=>(i+1).toString(16).padStart(128,'0'));
for(const count of [1,2,3,5,31,63,64]){
 const rows=roots.slice(0,count),expected=merkle(rows);
 const {root,records}=batch(rows);
 assert.equal(root,expected.root);
 for(const [i,r] of records.entries()){
  assert.equal(inclusion(rows[i],r),root);
  assert.deepEqual(r.path,expected.paths[i]);
  assert.throws(()=>inclusion('fa'.repeat(64),r));
 }
}
for(const rows of [[],[roots[0],roots[0]],[...roots,'ff'.repeat(64)],['0'.repeat(128)],['ab'],['AB'.repeat(64)]])assert.throws(()=>batch(rows));
const root=roots[0];
const eth=request('ETH',root,'0x'+'11'.repeat(20));
assert.equal(eth.chainId,'0x1');assert.equal(eth.value,'0x0');
assert.equal(eth.to,'0x28Bba23A66b23E41fDE71476dD5C159883E95ddC');
assert(eth.data.endsWith(root));
assert.equal(request('BTC',root).script,'6a4451523036'+root);
assert.equal(request('SOL',root,base58.encode(ed25519.keygen().publicKey)).memo,'QR06:'+root);
assert.equal(request('ICP',root).canister,'grtpc-iyaaa-aaaaa-qh5aq-cai');
assert.throws(()=>request('DOGE',root));
assert.throws(()=>publicRoot({box:{}}));
await assert.rejects(sealed(0),/batch number/);
await assert.rejects(report(1,root,{chain:'BTC',id:'bad'}),/Invalid pilot/);
await assert.rejects(enqueue('bad'),/nonzero/);
await assert.rejects(archive({box:{}},{}),/canonical/);
console.log('SDK passed independent batch vectors, paths, four request types and invalid input checks.');
import {sameTransaction} from './guard.js';
import {psbt} from '../app/bitcoin.js';
const unsigned=psbt(root,'bc1qfunta89v06fxravp3yzg3nffs7n6qkugymq4un','ab'.repeat(32),1,2000,210).hex;
assert.equal(sameTransaction(unsigned,unsigned),unsigned);
assert.throws(()=>sameTransaction(unsigned,unsigned.replace(root,'fc'.repeat(64))));
assert.throws(()=>sameTransaction(unsigned,unsigned.slice(0,20)));
console.log('PSBT transaction change and truncation rejected.');
