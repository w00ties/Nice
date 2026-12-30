import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {IDL} from '@icp-sdk/core/candid';
import {Principal} from '@icp-sdk/core/principal';
import {hexOf,text,base64,unhex} from '../codec.js';
import {fold,splitWitness} from '../app/ic.js';
import {authorization} from '../app/delegated.js';
process.chdir(import.meta.dirname);
const blob=IDL.Vec(IDL.Nat8),base=2**18,second=1000000000n;
const old=readFileSync('anchor.wasm'),next=readFileSync('forest.wasm');
let now=second,x,arg,answer,err,cert,deny=false,size=0,store=Buffer.alloc(0);
const principal=Principal.selfAuthenticating(text('test'));
let caller=principal.toUint8Array();
const stub=Buffer.from('d9d9f7','hex');
const mem=()=>new Uint8Array(x.memory.buffer);
const chunks=new Map();
function grow(n){
 if(deny)return -1;
 const old=size;size+=n;
 if(size<=1024){const b=Buffer.alloc(size*65536);store.copy(b);store=b}
 return old;
}
function at(o,n){
 if(o+n>size*65536)throw Error('memory out of bounds');
 if(o+n<=store.length)return store.subarray(o,o+n);
 const j=Math.floor(o/65536);
 if(!chunks.has(j))chunks.set(j,Buffer.alloc(65536));
 return chunks.get(j).subarray(o%65536,o%65536+n);
}
const ic0={
 stable_grow:grow,stable64_grow:n=>BigInt(grow(Number(n))),stable64_size:()=>BigInt(size),
 stable_write:(o,p,n)=>at(o,n).set(mem().subarray(p,p+n)),
 stable_read:(p,o,n)=>mem().set(at(o,n),p),
 stable64_write:(o,p,n)=>ic0.stable_write(Number(o),Number(p),Number(n)),
 stable64_read:(p,o,n)=>ic0.stable_read(Number(p),Number(o),Number(n)),
 msg_caller_size:()=>caller.length,msg_caller_copy:p=>mem().set(caller,p),
 msg_arg_data_size:()=>arg.length,msg_arg_data_copy:p=>mem().set(arg,p),time:()=>now,
 msg_reply_data_append:(p,n)=>answer.push(mem().slice(p,p+n)),msg_reply:()=>{},
 msg_reject:(p,n)=>{err=new TextDecoder().decode(mem().slice(p,p+n))},
 certified_data_set:(p,n)=>{cert=Buffer.from(mem().subarray(p,p+n)).toString('hex')},
 data_certificate_size:()=>stub.length,data_certificate_copy:p=>mem().set(stub,p)
};
async function install(binary,fresh=false){
 x=(await WebAssembly.instantiate(binary,{ic0})).instance.exports;
 if(fresh)x.canister_init();else x.canister_post_upgrade();
}
function call(name,b){
 const type=name==='authorize'?IDL.Text:blob;
 arg=b===undefined?IDL.encode([],[]):IDL.encode([type],[b]);answer=[];err=null;
 x[(name==='witness'||name==='capacity'?'canister_query ':'canister_update ')+name]();
 if(err)throw Error(err);
 return IDL.decode([type],Uint8Array.from(Buffer.concat(answer)))[0];
}
function cap(n){
 const data=Buffer.from(call('capacity'));
 assert.equal(data.readBigUInt64LE(),BigInt(n));assert.equal(data.readBigUInt64LE(8),2n**32n);
 assert.equal(data.readBigUInt64LE(16),BigInt(size*65536));
 assert.equal(data.readBigUInt64LE(24),store.readBigUInt64LE(4));
}
const root='ab'.repeat(64),payload=authorization(principal.toText(),'test message');
function check(id,auth=false,len=1024){
 const raw=call('witness',unhex(id.slice(0,8)));
 const {path,certificate}=splitWitness(raw);
 assert.equal(certificate,base64.encode(stub));assert.equal(path.length,2*len);
 assert.equal(fold(auth?payload:root,id,unhex(path),auth),cert);
 const bad=unhex(path);bad[bad.length-1]^=1;
 assert.notEqual(fold(auth?payload:root,id,bad,auth),cert);
 return path;
}
const write=()=>hexOf(call('publish',unhex(root)));
await install(old,true);
const first=write();now+=second;
const auth=call('authorize',payload),legacy=check(first,false,576),prior=cert;
check(auth,true,576);
await install(next);cap(2);assert.equal(prior,cert);assert.equal(legacy,check(first,false,576));
assert.throws(write,/Busy/);assert.throws(()=>call('witness',Buffer.from([2,0,0,0])),/Unknown/);
if(process.argv.includes('--guard')){
 const guarded=readFileSync('guarded.wasm');
 await install(guarded);cap(2);assert.equal(cert,prior);check(first,false,576);
 caller=Principal.anonymous().toUint8Array();
 const ids=[write(),write(),write(),write()];
 assert.throws(write,/Busy/);
 caller=Principal.fromText('hy6rz-3qaaa-aaaae-qkxeq-cai').toUint8Array();
 assert.throws(write,/Busy/);
 caller=principal.toUint8Array();
 assert.throws(()=>call('authorize','0'.repeat(122)),/Wrong principal/);
 const approved=call('authorize',payload);call('authorize',payload);
 assert.throws(()=>call('authorize',payload),/Busy/);
 caller=Principal.fromText('4iqnt-ayaaa-aaaag-azmza-cai').toUint8Array();
 const sponsored=write();assert.throws(write,/Busy/);
 cap(9);await install(guarded);assert.throws(write,/Busy/);
 check(sponsored,false,576);check(approved,true,576);
 for(const id of ids)check(id,false,576);
 caller=principal.toUint8Array();
 assert.throws(write,/Busy/);assert.throws(()=>call('authorize',payload),/Busy/);
 now+=second;write();assert.throws(write,/Busy/);
 call('authorize',payload);assert.throws(()=>call('authorize',payload),/Busy/);
 cap(11);now+=second;
 console.log('PASS: separate admission limits, caller binding, refill and persistence');
}
assert.throws(()=>splitWitness(Buffer.alloc(576)));
assert.throws(()=>fold(root,first,Buffer.alloc(608)));
if(process.argv.includes('--full')){
 // Exercise every write in the original segment, advancing only the mock clock.
 arg=IDL.encode([blob],[unhex(root)]);
 for(let i=store.readUInt32LE(0);i<base-1;i++){
  now+=second;answer=[];err=null;x['canister_update publish']();assert.equal(err,null);
 }
}else store.writeUInt32LE(base-1);
now+=second;
const last=write();cap(base);assert.equal(size,256);
check(first,false,576);check(last,false,576);
const fullRoot=cert;now+=second;deny=true;
assert.throws(write,/storage/);cap(base);assert.equal(cert,fullRoot);deny=false;
const over=write();assert.equal(size,528);cap(base+1);
check(first);check(auth,true);check(last);check(over);
assert.equal(fold(root,first,unhex(legacy)),prior);
now+=second;const auth2=call('authorize',payload);check(auth2,true);
const reload=process.argv.includes('--guard')?readFileSync('guarded.wasm'):next;
const saved=cert;await install(reload);assert.equal(cert,saved);check(first);check(over);
store.writeUInt32LE(base*2);now+=second;const third=write();
assert.equal(size,784);check(first);check(auth2,true);check(third);
assert.throws(()=>fold(root,over,Buffer.alloc(576)));
// Sparse fixtures test the >4GiB address space and final u32 index.
size=16+256*16383;store.writeUInt32LE(16383*base);now+=second;
const high=write();check(high);check(first);assert.equal(size,16+256*16384);
store.writeUInt32LE(0xffffffff);now+=second;const end=write();
assert.equal(end.slice(0,8),'ffffffff');cap(2**32);check(end);check(first);
await install(reload);cap(2**32);check(end);now+=second;
assert.throws(write,/full/);cap(2**32);
console.log('PASS: legacy upgrade, timestamps, rollover, authorization, archived paths, low memory, high addresses, exhaustion');
