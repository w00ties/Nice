import fs from 'node:fs';
import assert from 'node:assert/strict';
import {IDL as I} from '@icp-sdk/core/candid';
import {Principal} from '@icp-sdk/core/principal';
import {local} from '../sponsor/host.mjs';
import {keys,assembleTicket} from '../sponsor/transactions.mjs';
import {pubArgs,pubResult,signArgs,signResult} from '../deployer/interface.mjs';
import {ed25519} from '@noble/curves/ed25519.js';
import {secp256k1 as secp} from '@noble/curves/secp256k1.js';
import {base58,hexOf} from '../codec.js';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const decode=(types,data)=>I.decode(types,Uint8Array.from(data));
const blob=I.Vec(I.Nat8),str=I.Text,n64=I.Nat64,encode=(t,x)=>Buffer.from(I.encode([t],[x])),empty=Buffer.from(I.encode([],[]));
const sol={key_id:I.Record({name:I.Text,algorithm:I.Variant({ed25519:I.Null})}),derivation_path:I.Vec(blob)};
const sk={BTC:secp.keygen(),ETH:secp.keygen(),SOL:ed25519.keygen()};
while(base58.encode(sk.SOL.publicKey).length!==44)sk.SOL=ed25519.keygen();
let count=0;
const h=local((m,data)=>{
 const ed=m.includes('schnorr'),pub=m.endsWith('public_key');
 const [r]=decode([ed?I.Record({...sol,...pub?{canister_id:I.Opt(I.Principal)}:{message:blob}}):pub?pubArgs:signArgs],data);
 const k=sk[Buffer.from(r.derivation_path[0]).toString().split('/').at(-1)];
 if(pub)return encode(pubResult,{public_key:k.publicKey,chain_code:new Uint8Array(32)});
 count++;
 return encode(signResult,{signature:ed?ed25519.sign(r.message,k.secretKey):secp.sign(r.message_hash,k.secretKey,{prehash:false})});
});
const {ic}=h;
const who='02'.repeat(29),self=Buffer.from('00000000001234880101','hex');
const k=await keys(ic);
await ic.configure('enroll|'+who);
await ic.configure([who,hexOf(k.BTC.tag),hexOf(k.SOL.pk)].join('|'));
const leaf='ab'.repeat(64);await ic.join(leaf);await ic.configure('pause');
h.upgrade(fs.readFileSync('bridge.wasm'));
assert.equal(await ic.find(leaf),'1');
h.as('guest');await assert.rejects(ic.configure('handoff|'+self.toString('hex')));
h.as('admin');await assert.rejects(ic.configure('handoff|'+'00'.repeat(10)));
for(const op of ['handoff','activate'])await ic.configure(op+'|'+self.toString('hex'));
h.as('observer');await assert.rejects(ic.key('BTC'));
h.as(self);h.tick();const root=(await ic.batch('1')).split('|')[0];
console.log('Original sponsor to bridge upgrade preserved batch, pinned payer and change. Handoff and operator exclusion passed.');
// Test fixture substitutions in memory only. The deployable Wasm on disk is never changed.
const wasm=fs.readFileSync('worker.wasm');
for(const [a,b] of [['4f26be9cac7e9261f581890488cd2987a7a05b88',hexOf(k.BTC.tag)],['0x4F830A6BD663fC197aD94C329EA3C3a4D3AAE690',k.ETH.from],['HHacCBoibnSZ8wLBambFP1uvceSaF7YAM3cJEeSoiL2h',k.SOL.from]]){
 assert.equal(a.length,b.length);let at=wasm.indexOf(a);assert(at>=0,a);while(at>=0){wasm.write(b,at);at=wasm.indexOf(a,at+b.length)}
}
// Expose the callback table only inside this mock IC.
const uleb=n=>n<128?[n]:[(n&127)|128,...uleb(n>>7)];
let pos=8;
function take(){let x=0,s=0,b;do{b=wasm[pos++];x|=(b&127)<<s;s+=7}while(b>=128);return x}
let mod;
while(pos<wasm.length){
 const start=pos,kind=take(),len=take(),end=pos+len;
 if(kind===7){
  const n=take(),t=Buffer.from('callbacks');
  const body=Buffer.concat([Buffer.from(uleb(n+1)),wasm.subarray(pos,end),Buffer.from([t.length]),t,Buffer.from([1,0])]);
  mod=new WebAssembly.Module(Buffer.concat([wasm.subarray(0,start),Buffer.from([7,...uleb(body.length)]),body,wasm.subarray(end)]));break
 }pos=end;
}
let ins,input,out,now=1700000000000000000n,call,admin=true,stable=Buffer.alloc(0),queue=[];
const mem=()=>Buffer.from(ins.exports.memory.buffer);
const get=(p,n)=>Buffer.from(mem().subarray(p,p+n));
const put=(data,p,i,n)=>Buffer.from(data).copy(mem(),Number(p),Number(i),Number(i)+Number(n));
const balance=p=>{mem().fill(0,p,p+16);mem().writeBigUInt64LE(2000000000000n,p)};
function boot(){
 ins=new WebAssembly.Instance(mod,{ic0:{
  time:()=>now,global_timer_set:()=>0n,canister_cycle_balance128:balance,canister_liquid_cycle_balance128:balance,
  cost_call:(m,n,p)=>mem().fill(0,p,p+16),debug_print:(p,n)=>console.log(get(p,n).toString()),trap:(p,n)=>{throw Error(get(p,n).toString())},
  msg_caller_size:()=>self.length,msg_caller_copy:(...p)=>put(self,...p),canister_self_size:()=>self.length,canister_self_copy:(...p)=>put(self,...p),is_controller:()=>+admin,
  msg_arg_data_size:()=>input.length,msg_arg_data_copy:(...p)=>put(input,...p),msg_reply_data_append:(p,n)=>out.push(get(p,n)),msg_reply:()=>{},
  stable64_size:()=>BigInt(stable.length/65536),stable64_grow:n=>{const old=stable.length;stable=Buffer.concat([stable,Buffer.alloc(Number(n)*65536)]);return BigInt(old/65536)},
  stable64_read:(p,i,n)=>put(stable,p,i,n),stable64_write:(i,p,n)=>get(Number(p),Number(n)).copy(stable,Number(i)),
  call_new:(p,n,m,l,cb,env)=>{call={dest:get(p,n),m:get(m,l).toString(),cb,env}},call_on_cleanup:()=>{},call_data_append:(p,n)=>call.data=get(p,n),call_cycles_add128:()=>{},call_with_best_effort_response:()=>{},call_perform:()=>{queue.push(call);return 0},
  msg_reject_code:()=>0,msg_reject_msg_copy:()=>{},msg_reject_msg_size:()=>0
 }});
}
function invoke(name,arg=empty){input=arg;out=[];ins.exports['canister_'+name]();return Buffer.concat(out)}
const status=()=>decode([str],invoke('query status'))[0];
const sponsor='f3sms-niaaa-aaaad-qmseq-cai';
const sent={};let fail=true;
async function expected(c){return assembleTicket(c,1,root,k[c],await ic.signed('1|'+c))}
async function dispatch({dest,m,data}){
 if(dest.equals(self))return invoke('update '+m,data);
 if(dest.length){
  if(m==='publish'){assert.equal(hexOf(decode([blob],data)[0]),root);return encode(blob,new Uint8Array(12).fill(1))}
  assert.equal(Principal.fromUint8Array(dest).toText(),sponsor);
  return encode(str,await ic[m](m==='status'?undefined:decode([str],data)[0]))
 }
 const network=I.Variant({mainnet:I.Null});
 if(m==='bitcoin_get_current_fee_percentiles')return encode(I.Vec(n64),Array(101).fill(1500n));
 if(m==='bitcoin_get_utxos'){
  decode([I.Record({network,filter:I.Opt(I.Variant({min_confirmations:I.Nat32})),address:str})],data);
  const txid=sent.BTC?Buffer.from(sent.BTC,'hex').reverse():Buffer.alloc(32,22);
  return encode(I.Record({utxos:I.Vec(I.Record({outpoint:I.Record({txid:blob,vout:I.Nat32}),value:n64}))}),{utxos:[{outpoint:{txid,vout:sent.BTC?1:0},value:50000n}]});
 }
 if(m==='bitcoin_send_transaction'){
  const tx=await expected('BTC');assert.equal(hexOf(decode([I.Record({network,transaction:blob})],data)[0].transaction),tx.raw);
  sent.BTC=tx.id;return empty;
 }
 assert.equal(m,'http_request');
 const [req]=decode([I.Record({url:str,body:I.Opt(blob),is_replicated:I.Opt(I.Bool)})],data);
 assert.deepEqual(req.is_replicated,[false]);
 const {method,params}=JSON.parse(Buffer.from(req.body[0]).toString());
 let result=({eth_chainId:'0x1',eth_getCode:JSON.parse(fs.readFileSync('../native/Nice.contract.json')).runtime,eth_getBalance:'0x12345678912345',eth_getTransactionCount:'0x0',eth_gasPrice:'0x1000000',getGenesisHash:'5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',getBalance:{value:10000000},getLatestBlockhash:{value:{blockhash:base58.encode(Buffer.alloc(32,9))}},isBlockhashValid:{value:true},getSignatureStatuses:{value:[{confirmationStatus:'finalized',slot:90,err:null}]},eth_getBlockByNumber:{number:'0x123'}})[method];
 if(method==='eth_getTransactionReceipt'){
 const to='0x28bba23a66b23e41fde71476dd5c159883e95ddc';
 result={status:'0x1',transactionHash:sent.ETH,from:k.ETH.from,to,blockNumber:'0x122',blockHash:'0x'+'aa'.repeat(32),logs:[{data:'0x'+root,address:to,removed:false}]};
 }
 if(['sendTransaction','eth_sendRawTransaction'].includes(method)){
 const c=method==='sendTransaction'?'SOL':'ETH',tx=await expected(c);assert.equal(params[0],tx.raw);sent[c]=result=tx.id;
 }
 assert.notEqual(result,undefined,method);
 if(fail&&method==='eth_chainId')result='0x2';
 return encode(I.Record({status:I.Nat,body:blob}),{status:200n,body:Buffer.from(JSON.stringify({id:1,result}))});
}
async function tick(){
 now+=1000000000000n;invoke('global_timer');let steps=0;
 while(queue.length){
  assert(++steps<100);const a=queue.shift();input=await dispatch(a);out=[];
  ins.exports.callbacks.get(a.cb)(a.env);
 }
 assert.match(status(),/busy: false/);
}
boot();invoke('init');
const start=()=>invoke('update start',encode(str,'RUN MAINNET '+sponsor));
await tick();assert.equal(count,0);start();await tick();assert.equal(count,2);assert(!sent.ETH);
invoke('update pause');invoke('pre_upgrade');boot();invoke('post_upgrade');await tick();assert.equal(count,2);
fail=false;start();await tick();await tick();assert.equal(count,3);
for(const c of ['ICP','SOL','ETH','BTC']){
 const r=JSON.parse(await ic.receipt('1|'+c));assert.equal(r.root,root);assert.equal(r.chain,c);if(c!=='ICP')assert.equal(r.id,sent[c])
}
console.log('PASS. Simulated autonomous Wasm, per-chain failures, restart, confirmations and matching transaction bytes. No live calls.');
