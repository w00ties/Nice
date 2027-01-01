import {base58,requireOk} from './codec.js';
const assert=Object.assign((v,msg)=>requireOk(v,msg||'Chain response is not confirmed or does not match'),{
 equal:(a,b,msg)=>requireOk(a===b,msg||'Chain response mismatch'),
 notEqual:(a,b,msg)=>requireOk(a!==b,msg)
});
export const GENESIS='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const BTC='000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f';
export const PROGRAM='MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const SYSTEM='11111111111111111111111111111111';
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const eth=s=>typeof s==='string'&&/^0x[0-9a-f]{64}$/.test(s);
const b58=(s,n)=>typeof s==='string'&&s.length<=n*2&&base58.decode(s).length===n;
const qty=v=>{assert(typeof v==='string'&&/^0x(0|[1-9a-f][a-f0-9]*)$/.test(v));return BigInt(v)};
// Direct registrations may include the wallet's compute limit or priority fee.
// Never ignore arbitrary program calls, additional memos or payment instructions.
const LIGHTHOUSE='L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95';
function directMemo(instructions,keys,meta){
 // Recognize only a trailing payer-only guard on an already executed memo.
 // This exception never applies when building, signing or verifying payments.
 const guard=instructions.at(-1);
 if(guard?.programId===LIGHTHOUSE){
  const safe=keys.every((k,i)=>i===0?k.writable===true:k.writable===false&&k.signer===false)
    &&guard.accounts?.length===1&&guard.accounts[0]===keys[0].pubkey
    &&instructions.at(-2)?.programId===PROGRAM&&typeof guard.data==='string'&&guard.data.length<=36
    &&/^06040300[0-9a-f]{16}0403000001000000000000000000$/.test(Array.from(base58.decode(guard.data),v=>v.toString(16).padStart(2,'0')).join(''))
    &&meta.innerInstructions?.length===0&&meta.preTokenBalances?.length===0&&meta.postTokenBalances?.length===0
    &&Number.isSafeInteger(meta.fee)&&meta.fee>0&&meta.preBalances?.length===keys.length&&meta.postBalances?.length===keys.length
    &&meta.preBalances.every((v,i)=>Number.isSafeInteger(v)&&Number.isSafeInteger(meta.postBalances[i])&&v-meta.postBalances[i]===(i===0?meta.fee:0));
  assert(safe,'Unexpected wallet guard or balance change. Check the transaction before proceeding.');
  instructions=instructions.slice(0,-1);
 }
 const seen=new Set();
 let memo;
 for(const ix of instructions){
  if(ix.programId===PROGRAM){
   assert(!memo,'More than one memo in the transaction.');
   memo=ix;continue;
  }
  assert(ix.programId==='ComputeBudget111111111111111111111111111111'&&Array.isArray(ix.accounts)&&ix.accounts.length===0&&typeof ix.data==='string'&&ix.data.length<=13,'Unexpected Solana instruction. Check the transaction in your wallet. Do not resend.');
  const data=base58.decode(ix.data);
  assert(((data[0]===2&&data.length===5)||(data[0]===3&&data.length===9))&&!seen.has(data[0]),'Unexpected compute budget instruction.');
  seen.add(data[0]);
 }
 assert(memo,'This transaction contains no Nice memo.');
 return memo;
}
function checkTime(timestamp,window){
 assert(Number.isSafeInteger(timestamp)&&timestamp>0);
 if(window)assert(timestamp>=window.issued&&timestamp<=window.expires,'Outside payment window. Manual review required');
}
export async function evidence(asset,spec,id,call,window){
 let height,block,time;
 if(asset==='BTC'){
  assert(hex(id)&&await call('/block-height/0')===BTC,'Wrong Bitcoin network or ID');
  const tx=await call('/tx/'+id);
  assert(tx.txid===id&&tx.status.confirmed===true);
  ({block_height:height,block_hash:block,block_time:time}=tx.status);
  const tip=Number(await call('/blocks/tip/height'));
  assert(Number.isSafeInteger(height)&&Number.isSafeInteger(tip)&&height>0&&tip-height>=5&&hex(block),'Need six BTC confirmations');
  assert.equal(await call('/block-height/'+height),block);
  assert.equal(tx.vout.filter(v=>v.scriptpubkey===spec.script&&v.value===0).length,1,'Missing exact Bitcoin data');
  if(window)assert.equal(tx.vout.filter(v=>v.scriptpubkey_address===spec.address&&Number.isSafeInteger(v.value)&&String(v.value)===spec.sats).length,1,'Wrong Bitcoin payment');
 }else if(asset==='ETH'){
  assert(eth(id),'Expected a 0x-prefixed Ethereum transaction hash.');
  assert(await call('eth_chainId',[])==='0x1','Expected Ethereum mainnet.');
  const t=await call('eth_getTransactionByHash',[id]),r=await call('eth_getTransactionReceipt',[id]);
  assert(t&&r,'Ethereum transaction or receipt unavailable. Wait and retry verification only.');
  assert(r.status==='0x1','Ethereum transaction did not succeed.');
  assert(r.transactionHash===id&&t.hash===id&&t.chainId==='0x1','Ethereum transaction ID or chain mismatch.');
  const target=t.to?.toLowerCase(),expected=spec.to.toLowerCase();
  assert(/^0x[0-9a-f]{40}$/.test(target)&&target===r.to?.toLowerCase(),'Ethereum transaction and receipt destinations disagree.');
  assert(qty(t.value)===qty(spec.value),'Unexpected Ethereum transaction value.');
  assert(t.from===r.from&&(window?t.from.toLowerCase()!==expected:t.from.toLowerCase()===spec.from.toLowerCase()),'Ethereum publisher mismatch. Check the sending wallet.');
  if(target===expected){
   assert(t.input===spec.data,'Ethereum calldata does not match this commitment.');
  }else{
   // A delegated wallet can call Nice internally. Prove the exact event,
   // never infer execution from bytes embedded in a wallet batch.
   assert(!window&&['0x2','0x4'].includes(t.type)&&spec.value==='0x0'&&/^0xe3ce094d[0-9a-f]{128}$/.test(spec.data),'Unexpected Ethereum destination or unsupported wallet route.');
   const publisher='0x'+spec.from.slice(2).toLowerCase().padStart(64,'0');
   const topic='0xd4cebf902bc5a93f89fc70c15dca1327ca93c452fecfcdf8756a39ffbb61c04e';
   assert(Array.isArray(r.logs)&&r.logs.filter(l=>!l.removed&&l.address?.toLowerCase()===expected&&
    l.transactionHash===id&&l.blockHash===r.blockHash&&l.topics?.length===2&&l.topics[0]===topic&&
    l.topics[1]===publisher&&l.data==='0x'+spec.data.slice(10)).length===1,'Missing or duplicate Nice event in delegated transaction.');
  }
  assert(t.blockNumber===r.blockNumber&&t.blockHash===r.blockHash&&eth(r.blockHash)&&t.transactionIndex===r.transactionIndex,'Ethereum receipt block or position mismatch.');
  const f=await call('eth_getBlockByNumber',['finalized',false]);
  assert(f&&qty(f.number)>=qty(r.blockNumber),'Awaiting Ethereum finality');
  const b=await call('eth_getBlockByNumber',[r.blockNumber,false]);
  assert(b.hash===t.blockHash&&b.number===t.blockNumber&&Array.isArray(b.transactions)&&b.transactions[Number(qty(t.transactionIndex))]===id,'Ethereum block does not contain this transaction at the reported position.');
  block=b.hash;height=Number(qty(b.number));time=Number(qty(b.timestamp));
 }else{
  assert(asset==='SOL'&&b58(id,64),'Enter the Solana transaction signature from the wallet history, not the declaration signature.');
  assert(await call('getGenesisHash',[])===GENESIS,'Solana provider returned another network.');
  const row=await call('getTransaction',[id,{encoding:'jsonParsed',commitment:'finalized',maxSupportedTransactionVersion:0}]);
  assert(row!=null,'A provider cannot see a finalized transaction yet. Check the signature, wait a minute and use Verify again. Do not resend.');
  assert(row.meta?.err===null,'Solana reported a failed transaction or missing execution data. Check its status in the explorer.');
  assert(row.transaction?.signatures?.[0]===id,'Provider returned a different transaction signature.');
  const {accountKeys,instructions}=row.transaction.message;
  const payer=accountKeys[0];
  assert(payer?.signer===true&&Array.isArray(instructions),'Missing Solana payer or instructions.');
  if(window)assert(instructions.length===2,'Expected exactly one payment and one memo.');
  const memo=window?instructions.at(-1):directMemo(instructions,accountKeys,row.meta);
  assert(memo.programId===PROGRAM&&memo.parsed===spec.memo,'The memo does not match this backup. Check the selected registration and transaction.');
  if(window){
   const ix=instructions[0],info=ix.parsed?.info;
   assert(ix.programId===SYSTEM&&ix.parsed?.type==='transfer'&&info.source===payer.pubkey&&info.destination===spec.to&&info.source!==info.destination);
   assert(Number.isSafeInteger(info.lamports)&&String(info.lamports)===spec.lamports);
  }else assert.equal(payer.pubkey,spec.signer,'Publisher mismatch. Enter the wallet that paid the Solana transaction fee.');
  const result=await call('getSignatureStatuses',[[id],{searchTransactionHistory:true}]);
  const status=result.value[0];
  assert(status?.confirmationStatus==='finalized','Awaiting finalized Solana status. Wait a minute and click Verify again. Do not resend.');
  assert(status.err===null&&status.slot===row.slot,'Transaction status and slot do not agree.');
  const b=await call('getBlock',[row.slot,{encoding:'json',transactionDetails:'signatures',rewards:false,commitment:'finalized',maxSupportedTransactionVersion:0}]);
  assert(b&&b58(b.blockhash,32)&&b.signatures.includes(id),'Could not confirm the signature in the finalized Solana block. Retry Verify, not publication.');
  block=b.blockhash;height=row.slot;time=row.blockTime;
 }
 checkTime(time,window);
 assert(Number.isSafeInteger(height)&&height>0);
 return {asset,id,block,height,time};
}
export async function consensus(asset,spec,id,clients,window,gather=tasks=>Promise.all(tasks)){
 assert(Array.isArray(clients)&&clients.length===2);
 const [a,b]=await gather(clients.map(client=>evidence(asset,spec,id,client,window)));
 assert(['asset','id','block','height','time'].every(k=>a[k]===b[k]),'Chain observations disagree');return a;
}
let relayRead;
export function installSolReader(fn){relayRead=fn}
export function providers(asset,urls){
 assert(Array.isArray(urls)&&urls.length===2,'Configure two independent endpoints');
 const endpoints=urls.map(s=>new URL(s));
 assert.notEqual(endpoints[0].hostname,endpoints[1].hostname,'Use distinct provider hosts');
 return endpoints.map(url=>{
  assert(url.protocol==='https:'&&!url.username&&!url.password&&!url.hash);
  return async(method,params)=>{
   const u=new URL(url);
   const options={redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)};
   if(asset==='BTC')u.pathname=u.pathname.replace(/\/$/,'')+method;
   else{
    assert(['eth_chainId','eth_getCode','eth_getTransactionByHash','eth_getTransactionReceipt','eth_getBlockByNumber','getGenesisHash','getSignaturesForAddress','getLatestBlockhash','isBlockhashValid','getSlot','getTransaction','getBlock','getSignatureStatuses'].includes(method));
    Object.assign(options,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
   }
   const unavailable=message=>{throw Object.assign(Error(message),{unavailableHost:url.hostname})};
   const label=url.hostname+' '+method;
   const local=asset==='SOL'&&globalThis.location?.origin==='http://127.0.0.1:8764'
    ?['https://solana-rpc.publicnode.com/','https://api.mainnet.solana.com/'].indexOf(u.href):-1;
   if(local<0&&asset==='SOL'&&relayRead){
    const index=['https://solana-rpc.publicnode.com/','https://api.mainnet.solana.com/'].indexOf(u.href);
    if(index>=0)return relayRead(index,method,params);
   }
   const res=await fetch(local<0?u:'/sol-read/'+local,options).catch(()=>unavailable(label+' unreachable. Check the network or change providers in Settings.'));
   if(!res.ok&&asset==='SOL'&&res.status===400){
    const code=await res.json().then(x=>x?.error?.code).catch(()=>null);
    unavailable(label+' returned HTTP 400'+(Number.isInteger(code)?' (RPC '+code+')':''));
   }
   if(!res.ok)unavailable(label+' returned HTTP '+res.status);
   if(asset==='BTC')return method.endsWith('/utxo')||method==='/fee-estimates'||method.startsWith('/tx/')&&!method.endsWith('/hex')?res.json():(await res.text()).trim();
   const x=await res.json();
   if(asset==='ETH'&&method==='eth_getCode'&&x?.error?.code===-32000&&/state not available: historical state|historical state .*not available|missing trie node|state is pruned/i.test(x.error.message))
    unavailable(label+' cannot read historical state for this block. Choose an archive RPC in Settings.');
   if([-32601,429,403,-32005].includes(x?.error?.code))unavailable(label+' unavailable (RPC '+x.error.code+')');
   assert(!x.error,label+' failed (RPC '+Number(x.error?.code)+'). Check provider support in Settings.');assert(x.id===1&&x.jsonrpc==='2.0'&&!x.error&&Object.hasOwn(x,'result'));return x.result;
  };
 });
}
