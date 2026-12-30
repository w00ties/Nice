import test from 'node:test';
import assert from 'node:assert/strict';
import {relayReader} from './client.js';
import {GENESIS} from '../readers.js';
const ok=result=>({status:200n,body:new TextEncoder().encode(JSON.stringify({jsonrpc:'2.0',id:1,result}))});
const genesis=read=>read(1,'getGenesisHash',[]);
test('temporary read retries once on the same provider and overlapping checks share work',async()=>{
 const keys=[];
 const read=relayReader(key=>{keys.push(key);if(keys.length===1)throw Error('Solana HTTPS outcall rejected');return ok(GENESIS)},async()=>{});
 assert.deepEqual(await Promise.all([genesis(read),genesis(read)]),[GENESIS,GENESIS]);
 assert.deepEqual(keys,['1|getGenesisHash|','1|getGenesisHash|']);
 await genesis(read);
 assert.equal(keys.length,3);
});
test('bounded retries and permanent failures',async()=>{
 for(const [failure,n,message] of [[{status:429n},2,/429/],[{status:503n},2,/503/],[{status:403n},1,/403/],[ok('devnet'),1,/another network/],[Error('Nice relay budget unavailable'),1,/reserve limit/],[Error('failed to fetch'),2,/failed twice/],[{status:200n,body:[]},1,/invalid JSON/]]){
  let count=0;
  const read=relayReader(()=>{count++;if(failure instanceof Error)throw failure;return failure},async()=>{});
  await assert.rejects(genesis(read),message);
  await assert.rejects(read(1,'sendTransaction',[]),/Unsupported/);
  assert.equal(count,n);
 }
});
