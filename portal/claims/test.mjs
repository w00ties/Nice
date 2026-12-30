import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {IDL} from '@icp-sdk/core/candid';
import {ed25519} from '@noble/curves/ed25519.js';
import {text,hexOf,unhex,base64,base58,bech32,sha256} from '../codec.js';
import {statement,work,publicClaim,verifyPublic,net} from '../app/core.js';
import {psbt} from '../app/bitcoin.js';
import {board,digest,historyCheck} from './client.js';
const blob=IDL.Vec(IDL.Nat8);
let input,output,error,controller=false,stable=new Uint8Array(),instance;
const mem=()=>new Uint8Array(instance.exports.memory.buffer);
const wasm=readFileSync(new URL('board.wasm',import.meta.url));
async function boot(){
 ({instance}=await WebAssembly.instantiate(wasm,{ic0:{
  msg_caller_size:()=>1,msg_caller_copy:p=>mem()[p]=4,is_controller:()=>+controller,
  time:()=>1700000000000000000n,canister_cycle_balance128:p=>new DataView(mem().buffer).setBigUint64(p,1500000000000n,true),
  msg_arg_data_size:()=>input.length,msg_arg_data_copy:(p,o,n)=>mem().set(input.slice(o,o+n),p),
  msg_reply_data_append:(p,n)=>output.push(mem().slice(p,p+n)),msg_reply:()=>{},
  msg_reject:(p,n)=>error=new TextDecoder().decode(mem().slice(p,p+n)),
  stable_size:()=>stable.length/65536,stable_grow:n=>{const old=stable;stable=new Uint8Array(old.length+65536*n);stable.set(old);return old.length/65536},
  stable_read:(p,o,n)=>mem().set(stable.slice(o,o+n),p),stable_write:(o,p,n)=>stable.set(mem().slice(p,p+n),o)
 }}));
}
await boot();instance.exports.canister_init();
function call(m,b){
 input=IDL.encode([blob],[b]);output=[];error='';
 instance.exports['canister_update '+m]();
 if(error)throw Error(error);
 return IDL.decode([blob],Uint8Array.from(Buffer.concat(output)))[0];
}
const transport=Object.fromEntries(['fetch','status','search','publish'].map(m=>[m,b=>call(m,b)]));
const api=board('mock',transport);
assert.equal(await api.status(),0);
assert.throws(()=>call('publish',[]),/closed/);
const set=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);call('configure',b)};
const cutoff=1650000000;
assert.throws(()=>set(cutoff),/Controller/);
controller=true;
assert.throws(()=>set(1800000000),/cutoff/);
set(cutoff);assert.throws(()=>set(cutoff-1),/cutoff/);
assert.equal(await api.status(),cutoff);
const key=ed25519.keygen(),wallet=base58.encode(key.publicKey),network=net.SOL;
const [m]=await work({op:'prepare',wallets:[{wallet,network}]});
const password='TEST ONLY · password';
const file=await work({op:'seal',password,signatures:[base64.encode(ed25519.sign(text(m),key.secretKey))]});
const root=file.pin.root;
const addr=bech32.encode('bc',[0,...bech32.toWords(unhex('ab'.repeat(20)))]);
const p=psbt(root,addr,'af'.repeat(32),0,10000,500);
const raw=p.hex.slice(16,16+2*parseInt(p.hex.slice(14,16),16));
const d=x=>sha256(sha256(unhex(x)));
const header='00'.repeat(36)+hexOf(d(raw))+'00105e5f'+'00'.repeat(8);
const block=hexOf(d(header).reverse());
const receipt={root,observation:{asset:'BTC',id:hexOf(d(raw).reverse()),block},bitcoinProof:{stripped:raw,header,branch:[],index:0},box:file.box};
const s=statement(network,wallet,base58.encode(ed25519.keygen().publicKey),cutoff);
const b=await publicClaim(file,password,s,receipt);
assert(!/"(box|password|seed|data)"/.test(JSON.stringify(b)));
await verifyPublic(b);
assert.match(await historyCheck({},b,root,cutoff,block),/^2020/);
await assert.rejects(historyCheck({},b,root,cutoff,'wrong'));
await assert.rejects(historyCheck({},b,'wrong',cutoff,block));
await assert.rejects(historyCheck({},b,root,cutoff+1,block));
for(const patch of [{replacement:''},{cutoff:cutoff-1},{box:file.box},{proof:{...b.proof,signature:'AA=='}}])await assert.rejects(verifyPublic({...b,...patch}));
assert.equal(await api.publish(b),0);
const other=await publicClaim(file,password,statement(network,wallet,'',cutoff),receipt);
assert.equal(await api.publish(other),1);
await boot();
assert.deepEqual((await api.search(network,wallet)).map(r=>r.id),[1,0]);
assert.deepEqual(await api.get(0,digest(b)),b);
await assert.rejects(api.get(1,digest(b)));
await verifyPublic(await api.get(1,digest(other)));
set(0);await assert.rejects(api.publish(b),/closed/);
assert.equal((await api.search(network,wallet)).length,2);
console.log('PASS: closed launch, cutoff, real SLH proofs, competing records, restart, links, trusted Bitcoin inclusion and tampering');

const {pack,check}=await import('../vault/format.js');
const bundle=pack(file,receipt);
assert(!JSON.stringify(bundle).includes(file.box.data));
await check(bundle,block,cutoff,b);
await assert.rejects(check(bundle,'wrong',cutoff));
await assert.rejects(check(bundle,block,1));
await assert.rejects(check({...bundle,checksum:'bad'}));
const {spec,memoTx}=await import('../app/network.js');
const {fromParsed}=await import('../vault/solana.js');
const recent=base58.encode(new Uint8Array(32).fill(7));
const request=spec('SOL',root,wallet);
const wire=memoTx(request,recent);
const sig=ed25519.sign(wire.slice(65),key.secretKey);
const sol={root,spec:request,observation:{asset:'SOL',height:1,block:recent,id:base58.encode(sig)}};
const proof=fromParsed(sol,{slot:1,meta:{err:null},transaction:{message:{accountKeys:[{pubkey:wallet,signer:true,writable:true},{pubkey:request.programId,signer:false,writable:false}],instructions:[{programId:request.programId,parsed:request.memo}],recentBlockhash:recent}}});
const sb=pack(file,sol,proof);
await check(sb);
await assert.rejects(check(pack(file,sol,{transaction:proof.transaction.slice(0,-4)})));
console.log('Vault verified Bitcoin, recovery claim and signed Solana memo');

const {merkle}=await import('../native/protocol.mjs');
const tree=merkle(['aa'.repeat(64),root,'ba'.repeat(64)]);
const record={root:tree.root,path:tree.paths[1]};
const batched=psbt(tree.root,addr,'bb'.repeat(32),0,10000,500);
const stripped=batched.hex.slice(16,16+2*parseInt(batched.hex.slice(14,16),16));
const bh='00'.repeat(36)+hexOf(d(stripped))+'00105e5f'+'00'.repeat(8);
const trusted=hexOf(d(bh).reverse());
const mirrored={record,evidence:{root:tree.root,observation:{asset:'BTC',id:hexOf(d(stripped).reverse()),block:trusted},bitcoinProof:{stripped,header:bh,branch:[],index:0}}};
const sponsored=await publicClaim(file,password,s,mirrored);
await check(pack(file,mirrored),trusted,cutoff,sponsored);
await historyCheck({},sponsored,root,cutoff,trusted);
sponsored.evidence.record.path.index=0;
await assert.rejects(verifyPublic(sponsored));
console.log('Sponsored proof passed private archive, claim and history checks. Substituted path rejected.');
