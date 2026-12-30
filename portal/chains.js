import {secp256k1} from '@noble/curves/secp256k1.js';
import {cat,bytes,text,sha256,keccak_256,base58,bech32m,hexOf,unhex,requireOk} from './codec.js';
const little=(n,size)=>{requireOk(Number.isSafeInteger(n)&&n>=0);const b=new Uint8Array(size);for(let i=0;i<size;i++){b[i]=n%256;n=Math.floor(n/256)}requireOk(!n);return b};
const u32=x=>little(x,4),u64=x=>little(x,8);
const short=b=>{requireOk(b.length<253);return cat(bytes(b.length),b)};
const length=n=>n<128?bytes(n):bytes(128|(n&127),n>>7);
export function btcAddress(key){
  requireOk(key.length===33&&[2,3].includes(key[0]));
  return bech32m.encode('bcrt',[1,...bech32m.toWords(key.slice(1))]);
}
export function bitcoinPlan(inputs,root,treasury){
  requireOk(/^[a-f0-9]{128}$/.test(root)&&/^0014[a-f0-9]{40}$/.test(treasury));
  requireOk(inputs.length>=1&&inputs.length<=8);
  const fee=3*(130+58*inputs.length);
  const value=inputs.reduce((t,x)=>t+x.value,0)-fee;
  requireOk(value>=546);
  const arg=cat(text('QR02'),unhex(root));
  const out=cat(u64(0),short(cat(bytes(106),short(arg))),u64(value),short(unhex(treasury)));
  const version=u32(2),lock=u32(0),seq=u32(4294967295);
  const prev=inputs.map(i=>{requireOk(/^[a-f0-9]{64}$/.test(i.txid));return cat(unhex(i.txid),u32(i.vout))});
  const descriptors=inputs.map(i=>{const k=unhex(i.key);requireOk(btcAddress(k)===i.address);return short(cat(bytes(81,32),k.slice(1)))});
  const body=cat(bytes(inputs.length),...prev.map(p=>cat(p,bytes(0),seq)),bytes(2),out);
  const tag=sha256(text('TapSighash'));
  const common=cat(tag,tag,bytes(0,0),version,lock,sha256(cat(...prev)),sha256(cat(...inputs.map(i=>u64(i.value)))),
    sha256(cat(...descriptors)),sha256(cat(...inputs.map(()=>seq))),sha256(out),bytes(0));
  const stripped=cat(version,body,lock);
  return {txid:hexOf(sha256(sha256(stripped)).reverse()),stripped:hexOf(stripped),fee,
    digests:inputs.map((_,i)=>sha256(cat(common,u32(i)))),
    finish(signatures){
      requireOk(signatures.length===inputs.length&&signatures.every(s=>s.length===64));
      return cat(version,bytes(0,1),body,...signatures.map(s=>cat(bytes(1,64),s)),lock)
    }};
}
const integer=n=>{requireOk(Number.isSafeInteger(n)&&n>=0);return n?unhex(n.toString(16).padStart(Math.ceil(n.toString(16).length/2)*2,'0')):bytes()};
function rlp(x){
  const list=Array.isArray(x),b=list?cat(...x.map(rlp)):typeof x==='number'?integer(x):x;
  if(!list&&b.length===1&&b[0]<128)return b;
  const offset=list?192:128;
  return b.length<56?cat(bytes(offset+b.length),b):cat(bytes(offset+55+integer(b.length).length),integer(b.length),b);
}
export const ethAddress=key=>'0x'+hexOf(keccak_256(secp256k1.Point.fromBytes(key).toBytes(false).slice(1)).slice(-20));
export function ethereumPlan(root,key,nonce,gasPrice){
  requireOk(/^[a-f0-9]{128}$/.test(root)&&gasPrice>0&&gasPrice<=50000000000);
  const chain=11155111;
  const fields=[nonce,gasPrice,26000,unhex(ethAddress(key).slice(2)),0,cat(text('QR05'),unhex(root))];
  const digest=keccak_256(rlp([...fields,chain,0,0]));
  return {digest,finish(raw){
    let s=secp256k1.Signature.fromBytes(raw,'compact');
    if(s.hasHighS())s=new secp256k1.Signature(s.r,secp256k1.Point.Fn.ORDER-s.s);
    const v=[0,1].find(i=>{try{return hexOf(s.addRecoveryBit(i).recoverPublicKey(digest).toBytes())===hexOf(key)}catch{return false}});
    requireOk(v!==undefined,'Signer mismatch');
    const minimal=x=>{const h=x.toString(16);return unhex(h.length%2?'0'+h:h)};
    return rlp([...fields,chain*2+35+v,minimal(s.r),minimal(s.s)]);
  }};
}
export function solanaPlan(root,key,recent){
  requireOk(/^[a-f0-9]{128}$/.test(root)&&key.length===32&&base58.decode(recent).length===32);
  const program=base58.decode('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
  const memo=text('QR05:'+root);
  const message=cat(bytes(1,0,1,2),key,program,base58.decode(recent),bytes(1,1,0),length(memo.length),memo);
  return {message,finish(sig){requireOk(sig.length===64);return cat(bytes(1),sig,message)}};
}
