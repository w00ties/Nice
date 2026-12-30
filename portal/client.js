import {isReceipt,requireAuthorization} from './app/delegated.js';
import {btc,extra,extraWallet,extraSignature} from './extra.js';
import {slh_dsa_shake_256s as slh} from '@noble/post-quantum/slh-dsa.js';
import {secp256k1 as secp} from '@noble/curves/secp256k1.js';
import {ed25519} from '@noble/curves/ed25519.js';

import {sha512} from '@noble/hashes/sha2.js';
import {hkdf} from '@noble/hashes/hkdf.js';
import {scryptAsync} from '@noble/hashes/scrypt.js';
import {cat,text,bytes,unhex,hexOf,keccak_256,sha256,bech32,base58,base64,requireOk as ok,H,j} from './codec.js';
import {ethAddress} from './chains.js';
const rng=n=>crypto.getRandomValues(new Uint8Array(n));
const pk=b=>base64.encode(cat(unhex('3050300b060960864801650304031e034100'),b));
export function canonical(network,wallet,live=false){
  if(live&&extra(network))return extraWallet(network,wallet);
  if(live)ok(['bitcoin:mainnet','eip155:1','solana:mainnet-beta'].includes(network),'Expected a supported mainnet address');
  if(network===(live?'solana:mainnet-beta':'solana:devnet')){
    if(!/^[a-f0-9]{64}$/.test(wallet))wallet=hexOf(base58.decode(wallet));
    ok(wallet.length===64&&ed25519.Point.fromHex(wallet).isTorsionFree()&&!ed25519.Point.fromHex(wallet).isSmallOrder(),'Select an Ed25519 signer');
  }else if(network===(live?'eip155:1':'eip155:11155111')){
    ok(/^0x[a-fA-F0-9]{40}$/.test(wallet)&&!/^0x0+$/.test(wallet));wallet=wallet.toLowerCase();
  }else{
    ok(live?network==='bitcoin:mainnet':['bitcoin:regtest','bitcoin:testnet4'].includes(network));
    if(!/^0014[a-f0-9]{40}$/.test(wallet)){
      const {prefix,words}=bech32.decode(wallet);
      ok(prefix===(live?'bc':network==='bitcoin:regtest'?'bcrt':'tb')&&words[0]===0&&words.length===33,'Expected native SegWit v0');
      wallet='0014'+hexOf(bech32.fromWords(words.slice(1)));
    }
  }
  return {network,wallet};
}
export function prepare(wallets,live=false){
  ok(wallets.length>0&&wallets.length<=8);
  const seed=rng(64),rows=[],keys=[],used=new Set();
  for(const [index,w] of wallets.entries()){
    const {network,wallet}=canonical(w.network,w.wallet,live);
    const label=JSON.stringify([network,wallet]);
    ok(!used.has(label),'Duplicate address');used.add(label);
    const buf=hkdf(sha512,seed,text('QRecovery/v3/child'),cat(bytes(0,0,0,index),text(label)),160);
    const active=slh.keygen(buf.slice(0,96)),em=slh.keygen(rng(96));
    const pub=pk(active.publicKey),stop=pk(em.publicKey),id=H('id',pub,stop);
    const key=base64.encode(cat(unhex('308193020100300b060960864801650304031e048180'),em.secretKey));
    rows.push({network,wallet,index,id,pk:pub,stop,seed:hexOf(seed),salt:hexOf(buf.slice(96)),prior:'',openings:[]});
    keys.push({network,wallet,id,stop,key});
    buf.fill(0);active.secretKey.fill(0);em.secretKey.fill(0);
  }
  seed.fill(0);return {rows,emergency:{type:'emergency',keys}};
}
export function message(r){
  const nice=extra(r.network)||['bitcoin:mainnet','eip155:1','solana:mainnet-beta'].includes(r.network);
  return [(nice?'Nice':'QRecovery')+' v4 | Historical control only. No permission to spend.',
    'Register this recovery key for my address.','Sign only if you created and control this recovery key.',
    'Network: '+r.network,'Wallet: '+r.wallet,'Registration: '+r.id,'Previous: none','Recovery key: '+r.pk].join('\n');
}
export function verifyRow(r,signature){
  const m=message(r),w=r.wallet;
  let sig=signature.trim();
  if(r.network==='icp:mainnet'&&isReceipt(sig))return requireAuthorization(w,m,sig);
  ok(sig.length<=512);
  if(extra(r.network))return extraSignature(r.network,w,m,sig);
  if(r.network.startsWith('bitcoin')){
    if(sig.startsWith('Ak'))sig='smp'+sig;btc(m,w,sig);
  }else if(r.network.startsWith('solana')){
    ok(ed25519.verify(base64.decode(sig),text(m),unhex(w),{zip215:false}),'Solana signature mismatch');
  }else{
    sig=sig.toLowerCase();ok(/^0x[0-9a-f]{128}1[bc]$/.test(sig),'Expected 65-byte personal signature');
    const raw=unhex(sig.slice(2)),s=secp.Signature.fromBytes(raw.slice(0,64),'compact');
    const digest=keccak_256(text('\x19Ethereum Signed Message:\n'+text(m).length+m));
    ok(!s.hasHighS()&&ethAddress(s.addRecoveryBit(raw[64]-27).recoverPublicKey(digest).toBytes())===w,'Ethereum signature mismatch');
  }
  return sig;
}
export function finish(rows,signatures){
  const events=[],saved=rows.map((r,i)=>{
    const sig=verifyRow(r,signatures[i]);
    const {id,pk,stop,salt}=r,seal=H('hidden',salt,message(r),sig);
    events.push({op:'register',id,pk,stop,seal});
    return {...r,head:H('event',H('register',id,pk,stop,seal),''),openings:[{sig,salt}]};
  });
  j.order(events);
  return {events,backup:{type:'backup',rows:saved}};
}
export async function encrypt(value,password){
  ok(password.length>=16&&password.length<=512,'Use 16 to 512 characters');
  const format='QR4-box',type=value.type,salt=rng(32),iv=rng(12);
  const key=await scryptAsync(text(password),salt,{N:131072,r:8,p:1,dkLen:32,maxmem:192*1024*1024});
  try{
    const k=await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt']);
    const out=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:text(JSON.stringify([format,type]))},k,text(JSON.stringify(value))));
    return {format,type,salt:hexOf(salt),iv:hexOf(iv),tag:hexOf(out.slice(-16)),data:base64.encode(out.slice(0,-16))};
  }finally{key.fill(0)}
}
