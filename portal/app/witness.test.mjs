import assert from 'node:assert/strict';
import {ed25519} from '@noble/curves/ed25519.js';
import {text,base58,base64} from '../codec.js';
import {work,publicClaim,verifyPublic} from './core.js';
import {splitWitness,verifyICP} from './ic.js';
const k=ed25519.keygen(),w={network:'solana:mainnet-beta',wallet:base58.encode(k.publicKey)};
const [msg]=await work({op:'prepare',wallets:[w]});
const password='synthetic witness test';
const file=await work({op:'seal',signatures:[base64.encode(ed25519.sign(text(msg),k.secretKey))],password});
const statement={...w,replacement:'',cutoff:1700000000};
const evidence={format:'Nice-ICP-1',canisterId:'grtpc-iyaaa-aaaaa-qh5aq-cai',id:'0'.repeat(24),root:file.pin.root};
for(const size of [576,1024]){
 const raw=Buffer.concat([Buffer.alloc(576,1),size===1024?Buffer.concat([Buffer.from('NICE32'),Buffer.alloc(448,2)]):Buffer.alloc(0),Buffer.of(1)]);
 const e={...evidence,...splitWitness(raw)};
 assert.equal(e.path.length,size*2);
 for(const path of [e.path.slice(1),e.path+'0','z'+e.path.slice(1),[e.path],null]){
  await assert.rejects(publicClaim(file,password,statement,{...e,path}),/Invalid ICP evidence/);
 }
 const bundle=await publicClaim(file,password,statement,e);
 assert(await verifyPublic(bundle));
 await assert.rejects(verifyPublic({...bundle,evidence:{...e,path:'f'+e.path.slice(1)}}));
 // Synthetic certificate must still fail the separate chain verification.
 await assert.rejects(verifyICP(e.canisterId,e.root,e));
 console.log('PASS',size,'bytes: claim, malformed paths, tampering and fake certificate rejection');
}
