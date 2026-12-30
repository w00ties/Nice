import assert from 'node:assert/strict';
import {LIVE} from '../journal.js';
import {writer,validateOrder,inspectHistory} from '../release/suites.mjs';
import {destination} from '../release/fees.mjs';
import {consensus} from '../release/settlement.mjs';
import {bitcoinProof} from '../release/bitcoin-proof.mjs';
import {verifyAnchor} from '../../v2/bitcoin.mjs';
import {contractSpec,contractCheck,logCheck} from './ethereum.mjs';
export const suite=writer(LIVE);
export function direct(events){
 const id=validateOrder(LIVE,events);
 const registry='nice-'+id.slice(0,56),j=suite.journal;
 const root=j.batch(registry,1,j.genesis(registry),[events]);
 const pin={registry,mode:LIVE,number:1,root};
 const archive={registry,mode:LIVE,format:suite.format,blocks:[{orders:[events],root}]};
 const state=inspectHistory(archive,pin);
 assert.equal(state.map.size,events.length);
 return {id,archive,pin};
}
export function checkDirect(archive,pin){
 const d=direct(archive.blocks[0].orders[0]);
 assert.deepEqual(d.pin,pin);assert.deepEqual(d.archive,archive);return d;
}
export function request(root,asset,publisher,contract){
 assert(/^[a-f0-9]{128}$/.test(root)&&!/^0+$/.test(root));
 if(asset==='BTC'){
  const data='51523036'+root;
  return {network:'bitcoin:mainnet',data,script:'6a44'+data};
 }
 if(asset==='ETH')return contractSpec(root,contract,publisher);
 assert.equal(asset,'SOL');
 return {network:'solana:mainnet-beta',programId:'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',memo:'QR06:'+root,signer:destination('SOL',publisher)};
}
export async function observe(root,asset,txid,publisher,contract,clients){
 const spec=request(root,asset,publisher,contract);
 const verified=clients.map(call=>async (method,params)=>{
  const res=await call(method,params);
  if(asset==='ETH'&&method==='eth_getTransactionReceipt'&&res)logCheck(spec,res);
  return res;
 });
 const observation=await consensus(asset,spec,txid,verified);
 if(asset==='ETH')await contractCheck(contract,clients,'0x'+observation.height.toString(16));
 const evidence={format:'Nice-native-1',root,spec,observation};
 if(asset==='BTC'){
  const pin={mode:LIVE,root};
  evidence.bitcoinProof=await Promise.any(clients.map(call=>bitcoinProof(pin,observation,call)));
  assert.equal(verifyAnchor(root,evidence.bitcoinProof,observation.block,'QR06'),txid);
 }
 return evidence;
}
// Anchor references contain no wallet signature, password, seed or payment data.
export function reference(e){
 const {observation:{asset,id},spec,root}=e;
 return {asset,root,id,publisher:spec.signer??spec.from??''};
}
export function merkle(leaves){
 assert(Array.isArray(leaves)&&leaves.length>0&&leaves.length<=64);
 assert(new Set(leaves).size===leaves.length);
 let row=leaves.map(root=>{assert(/^[a-f0-9]{128}$/.test(root));return suite.hash('Nice/leaf/1|'+root)});
 const levels=[row];
 while(row.length>1){
  const next=[];
  for(let i=0;i<row.length;i+=2)next.push(suite.hash('Nice/node/1|'+row[i]+'|'+(row[i+1]??row[i])));
  levels.push(next);row=next;
 }
 return {root:suite.hash('Nice/batch/1|'+leaves.length+'|'+row[0]),paths:leaves.map((leaf,index)=>{
  let p=index;
  const siblings=levels.slice(0,-1).map(level=>{const h=level[p^1]??level[p];p>>=1;return h});
  return {leaf,index,count:leaves.length,siblings};
 })};
}
export function inclusion(path,expected){
 let {leaf,index,count,siblings}=path;
 assert(Number.isInteger(index)&&Number.isInteger(count)&&index>=0&&index<count&&count<=64);
 assert(/^[a-f0-9]{128}$/.test(leaf)&&Array.isArray(siblings)&&siblings.length<=6);
 let h=suite.hash('Nice/leaf/1|'+leaf);
 for(const x of siblings){
  assert(count>1&&/^[a-f0-9]{128}$/.test(x));
  if((index^1)>=count)assert.equal(x,h);
  h=suite.hash('Nice/node/1|'+(index%2?x+'|'+h:h+'|'+x));
  index>>=1;count=Math.ceil(count/2);
 }
 assert.equal(count,1);assert.equal(suite.hash('Nice/batch/1|'+path.count+'|'+h),expected);
 return true;
}
