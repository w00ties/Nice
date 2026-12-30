import assert from 'node:assert/strict';
import {j} from '../codec.js';
import {FORMAT,MODE} from '../journal.js';
import {replay} from '../../v4/protocol.mjs';
import {targets} from '../../v2/batch.mjs';

// Deterministic, single-order journals. No shared sequencer or ICP principal.
export function checkpoint(order){
 assert(Array.isArray(order)&&order.every(e=>e.op==='register'),'Expected an initial registration order');
 const id=j.order(order),registry='direct-'+id.slice(0,56);
 const root=j.batch(registry,1,j.genesis(registry),[order]);
 const archive={registry,mode:MODE,format:FORMAT,blocks:[{orders:[order],root}]};
 const pin={registry,mode:MODE,number:1,root};
 const state=replay(archive,pin);
 assert.equal(state.ignored.length,0);
 assert.equal(state.map.size,order.length);
 return {archive,pin,receipt:{registry,number:1,id,root,delivery:{btc:'unsubmitted',eth:'unsubmitted',sol:'unsubmitted'}}};
}
export function coordinated(archive,pin){
 assert(!pin.registry.startsWith('direct-')&&archive.blocks.length===pin.number);
 assert.equal(replay(archive,pin).ignored.length,0,'Invalid, duplicate or unauthorized registry entries');
 const orders=archive.blocks.at(-1).orders;
 assert.equal(orders.length,1);
 const receipt={id:j.order(orders[0]),number:pin.number,registry:pin.registry,root:pin.root,
  delivery:{btc:'unsubmitted',eth:'unsubmitted',sol:'unsubmitted'}};
 return {source:'local-ic',archive,pin,receipt};
}
export function validate(d){
 const expected=d.source==='local-ic'?coordinated(d.archive,d.pin):checkpoint(d.archive.blocks[0].orders[0]);
 if(!d.source&&d.receipt?.delivery?.sol==='disabled')expected.receipt.delivery.sol='disabled';
 assert.deepEqual(d,expected,'Unexpected checkpoint');
 return expected;
}
export function bitcoinData(d){
 const {pin}=validate(d);
 const script=targets(pin.root).bitcoinScript;
 return {network:'regtest',script,data:script.slice(4),sats:0};
}
const chainId='0xaa36a7';
const address=a=>typeof a==='string'&&/^0x[0-9a-f]{40}$/i.test(a)&&!/^0x0{40}$/i.test(a);
const hash=h=>typeof h==='string'&&/^0x[a-f0-9]{64}$/.test(h);
const qty=x=>{assert(typeof x==='string'&&/^0x(0|[1-9a-f][a-f0-9]*)$/.test(x));return BigInt(x)};
export function ethereumRequest(d,publisher){
 const {pin}=validate(d);
 assert(address(publisher),'Enter a Sepolia publisher address');
 const from=publisher.toLowerCase();
 return {chainId,from,to:from,value:'0x0',data:'0x51523035'+pin.root};
}
// This is an RPC observation, never a trustless proof of consensus.
export async function observe(d,publisher,txid,rpc){
 const req=ethereumRequest(d,publisher);
 assert(hash(txid),'Expected lowercase transaction hash');
 assert.equal(await rpc('eth_chainId',[]),chainId,'Expected Sepolia');
 const t=await rpc('eth_getTransactionByHash',[txid]);
 const r=await rpc('eth_getTransactionReceipt',[txid]);
 assert(t&&r,'Transaction not yet mined or unavailable');
 assert(t.hash===txid&&r.transactionHash===txid&&r.status==='0x1','Wrong or failed transaction');
 assert(t.chainId===chainId&&t.value===req.value&&t.input===req.data,'Wrong chain, amount or data');
 for(const row of [t,r]){
  assert(row.from?.toLowerCase()===req.from&&row.to?.toLowerCase()===req.to,'Wrong publisher or destination');
  assert(hash(row.blockHash)&&row.blockHash===r.blockHash&&row.blockNumber===r.blockNumber&&row.transactionIndex===r.transactionIndex);
 }
 const finalized=await rpc('eth_getBlockByNumber',['finalized',false]);
 assert(finalized&&hash(finalized.hash)&&qty(finalized.number)>=qty(r.blockNumber),'Await finalization');
 const block=await rpc('eth_getBlockByNumber',[r.blockNumber,false]);
 assert(block&&block.number===r.blockNumber&&block.hash===r.blockHash&&Array.isArray(block.transactions)&&block.transactions[Number(qty(r.transactionIndex))]===txid,'Wrong canonical block or index');
 if(finalized.number===block.number)assert.equal(finalized.hash,block.hash);
 assert.equal(await rpc('eth_chainId',[]),chainId);
 return {scope:'Sepolia RPC observation only',root:d.pin.root,txid,publisher:req.from,blockHash:block.hash,blockNumber:block.number,finalizedAt:finalized.number,finalizedHash:finalized.hash};
}
