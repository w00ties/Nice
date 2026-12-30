import { createHash,createPublicKey,verify } from 'node:crypto';
import { bytes,check,payload } from './batch.mjs';

const cat=Buffer.concat;
const hex=s=>Buffer.from(s,'hex');
const sha=b=>createHash('sha256').update(b).digest();
export const double=b=>sha(sha(b));
const zeros=Buffer.alloc(4);
export function keyHash(pub) {return createHash('ripemd160').update(sha(pub)).digest();}
export function base64(s,max) {
  check(typeof s==='string' && s.length>0 && s.length<=max*2);
  const buf=Buffer.from(s,'base64');
  check(buf.length<=max && buf.toString('base64')===s,'Invalid base64'); return buf;
}

// BIP322 simple native P2WPKH only. Return the BIP143 preimage after one SHA256.
// Node's ECDSA API performs the second SHA256.
export function bip322First(message,program) {
  const tag=sha('BIP0322-signed-message');
  const msg=sha(cat([tag,tag,Buffer.from(message)]));
  const spend=cat([zeros,Buffer.of(1),Buffer.alloc(32),hex('ffffffff220020'),msg,
    zeros,Buffer.of(1),Buffer.alloc(8),hex('160014'),program,zeros]);
  const outpoint=cat([double(spend),zeros]);
  return sha(cat([zeros,double(outpoint),double(zeros),outpoint,hex('1976a914'),program,
    hex('88ac'),Buffer.alloc(8),zeros,double(cat([Buffer.alloc(8),hex('016a')])),zeros,hex('01000000')]));
}
export function checkBitcoin(message,script,sig){
  const spk=bytes(script,22);
  check(spk[0]===0 && spk[1]===20 && typeof sig==='string' && sig.startsWith('smp'),'Expected BIP322 simple P2WPKH');
  const w=base64(sig.slice(3),109), n=w[1];
  check(w[0]===2 && w.length===n+36 && w[n+1]===1 && w[n+2]===33,'Expected SIGHASH_ALL');
  const pub=w.subarray(-33), program=keyHash(pub);
  check([2,3].includes(pub[0]) && program.equals(spk.subarray(2)),'Bitcoin key mismatch');
  const der=w.subarray(2,n+1), sOff=4+der[3];
  check(der[0]===48 && der[1]===der.length-2 && der[2]===2 && der[sOff]===2 &&
    der[sOff+1]>0 && sOff+2+der[sOff+1]===der.length,'Malformed DER');
  const s=BigInt('0x'+der.subarray(sOff+2).toString('hex'));
  check(s>0n && s<=0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n,'High S');
  const key=createPublicKey({format:'der',type:'spki',key:cat([hex('3036301006072a8648ce3d020106052b8104000a032200'),pub])});
  check(verify('sha256',bip322First(message,program),key,der),'Invalid Bitcoin signature');
}

// Parse a bounded Core raw transaction. Hash the non-witness serialization only.
// Require a real zero-value OP_RETURN output, not a substring in another field.
export function parseTx(raw,root,marker='QR02') {
  check(marker==='QR02'||marker==='QR06');
  check(typeof raw==='string' && raw.length<=40000);
  const b=bytes(raw,raw.length/2);
  let offset=0;
  function take(n){
    check(n>=0 && offset+n<=b.length,'Truncated tx');
    const x=b.subarray(offset,offset+n); offset+=n; return x;
  }
  function compact(){
    const v=take(1)[0];
    if(v<253)return v;
    check(v===253); const n=take(2).readUInt16LE(); check(n>=253); return n;
  }
  const version=take(4),wit=b[offset]===0;
  if(wit) check(take(2).equals(hex('0001')));
  const start=offset, inputs=compact(); check(inputs>=1 && inputs<=500);
  for(let i=0;i<inputs;i++){take(36);take(compact());take(4);}
  const outputs=compact(), script=cat([hex('6a44'),marker==='QR02'?payload(root):cat([Buffer.from(marker),bytes(root,64)])]);
  let hits=0;
  for(let i=0;i<outputs;i++){
    const amount=take(8).readBigUInt64LE();
    if(take(compact()).equals(script) && amount===0n)hits++;
  }
  check(hits===1,'Expected one exact Bitcoin anchor');
  const body=b.subarray(start,offset);
  if(wit) for(let i=0;i<inputs;i++){
    const count=compact();
    for(let j=0;j<count;j++)take(compact());
  }
  const stripped=cat([version,body,take(4)]);
  check(offset===b.length,'Trailing tx bytes');
  return {stripped:stripped.toString('hex'),hash:double(stripped)};
}
export function makeAnchor(root,raw,header,txids){
  const {stripped,hash}=parseTx(raw,root);
  let row=txids.map(x=>bytes(x,32).reverse());
  const index=row.findIndex(x=>x.equals(hash)); check(index>=0,'Transaction missing');
  const branch=[];
  let pos=index;
  while(row.length>1){
    branch.push((row[pos^1]??row[pos]).toString('hex'));
    const next=[];
    for(let i=0;i<row.length;i+=2)next.push(double(cat([row[i],row[i+1]??row[i]])));
    row=next; pos>>=1;
  }
  const proof={stripped,header,index,branch};
  verifyAnchor(root,proof,double(bytes(header,80)).reverse().toString('hex'));
  return proof;
}
export function verifyAnchor(root,a,trustedBlockHash,marker='QR02'){
  const header=bytes(a.header,80);
  check(double(header).reverse().equals(bytes(trustedBlockHash,32)),'Untrusted block');
  const {stripped,hash}=parseTx(a.stripped,root,marker);
  check(stripped===a.stripped && Array.isArray(a.branch) && a.branch.length<=24);
  let node=hash,pos=a.index;
  check(Number.isSafeInteger(pos) && pos>=0 && pos<2**a.branch.length);
  for(const item of a.branch){
    const peer=bytes(item,32);
    if(pos%2)check(!node.equals(peer),'Invalid duplicate');
    node=double(cat(pos%2?[peer,node]:[node,peer]));pos>>=1;
  }
  check(node.equals(header.subarray(36,68)),'Transaction proof mismatch');
  return Buffer.from(hash).reverse().toString('hex');
}
