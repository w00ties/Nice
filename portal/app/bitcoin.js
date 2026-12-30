import {sha256,cat,bytes,hexOf,unhex,requireOk as ok} from '../codec.js';
import {canonical} from '../client.js';
const double=b=>sha256(sha256(b));
const id=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
function le(n,l){
 ok(Number.isSafeInteger(n)&&n>=0&&n<2**(8*l));
 const a=new Uint8Array(l);for(let i=0;i<l;i++){a[i]=n%256;n=Math.floor(n/256)}return a;
}
const short=b=>{ok(b.length<253);return cat(bytes(b.length),b)};
export function psbt(root,address,txid,index,value,fee){
 ok(id(txid)&&/^[a-f0-9]{128}$/.test(root)&&address.startsWith('bc1q'));
 ok(Number.isSafeInteger(fee)&&fee>=190&&fee<=5000&&value-fee>=546,'Select a larger input or a fee from 190 to 5,000 sats.');
 const script=unhex(canonical('bitcoin:mainnet',address,true).wallet);
 const unsigned=cat(le(2,4),bytes(1),unhex(txid).reverse(),le(index,4),bytes(0),unhex('fdffffff'),bytes(2),
  le(0,8),short(unhex('6a4451523036'+root)),le(value-fee,8),short(script),le(0,4));
 const witness=cat(le(value,8),short(script));
 return {change:value-fee,fee,address,index,txid,hex:hexOf(cat(unhex('70736274ff0100'),short(unsigned),unhex('000101'),short(witness),bytes(0,0,0)))};
}
// Optional address lookup. Never automatically spend an output.
export async function choices(address,clients){
 canonical('bitcoin:mainnet',address,true);
 ok(clients.length===2&&/^bc1q[a-z0-9]{38}$/.test(address),'Use a native SegWit bc1q payment account.');
 const lists=await Promise.all(clients.map(async call=>{
  const rows=await call('/address/'+address+'/utxo');
  ok(Array.isArray(rows)&&rows.length<=10000,'Use manual selection for large wallets.');
  return new Map(rows.filter(r=>r.status?.confirmed===true&&id(r.txid)&&Number.isInteger(r.vout)&&r.vout>=0&&r.vout<10000&&Number.isSafeInteger(r.value)&&r.value>=736)
   .map(r=>[r.txid+':'+r.vout,{txid:r.txid,index:r.vout,value:r.value}]));
 }));
 const outputs=[...lists[0]].filter(([k,r])=>lists[1].get(k)?.value===r.value).map(([,r])=>r);
 ok(outputs.length,'No matching confirmed outputs. Check both providers and your wallet.');
 const rates=await Promise.all(clients.map(async call=>{try{return (await call('/fee-estimates'))['6']}catch{return null}}));
 // One P2WPKH input, a zero-value marker and one P2WPKH change output.
 const estimate=rates.every(r=>Number.isFinite(r)&&r>0)?Math.max(190,Math.ceil(190*Math.max(...rates))):null;
 return {outputs,fee:estimate<=5000?estimate:null};
}
export async function fund(root,address,txid,index,fee,clients){
 ok(id(txid)&&Number.isInteger(index)&&index>=0&&index<10000,'Enter a transaction ID and output index.');
 const results=await Promise.all(clients.map(async call=>{
  ok(await call('/block-height/0')==='000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f');
  const t=await call('/tx/'+txid),out=t.vout[index];
  ok(t.txid===txid&&t.status.confirmed===true&&out?.scriptpubkey===canonical('bitcoin:mainnet',address,true).wallet,'Input not confirmed for this address.');
  ok((await call('/tx/'+txid+'/outspend/'+index)).spent===false,'Output already spent.');
  return out.value;
 }));
 ok(results.length===2&&results[0]===results[1],'Providers disagree on input');
 return psbt(root,address,txid,index,results[0],fee);
}
const markers={BTC:'51523036',DOGE:'4e443031',LTC:'4e4c3031'};
export function strip(raw,root,asset='BTC'){
 ok(Object.hasOwn(markers,asset));
 ok(typeof raw==='string'&&raw.length<=40000&&/^[0-9a-f]+$/.test(raw)&&/^[a-f0-9]{128}$/.test(root));
 const b=unhex(raw);let cursor=0;
 const take=n=>{ok(cursor+n<=b.length);const a=b.slice(cursor,cursor+n);cursor+=n;return a};
 const size=()=>{const x=take(1)[0];if(x<253)return x;ok(x===253);const y=take(2),n=y[0]+256*y[1];ok(n>=253);return n};
 const version=take(4),wit=b[cursor]===0;
 if(asset==='DOGE')ok(!wit,'Expected a legacy Dogecoin transaction');
 if(wit)ok(hexOf(take(2))==='0001');
 const start=cursor,n=size();ok(n>=1&&n<=500);
 for(let i=0;i<n;i++){take(36);take(size());take(4)}
 const outs=size();let hits=0;
 for(let i=0;i<outs;i++){
  const zero=take(8).every(x=>x===0);
  if(hexOf(take(size()))==='6a44'+markers[asset]+root&&zero)hits++;
 }
 ok(hits===1,'Missing unique zero-value commitment');
 const body=b.slice(start,cursor);
 if(wit)for(let i=0;i<n;i++){const count=size();for(let j=0;j<count;j++)take(size())}
 const result=cat(version,body,take(4));ok(cursor===b.length);return result;
}
export function verifyBTC(root,e,trusted){return verifyProof(root,e,trusted,'BTC')}
export function verifyDoge(root,e,trusted){return verifyProof(root,e,trusted,'DOGE')}
export function verifyLTC(root,e,trusted){return verifyProof(root,e,trusted,'LTC')}
function verifyProof(root,e,trusted,asset){
 const {stripped,header,index,branch}=e.bitcoinProof;
 ok(id(trusted)&&e.root===root&&e.observation.asset===asset&&e.observation.block===trusted&&header.length===160&&hexOf(double(unhex(header)).reverse())===trusted,'Trusted block mismatch');
 const raw=strip(stripped,root,asset);
 ok(hexOf(raw)===stripped&&Array.isArray(branch)&&branch.length<=24&&Number.isInteger(index)&&index>=0&&index<2**branch.length);
 let x=double(raw),p=index;
 ok(hexOf(x.slice().reverse())===e.observation.id);
 for(const peer of branch){
  ok(id(peer)&&(!(p%2)||peer!==hexOf(x)));
  x=double(p%2?cat(unhex(peer),x):cat(x,unhex(peer)));p>>=1;
 }
 ok(hexOf(x)===header.slice(72,136),'Invalid Merkle branch');return true;
}
export async function btcProof(e,call){
 const {id,block,height}=e.observation;
 const [raw,header,m]=await Promise.all([call('/tx/'+id+'/hex'),call('/block/'+block+'/header'),call('/tx/'+id+'/merkle-proof')]);
 ok(m.block_height===height&&Array.isArray(m.merkle)&&m.merkle.length<=24);
 const bitcoinProof={stripped:hexOf(strip(raw,e.root)),header,index:m.pos,branch:m.merkle.map(h=>hexOf(unhex(h).reverse()))};
 verifyBTC(e.root,{...e,bitcoinProof},block);return bitcoinProof;
}
