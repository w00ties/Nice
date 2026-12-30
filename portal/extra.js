import {Principal} from '@icp-sdk/core/principal';
import {ed25519} from '@noble/curves/ed25519.js';
import {secp256k1 as secp} from '@noble/curves/secp256k1.js';
import {ripemd160} from '@noble/hashes/legacy.js';
import {bech32,unhex,bytes,text,sha256,cat,base58,base64,hexOf,requireOk as ok} from './codec.js';
export const LTC='litecoin:mainnet',DOGE='dogecoin:mainnet',ICP='icp:mainnet';
export const extra=n=>n===LTC||n===DOGE||n===ICP;
const double=b=>sha256(sha256(b));
export function btc(m,wallet,sig){
  const w=base64.decode(sig.slice(3)),n=w[1],pub=w.slice(-33);
  ok(sig.startsWith('smp')&&w.length===n+36&&w[0]===2&&w[n+1]===1&&w[n+2]===33&&[2,3].includes(pub[0]));
  const prog=ripemd160(sha256(pub));ok(wallet==='0014'+hexOf(prog));
  const z=new Uint8Array(4),z8=new Uint8Array(8),dbl=x=>sha256(sha256(x));
  const tag=sha256(text('BIP0322-signed-message')),msg=sha256(cat(tag,tag,text(m)));
  const spend=cat(z,bytes(1),new Uint8Array(32),unhex('ffffffff220020'),msg,z,bytes(1),z8,unhex('160014'),prog,z);
  const op=cat(dbl(spend),z);
  const hash=dbl(cat(z,dbl(op),dbl(z),op,unhex('1976a914'),prog,unhex('88ac'),z8,z,dbl(cat(z8,bytes(1,106))),z,bytes(1,0,0,0)));
  ok(secp.verify(w.slice(2,n+1),hash,pub,{prehash:false,format:'der',lowS:true}),'BIP-322 signature mismatch');
}
function ltcProgram(address){
 const {prefix,words}=bech32.decode(address);
 ok(prefix==='ltc'&&words[0]===0&&words.length===33,'Expected Litecoin native P2WPKH');
 return '0014'+hexOf(bech32.fromWords(words.slice(1)));
}
export const dogeAddress=pub=>legacyAddress(pub,30);
export const ltcAddress=pub=>legacyAddress(pub,48);
function legacyAddress(pub,version){
 const b=cat(bytes(version),ripemd160(sha256(pub)));
 return base58.encode(cat(b,double(b).slice(0,4)));
}
export function extraWallet(network,wallet){
 ok(typeof wallet==='string'&&wallet.length<=90);
 if(network===LTC&&/^ltc1/i.test(wallet)){
  ltcProgram(wallet);wallet=wallet.toLowerCase();
 }else if(network===DOGE||network===LTC){
  const v=base58.decode(wallet);
  ok(v.length===25&&v[0]===(network===LTC?48:30)&&hexOf(v.slice(21))===hexOf(double(v.slice(0,21)).slice(0,4)),network===LTC?'Expected an L or ltc1q address.':'Expected a mainnet Dogecoin D address.');
 }else{
  ok(network===ICP);
  const p=Principal.fromText(wallet),raw=p.toUint8Array();
  ok(p.toText()===wallet&&raw.length===29&&raw[28]===2,'Use a self-authenticating ICP principal.');
 }
 return {network,wallet};
}
export const dogeHash=m=>signedHash('Dogecoin',m);
export const ltcHash=m=>signedHash('Litecoin',m);
function signedHash(name,message){
 const b=text(message),prefix=text(name+' Signed Message:\n');
 ok(b.length<65536);
 return double(cat(bytes(prefix.length),prefix,b.length<253?bytes(b.length):bytes(253,b.length&255,b.length>>8),b));
}
const ed='302a300506032b6570032100',ec='3056301006072a8648ce3d020106052b8104000a034200';
export function extraSignature(network,wallet,m,s){
 extraWallet(network,wallet);ok(typeof s==='string'&&s.length<=512);
 if(network===LTC&&wallet.startsWith('ltc1')){
  if(!s.startsWith('smp'))s='smp'+s;
  btc(m,ltcProgram(wallet),s);return s;
 }
 if(network===DOGE||network===LTC){
  const ltc=network===LTC;
  const a=base64.decode(s),flag=a[0]-27;
  ok(a.length===65&&flag>=0&&flag<8&&base64.encode(a)===s,'Expected a compact Core signmessage signature.');
  const sig=secp.Signature.fromBytes(a.slice(1),'compact');
  const key=sig.addRecoveryBit(flag&3).recoverPublicKey(ltc?ltcHash(m):dogeHash(m)).toBytes(flag>=4);
  ok((ltc?ltcAddress(key):dogeAddress(key))===wallet,'Signed declaration or address mismatch.');
 }else{
  const parts=s.split('.');
  ok(parts.length===2,'Expected public DER and signature separated by a dot.');
  const [der,sig]=parts.map(x=>base64.decode(x)),h=hexOf(der);
  ok(sig.length===64&&Principal.selfAuthenticating(der).toText()===wallet,'Key does not match the ICP principal.');
  const valid=h.startsWith(ed)&&der.length===44
   ?ed25519.verify(sig,text(m),der.slice(-32),{zip215:false})
   :h.startsWith(ec+'04')&&der.length===88&&secp.verify(sig,sha256(text(m)),der.slice(-65),{prehash:false,lowS:false});
  ok(valid,'Invalid direct ICP signature. Delegated identities are unsupported.');
 }
 return s;
}
