import { createPublicKey,createPrivateKey,hkdfSync,randomBytes,scryptSync,
  createCipheriv,createDecipheriv } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { check,bytes,u32 } from '../v2/batch.mjs';
import { base64 } from '../v2/bitcoin.mjs';

// The Wasm module is loaded only on enrollment or recovery, never by a verifier.
let mod;
export function topRoot(secretSeed,publicSeed){
  check(secretSeed.length===32 && publicSeed.length===32);
  mod??=new WebAssembly.Module(readFileSync(new URL('../keys/root.wasm',import.meta.url)));
  const w=new WebAssembly.Instance(mod,{}).exports;
  const ram=Buffer.from(w.memory.buffer),io=ram.subarray(w.buffer(),w.buffer()+64);
  try{
    io.set(secretSeed); io.set(publicSeed,32); w.derive();
    return Buffer.from(io.subarray(0,32));
  } finally {ram.fill(0);}
}

const privPrefix=Buffer.from('308193020100300b060960864801650304031e048180','hex');
const pubPrefix=Buffer.from('3050300b060960864801650304031e034100','hex');
export function decodePublic(pk){
  const der=base64(pk,128);
  check(der.length===pubPrefix.length+64 && der.subarray(0,pubPrefix.length).equals(pubPrefix),'Bad recovery key');
  const key=createPublicKey({key:der,type:'spki',format:'der'});
  check(key.asymmetricKeyType==='slh-dsa-shake-256s');
  return key;
}
export function derive(seed,index,{network,wallet}){
  const master=bytes(seed,64);
  const info=Buffer.concat([u32(index),Buffer.from(JSON.stringify([network,wallet]))]);
  const expanded=Buffer.from(hkdfSync('sha512',master,'QRecovery/v3/child',info,160));
  master.fill(0);
  let der;
  try{
    const root=topRoot(expanded.subarray(0,32),expanded.subarray(64,96));
    der=Buffer.concat([privPrefix,expanded.subarray(0,96),root]);
    const key=createPrivateKey({key:der,format:'der',type:'pkcs8'});
    const pk=createPublicKey(key).export({format:'der',type:'spki'}).toString('base64');
    return {key,pk,salt:expanded.subarray(96).toString('hex')};
  }finally{expanded.fill(0);der?.fill(0);}
}
const format='QR3-scrypt17-aes256gcm';
function kdf(pw,salt){
  check(Buffer.isBuffer(pw) && pw.length>=16 && pw.length<=1024,'Use a separate strong password file');
  return scryptSync(pw,salt,32,{N:131072,r:8,p:1,maxmem:192*1024*1024});
}
export function lock(bundle,pw){
  const salt=randomBytes(32),iv=randomBytes(12);
  const c=createCipheriv('aes-256-gcm',kdf(pw,salt),iv);
  c.setAAD(Buffer.from(format));
  const data=Buffer.concat([c.update(JSON.stringify(bundle)),c.final()]);
  check(data.length<=256*1024,'Backup too large');
  return {format,salt:salt.toString('hex'),iv:iv.toString('hex'),tag:c.getAuthTag().toString('hex'),data:data.toString('base64')};
}
export function restore(box,pw){
  check(box.format===format,'Wrong backup version');
  const d=createDecipheriv('aes-256-gcm',kdf(pw,bytes(box.salt,32)),bytes(box.iv,12));
  d.setAAD(Buffer.from(format));
  d.setAuthTag(bytes(box.tag,16));
  const clear=Buffer.concat([d.update(base64(box.data,256*1024)),d.final()]);
  try{return JSON.parse(clear);}finally{clear.fill(0);}
}
