import {bech32} from '../codec.js';
import {ripemd160} from '@noble/hashes/legacy.js';
import {bip322First} from '../../v2/bitcoin.mjs';
import {LTC,ltcHash,ltcAddress,extraWallet} from '../extra.js';
import {verifyLTC} from './bitcoin.js';
import {authorization,parseReceipt,command,validateAuthorization} from './delegated.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {secp256k1 as secp} from '@noble/curves/secp256k1.js';
import {Principal} from '@icp-sdk/core/principal';
import {cat,bytes,hexOf,sha256,unhex,base64,text} from '../codec.js';
import {ICP,DOGE,dogeHash,dogeAddress,extraSignature} from '../extra.js';
import {work,makeChallenge,verify} from './core.js';
import {suite} from '../native/protocol.mjs';
import {proof} from '../native/doge.mjs';
import {verifyDoge,verifyBTC} from './bitcoin.js';
import {readFileSync} from 'node:fs';
import {fold,verifyICP} from './ic.js';
import {IDL} from '@icp-sdk/core/candid';
test('mixed declarations, local backup, recovery and native verification',async()=>{
 const secret=secp.utils.randomSecretKey();
 const doge={network:DOGE,wallet:dogeAddress(secp.getPublicKey(secret))};
 const keys=[generateKeyPairSync('ed25519'),generateKeyPairSync('ec',{namedCurve:'secp256k1'})];
 const ders=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}));
 const wallets=[doge,...ders.map(d=>({network:ICP,wallet:Principal.selfAuthenticating(d).toText()}))];
 const pub=secp.getPublicKey(secret),program=ripemd160(sha256(pub));
 wallets.push({network:LTC,wallet:ltcAddress(pub)},{network:LTC,wallet:bech32.encode('ltc',[0,...bech32.toWords(program)])});
 assert.throws(()=>extraWallet(LTC,doge.wallet));
 assert.throws(()=>extraWallet(LTC,bech32.encode('bc',[0,...bech32.toWords(program)])));
 const messages=await work({op:'prepare',wallets});
 const signed=secp.sign(dogeHash(messages[0]),secret,{prehash:false,format:'recovered'});
 const signatures=[base64.encode(cat(bytes(31+signed[0]),signed.slice(1))),...keys.map((k,i)=>ders[i].toString('base64')+'.'+sign(i?'sha256':null,text(messages[i+1]),{key:k.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64'))];
 const compact=secp.sign(ltcHash(messages[3]),secret,{prehash:false,format:'recovered'});
 const der=secp.sign(sha256(bip322First(messages[4],Buffer.from(program))),secret,{prehash:false,format:'der'});
 signatures.push(base64.encode(cat(bytes(31+compact[0]),compact.slice(1))),base64.encode(cat(bytes(2,der.length+1),der,bytes(1,33),pub)));
 assert.throws(()=>extraSignature(LTC,wallets[3].wallet,messages[0],signatures[0]));
 for(let i=0;i<wallets.length;i++)assert.throws(()=>extraSignature(wallets[i].network,wallets[i].wallet,messages[i]+'!',signatures[i]));
 const password='offline fixture test only',file=await work({op:'seal',signatures,password});
 for(const w of wallets){
  const c=makeChallenge(file.pin,w.network,w.wallet);
  const p=await work({op:'prove',challenge:c,file,password});
  assert(verify(file,c,p));assert.equal(suite.credentials.verifyClaims(file.archive,c,[p]).result,'verified');
 }
});
test('Dogecoin marker, transaction hash and trusted block bind the proof',()=>{
 const root='ab'.repeat(64),raw='0100000001'+'11'.repeat(36)+'00ffffffff01'+'00'.repeat(8)+'466a444e443031'+root+'00000000';
 const double=b=>sha256(sha256(b));
 const digest=double(unhex(raw)),id=hexOf(digest.slice().reverse());
 const header='00'.repeat(36)+hexOf(digest)+'00'.repeat(12),block=hexOf(double(unhex(header)).reverse());
 const e=proof(root,id,block,header,[id],raw);
 assert(verifyDoge(root,e,block));assert.throws(()=>verifyBTC(root,e,block));assert.throws(()=>verifyDoge(root,e,id));
 assert.throws(()=>proof(root,id,block,header,[id],raw.replace('4e443031','51523036')));
});
test('ICP compiled module appends, certifies, persists and rejects invalid certificates',async()=>{
 let mem,stable,arg,reply,cert,err,now=1000000000n;
 let caller=bytes(4);
 const ic0={msg_caller_size:()=>caller.length,msg_caller_copy:p=>mem().set(caller,p),stable_grow:n=>{stable=new Uint8Array(n*65536);return 0},
 stable_write:(o,p,n)=>stable.set(mem().slice(p,p+n),o),stable_read:(p,o,n)=>mem().set(stable.slice(o,o+n),p),
 msg_arg_data_size:()=>arg.length,msg_arg_data_copy:p=>mem().set(arg,p),time:()=>now,
 msg_reply_data_append:(p,n)=>reply=cat(reply,mem().slice(p,p+n)),msg_reply:()=>{},msg_reject:()=>err=true,
 certified_data_set:(p,n)=>cert=hexOf(mem().slice(p,p+n)),data_certificate_size:()=>1,data_certificate_copy:p=>mem()[p]=1};
 const {instance:{exports:x}}=await WebAssembly.instantiate(readFileSync(new URL('../ic-anchor/anchor.wasm',import.meta.url)),{ic0});
 mem=()=>new Uint8Array(x.memory.buffer);
 const blob=IDL.Vec(IDL.Nat8);
 function run(name,p){
  const type=name==='canister_update authorize'?IDL.Text:blob;
  err=false;arg=IDL.encode([type],[p]);reply=bytes();x[name]();if(err)return null;
  return IDL.decode([type],reply)[0];
 }
 x.canister_init();const root='cd'.repeat(64);
 assert.equal(run('canister_update publish',bytes(1)),null);
 const id=run('canister_update publish',unhex(root));assert.equal(id.length,12);
 assert.equal(run('canister_update publish',unhex(root)),null);
 now*=2n;run('canister_update publish',unhex('ab'.repeat(64)));
 x.canister_post_upgrade();
 const path=run('canister_query witness',id.slice(0,4)).slice(0,576);
 assert.equal(fold(root,hexOf(id),path),cert);
 assert.notEqual(fold('ab'.repeat(64),hexOf(id),path),cert);
 const principal=Principal.selfAuthenticating(text('session fixture'));
 const wallet=principal.toText(),method='canister_update authorize',payload=authorization(wallet,'fixture');
 assert.equal(run(method,payload),null);
 caller=Principal.selfAuthenticating(text('other principal')).toUint8Array();
 now*=2n;
 assert.equal(run(method,payload),null);
 caller=principal.toUint8Array();
 assert.equal(run(method,payload.slice(1)),null);
 const receipt=run(method,payload);
 assert.match(receipt,/^[a-f0-9]{24}$/);
 assert.equal(parseReceipt('("'+receipt+'",)'),receipt);
 assert.throws(()=>parseReceipt('no '+receipt));
 const authPath=run('canister_query witness',unhex(receipt.slice(0,8))).slice(0,576);
 assert.equal(fold(payload,receipt,authPath,true),cert);
 assert.notEqual(fold(authorization(wallet,'other'),receipt,authPath,true),cert);
 assert.throws(()=>fold(payload,receipt,authPath));
 const canisterId='aaaaa-aa';
 for(const who of ['nice-oisy','nice-nns'])assert(command(canisterId,who,wallet,'fixture').endsWith('--identity '+who));
 assert.throws(()=>command(canisterId,'x;ls',wallet,'fixture'));
 const bad='ic1.'+base64.encode(text(JSON.stringify({format:'Nice-ICP-Auth-1',root:payload,id:receipt,path:hexOf(authPath),canisterId,certificate:'AA=='})));
 await assert.rejects(validateAuthorization(canisterId,wallet,'fixture',bad));
 await assert.rejects(verifyICP(canisterId,root,{format:'Nice-ICP-1',canisterId,root,id:hexOf(id),path:hexOf(path),certificate:'AA=='}));
});

test('Litecoin separates native anchors and reconstructs witness transaction IDs',()=>{
 const root='ef'.repeat(64),body='01'+'11'.repeat(36)+'00ffffffff01'+'00'.repeat(8)+'466a444e4c3031'+root;
 const raw='02000000'+body+'00000000',wit='020000000001'+body+'0101aa00000000';
 const double=b=>sha256(sha256(b)),digest=double(unhex(raw)),id=hexOf(digest.slice().reverse());
 const header='00'.repeat(36)+hexOf(digest)+'00'.repeat(12),block=hexOf(double(unhex(header)).reverse());
 const e=proof(root,id,block,header,[id],wit,'LTC');
 assert.equal(e.bitcoinProof.stripped,raw);assert(verifyLTC(root,e,block));
 assert.throws(()=>verifyBTC(root,e,block));assert.throws(()=>verifyDoge(root,e,block));
 assert.throws(()=>verifyLTC(root,e,id));
 assert.throws(()=>proof(root,id,block,header,[id],raw.replace('4e4c3031','4e443031'),'LTC'));
});
