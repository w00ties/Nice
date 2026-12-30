import fs from 'node:fs';
import assert from 'node:assert/strict';
import {IDL as I} from '@icp-sdk/core/candid';
import {Principal} from '@icp-sdk/core/principal';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const T=1000000000000n,self=Buffer.from('00000000001234880101','hex'),wasm=fs.readFileSync('treasury.wasm');
let cycles=T+100000000000n;
const decode=(types,data)=>I.decode(types,Uint8Array.from(data));
const blob=I.Vec(I.Nat8),str=I.Text,n64=I.Nat64,encode=(t,x)=>Buffer.from(I.encode([t],[x])),empty=Buffer.from(I.encode([],[]));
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
const balance=p=>{mem().fill(0,p,p+16);mem().writeBigUInt64LE(cycles,p)};
function boot(){
 ins=new WebAssembly.Instance(mod,{ic0:{
  time:()=>now,global_timer_set:()=>0n,canister_cycle_balance128:balance,canister_liquid_cycle_balance128:balance,
  cost_call:(m,n,p)=>mem().fill(0,p,p+16),debug_print:()=>{},trap:(p,n)=>{throw Error(get(p,n).toString())},
  msg_caller_size:()=>self.length,msg_caller_copy:(...p)=>put(self,...p),canister_self_size:()=>self.length,canister_self_copy:(...p)=>put(self,...p),is_controller:()=>+admin,
  msg_arg_data_size:()=>input.length,msg_arg_data_copy:(...p)=>put(input,...p),msg_reply_data_append:(p,n)=>out.push(get(p,n)),msg_reply:()=>{},
  stable64_size:()=>BigInt(stable.length/65536),stable64_grow:n=>{const old=stable.length;stable=Buffer.concat([stable,Buffer.alloc(Number(n)*65536)]);return BigInt(old/65536)},
  stable64_read:(p,i,n)=>put(stable,p,i,n),stable64_write:(i,p,n)=>get(Number(p),Number(n)).copy(stable,Number(i)),
  call_new:(p,n,m,l,cb,env)=>{call={dest:get(p,n),m:get(m,l).toString(),cb,env}},call_on_cleanup:()=>{},call_data_append:(p,n)=>call.data=get(p,n),call_cycles_add128:(hi,lo)=>call.amount=lo,call_with_best_effort_response:()=>{},call_perform:()=>{queue.push(call);return 0},
  msg_reject_code:()=>0,msg_reject_msg_copy:()=>{},msg_reject_msg_size:()=>0
 }});
}
function invoke(name,arg=empty){input=arg;out=[];ins.exports['canister_'+name]();return Buffer.concat(out)}
const status=()=>decode([str],invoke('query status'))[0];
const snap=()=>JSON.parse(status());
const state=()=>snap().state;
const tokens=I.Record({e8s:n64}),p=I.Principal;
const arg=I.Record({canister_id:p}),ledger='ryjl3-tyaaa-aaaaa-aaaba-cai',cmc='rkp4c-7iaaa-aaaaa-aaaca-cai';
const ids=['hy6rz-3qaaa-aaaae-qkxeq-cai','grtpc-iyaaa-aaaaa-qh5aq-cai','o6mwd-taaaa-aaaah-qvhmq-cai','lnub2-xiaaa-aaaai-ra6ta-cai','vxdhn-3qaaa-aaaac-qhtxq-cai'];
let refund=false;let wallets=[0n,100n,2n*T,T,T],available=120000000n,transfers=0,notifies=0,sends=[],attempt,missing=false;
function account(principal,sub){
 const h=createHash('sha224').update('\x0Aaccount-id').update(principal.toUint8Array()).update(sub).digest();
 let crc=0xffffffff;for(const b of h){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
 const head=Buffer.alloc(4);head.writeUInt32BE((~crc)>>>0);return Buffer.concat([head,h]);
}
function dispatch({dest,m,data,amount}){
 if(dest.equals(self))return invoke('update '+m,data);
 const d=Principal.fromUint8Array(dest).toText();
 if(m==='canister_status'||m==='deposit_cycles'){
  assert.equal(d,'aaaaa-aa');
  const i=ids.indexOf(decode([arg],data)[0].canister_id.toText());assert(i>=0);
  if(m==='deposit_cycles'){
   assert(amount<=T&&amount>0n&&cycles-amount>=T);sends.push(i);cycles-=amount;wallets[i]+=amount;return empty
  }
  if(missing&&i===2)return empty;
  return encode(I.Record({cycles:I.Nat,settings:I.Record({freezing_threshold:I.Nat}),idle_cycles_burned_per_day:I.Nat}),{cycles:wallets[i],settings:{freezing_threshold:2592000n},idle_cycles_burned_per_day:1000000n})
 }
 if(m==='icrc1_balance_of'){
  assert.equal(d,ledger);const [a]=decode([I.Record({owner:p,subaccount:I.Opt(blob)})],data);
  assert.equal(a.owner.toText(),snap().id);assert.deepEqual(a.subaccount,[]);return encode(I.Nat,available)
 }
 if(m==='transfer'){
  assert.equal(d,ledger);transfers++;
  const [a]=decode([I.Record({amount:tokens,fee:tokens,to:blob,created_at_time:I.Opt(I.Record({timestamp_nanos:n64})),memo:n64,from_subaccount:I.Opt(blob)})],data);
  assert.equal(a.memo,0x50555054n);assert.equal(a.fee.e8s,10000n);assert.equal(a.amount.e8s,100000000n);assert.deepEqual(a.from_subaccount,[]);
  const sub=Buffer.alloc(32);sub[0]=self.length;self.copy(sub,1);
  assert.deepEqual(Buffer.from(a.to),account(Principal.fromText(cmc),sub));
  if(transfers===1){attempt=a;available-=100010000n;return empty}
  assert.deepEqual(a,attempt);
  return encode(I.Variant({Ok:n64,Err:I.Variant({TxDuplicate:I.Record({duplicate_of:n64})})}),{Err:{TxDuplicate:{duplicate_of:543n}}})
 }
 if(m==='notify_top_up'){
  assert.equal(d,cmc);const [a]=decode([I.Record({block_index:n64,canister_id:p})],data);assert.equal(a.block_index,543n);assert.equal(a.canister_id.toText(),snap().id);
  if(refund)return encode(I.Variant({Err:I.Variant({Refunded:I.Record({reason:str,block_index:I.Opt(n64)})})}),{Err:{Refunded:{reason:"test",block_index:[544n]}}});notifies++;if(notifies===2)cycles+=2n*T;
  return encode(I.Variant({Ok:I.Nat,Err:I.Variant({Processing:I.Null})}),notifies===1?{Err:{Processing:null}}:{Ok:2n*T})
 }
 throw Error(m)
}
function drain(){
 let steps=0;
 while(queue.length){
  assert(++steps<60);const a=queue.shift();input=dispatch(a);out=[];
  ins.exports.callbacks.get(a.cb)(a.env);
 }
 assert.equal(state().busy,false)
}
function tick(sec=1000){now+=BigInt(sec)*1000000000n;invoke('global_timer');drain()}
function scan(){invoke('update scan');drain()}
function start(){invoke('update start',encode(str,'ENABLE NICE TREASURY'))}
boot();invoke('init');tick();assert(!transfers);assert.deepEqual(snap().ids,ids);
assert.equal(snap().account,account(Principal.fromUint8Array(self),Buffer.alloc(32)).toString('hex'));
assert.throws(start);boot();invoke('init');missing=true;scan();assert.equal(state().targets[2].balance,null);assert.equal(sends.length,0);
missing=false;scan();start();tick();assert.equal(transfers,1);assert.equal(state().pending.block,null);assert.equal(sends.length,0);
tick();assert.equal(state().pending.block,543);assert.equal(transfers,2);
invoke('update pause');invoke('pre_upgrade');boot();invoke('post_upgrade');scan();start();tick();
assert.equal(state().pending,null);assert.equal(state().minted,2e12);assert.deepEqual(sends,[0,1]);assert.equal(notifies,2);assert.equal(transfers,2);
available=1000000n;wallets[0]=0n;tick(22000);assert.equal(state().targets[0].note,'daily cap');assert.equal(transfers,2);
tick(86400);assert.equal(state().targets[0].note,'treasury reserve');cycles+=T;tick(22000);assert.deepEqual(sends,[0,1,0]);
invoke('update pause');tick(86400);assert(!state().active);admin=false;assert.throws(start);
admin=true;available=120000000n;transfers=0;refund=true;boot();invoke('init');scan();start();tick();tick();assert.equal(state().active,false);assert.equal(state().pending,null);assert(state().events.some(e=>e.includes('refund')));
available=120000000n;transfers=0;boot();invoke('init');scan();start();tick();tick(86400);assert.equal(state().active,false);assert.equal(transfers,1);assert(state().pending);
console.log('Treasury Wasm passed: read-only scan, priority, missing permissions, account derivation, exact transfer retry, notification recovery, upgrade, low reserve, caps, pause and controller check.');
