import {cat,bytes,unhex,hexOf,keccak_256 as hash,requireOk as ok} from '../codec.js';
const empty=bytes(),hex=b=>'0x'+hexOf(b);
function raw(s,n){
 ok(typeof s==='string'&&/^0x([0-9a-f]{2})*$/.test(s)&&(n===undefined||s.length===2+n*2),'Invalid Ethereum bytes');
 return unhex(s.slice(2));
}
function int(n){
 if(!n)return empty;
 const h=n.toString(16);return unhex(h.length%2?'0'+h:h);
}
function quantity(s){ok(typeof s==='string'&&/^0x(0|[1-9a-f][0-9a-f]{0,63})$/.test(s));return int(BigInt(s))}
function rlp(x){
 const list=Array.isArray(x),b=list?cat(...x.map(rlp)):x,n=b.length,tag=list?192:128;
 if(!list&&n===1&&b[0]<128)return b;
 return n<56?cat(bytes(tag+n),b):cat(bytes(tag+55+int(n).length),int(n),b);
}
const headerFields='parentHash sha3Uncles miner stateRoot transactionsRoot receiptsRoot logsBloom difficulty number gasLimit gasUsed timestamp extraData mixHash nonce baseFeePerGas withdrawalsRoot blobGasUsed excessBlobGas parentBeaconBlockRoot requestsHash'.split(' ');
const numeric=new Set('difficulty number gasLimit gasUsed timestamp baseFeePerGas blobGasUsed excessBlobGas'.split(' '));
const pick=(v,keys)=>Object.fromEntries(keys.map(k=>[k,v[k]]));
function headerHash(h){
 return hex(hash(rlp(headerFields.map(k=>numeric.has(k)?quantity(h[k]):raw(h[k])))));
}
function compact(key,leaf){
 return unhex(((leaf?2:0)+(key.length%2)).toString(16)+(key.length%2?'':'0')+key);
}
function encode(r){
 const t=quantity(r.type);ok(t.length<=1&&Number(r.type)<128);
 return cat(t,rlp([quantity(r.status),quantity(r.cumulativeGasUsed),raw(r.logsBloom,256),
 r.logs.map(l=>[raw(l.address,20),l.topics.map(s=>raw(s,32)),raw(l.data)])]));
}
const key=i=>hexOf(rlp(int(i)));
const node=x=>hex(hash(rlp(x)));
// Receipt leaves always include a 256-byte bloom, so every child is hash-referenced.
function tree(rows,d,index,path){
 const first=rows[0].k;
 if(rows.length===1)return node([compact(first.slice(d),true),encode(rows[0].r)]);
 let n=d;
 while(n<first.length&&rows.every(x=>x.k[n]===first[n]))n++;
 if(n>d){
  if(path)path.push(n-d);
  return node([compact(first.slice(d,n),false),raw(tree(rows,n,index,path))]);
 }
 const branches=Array(16).fill('0x');
 if(path)path.push(branches);
 for(let i=0;i<16;i++){
  const group=rows.filter(x=>parseInt(x.k[d],16)===i);
  if(group.length)branches[i]=tree(group,d+1,index,path&&group.some(x=>x.i===index)?path:null);
 }
 const root=node([...branches.map(s=>raw(s)),empty]);
 if(path)branches[parseInt(key(index)[d],16)]='0x';
 return root;
}
export function buildReceipt(header,receipts,id){
 const index=receipts.findIndex(r=>r.transactionHash===id);
 ok(index>=0&&header.transactions[index]===id,'Transaction absent from block');
 const path=[],r=receipts[index];
 const root=tree(receipts.map((r,i)=>{ok(Number(r.transactionIndex)===i);return {r,i,k:key(i)}}),0,index,path);
 ok(header.receiptsRoot===root,'Receipt tree mismatch');
 return {header:pick(header,headerFields),index,path,receipt:{...pick(r,['status','type','logsBloom','cumulativeGasUsed']),logs:r.logs.map(l=>pick(l,['address','topics','data']))}};
}
export function verifyEvent(root,from,block,{header:h,index,path,receipt:r}){
 ok(/^0x[0-9a-f]{64}$/.test(block)&&headerHash(h)===block,'Ethereum block header mismatch');
 ok(Number.isSafeInteger(index)&&index>=0&&index<1000000&&path.length<=12&&r.status==='0x1');
 const k=key(index);
 function walk(i,d){
  ok(d<=k.length);
  if(i===path.length)return node([compact(k.slice(d),true),encode(r)]);
  const step=path[i];
  if(Number.isInteger(step)){
   ok(step>0&&step+d<k.length);
   return node([compact(k.slice(d,d+step),false),raw(walk(i+1,d+step))]);
  }
  const j=parseInt(k[d],16);
  ok(Array.isArray(step)&&step.length===16&&step[j]==='0x');
  const b=step.map(s=>raw(s,s==='0x'?0:32));b[j]=raw(walk(i+1,d+1));return node([...b,empty]);
 }
 ok(h.receiptsRoot===walk(0,0),'Receipt inclusion failed');
 ok(/^0x[0-9a-fA-F]{40}$/.test(from)&&r.logs.filter(l=>l.address==='0x28bba23a66b23e41fde71476dd5c159883e95ddc'&&l.topics.length===2&&l.topics[0]==='0xd4cebf902bc5a93f89fc70c15dca1327ca93c452fecfcdf8756a39ffbb61c04e'&&l.topics[1]==='0x'+from.toLowerCase().slice(2).padStart(64,'0')&&l.data==='0x'+root).length===1,'Nice event mismatch');
 return Number(h.timestamp);
}
