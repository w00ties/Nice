import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ed25519} from '@noble/curves/ed25519.js';
import {Ed25519KeyIdentity} from '@icp-sdk/core/identity';
import {base58,base64,text} from '../codec.js';
import {direct,suite,merkle,inclusion,checkDirect,observe,request,reference} from './protocol.mjs';
import {abi,creation,runtime,runtimeHash,selector,topic} from './ethereum.mjs';
import {relay,hash,getBatch,pathFor,digest} from './bridge.mjs';
import {local} from './test-host.mjs';
import {listener} from './observer.mjs';
import {btcOutputs,solWire} from '../release/transactions.mjs';
import {double,verifyAnchor} from '../../v2/bitcoin.mjs';
const events=JSON.parse(readFileSync(new URL('../../vectors/order.json',import.meta.url)));
const {pin,archive}=direct(events);
const root=pin.root,contract='0x'+'11'.repeat(20),from='0x'+'22'.repeat(20);
const addr=base58.encode(ed25519.keygen().publicKey);
const tx='0x'+'aa'.repeat(32),block='0x'+'bb'.repeat(32);
test('direct order requires no price, treasury, sender account on ICP or registry access',()=>{
 checkDirect(archive,pin);
 assert.throws(()=>checkDirect(archive,{...pin,root:'1'.repeat(128)}));
 const b=request(root,'BTC');assert.deepEqual(btcOutputs(b),[{data:'51523036'+root}]);
 assert.equal(request(root,'ETH',from,contract).value,'0x0');
 const wire=Buffer.from(solWire(request(root,'SOL',addr),addr,addr),'base64');
 assert.equal(wire[165],1);assert.equal(wire.subarray(-133).toString(),'QR06:'+root);
});
test('a fresh offline recovery challenge proves the original declaration and backup control',()=>{
 const k=ed25519.keygen(),w={network:'solana:mainnet-beta',wallet:base58.encode(k.publicKey)};
 const c=suite.credentials,{draft}=c.prepare([w]);
 const sig=base64.encode(ed25519.sign(text(c.requests(draft)[0].message),k.secretKey));
 const r=c.complete(draft,[sig]),d=direct(r.events);
 const challenge=c.challenge(d.pin,w),claim=c.prove(d.archive,r.backup,challenge);
 assert.equal(c.verifyClaims(d.archive,challenge,[claim]).result,'verified');
 assert.throws(()=>c.verifyClaims(d.archive,c.challenge(d.pin,w),[claim]));
});
// Small execution harness for the exact opcodes used by our straight-line EVM artifact.
// No network calls. This is not a consensus client or a gas simulation.
function evm(hex,input='0x',value=0n){
 const code=Buffer.from(hex.slice(2),'hex'),data=Buffer.from(input.slice(2),'hex'),stack=[],mem=Buffer.alloc(256);
 const pop=()=>{assert(stack.length);return stack.pop()},num=()=>Number(pop());
 let pc=0,log;
 while(pc<code.length){
  const op=code[pc++];
  if(op>=0x60&&op<=0x7f){const n=op-95;stack.push(BigInt('0x'+code.subarray(pc,pc+n).toString('hex')));pc+=n;continue}
  switch(op){
   case 0:return log;
   case 0x33:stack.push(BigInt(from));break;
   case 0x34:stack.push(value);break;
   case 0x35:{const b=Buffer.alloc(32),i=num();if(i<data.length)data.copy(b,0,i,i+32);stack.push(BigInt('0x'+b.toString('hex')));break}
   case 0x36:stack.push(BigInt(data.length));break;
   case 0x1c:{const n=pop();stack.push(pop()>>n);break}
   case 0x14:stack.push(BigInt(pop()===pop()));break;
   case 0x15:stack.push(BigInt(!pop()));break;
   case 0x16:stack.push(pop()&pop());break;
   case 0x17:stack.push(pop()|pop());break;
   case 0x57:{const p=num();if(pop()){assert.equal(code[p],0x5b);pc=p}break}
   case 0x5b:break;
   case 0x37:case 0x39:{const i=num(),s=num(),n=num();(op===0x39?code:data).copy(mem,i,s,s+n);break}
   case 0xa2:{const i=num(),n=num();log={first:pop(),second:pop(),data:mem.subarray(i,i+n).toString('hex')};break}
   case 0xfd:throw Error('revert');
   case 0xf3:{const i=num(),n=num();return '0x'+mem.subarray(i,i+n).toString('hex')}
   default:assert.fail('unknown opcode');
  }
 }
 assert.fail('unterminated');
}
test('creation returns pinned runtime, emits full digest and caller, rejects malformed calls and ETH',()=>{
 assert.deepEqual(JSON.parse(readFileSync(new URL('Nice.contract.json',import.meta.url))),{abi,creation,runtime,runtimeHash});
 assert.equal(evm(creation),runtime);
 const input='0x'+selector+root;
 assert.deepEqual(evm(runtime,input),{first:BigInt(topic),second:BigInt(from),data:root});
 for(const bad of ['0x','0x00000000'+root,input+'00',input.slice(0,-2),'0x'+selector+'00'.repeat(64)])assert.throws(()=>evm(runtime,bad),/revert/);
 assert.throws(()=>evm(runtime,input,1n),/revert/);
});
test('Ethereum requires contract code, indexed publisher, event and finality',async()=>{
 const spec=request(root,'ETH',from,contract);
 const fields={transactionHash:tx,blockHash:block,blockNumber:'0x28',transactionIndex:'0x0',from,to:contract};
 const log={address:contract,transactionHash:tx,blockHash:block,topics:[topic,'0x'+from.slice(2).padStart(64,'0')],data:'0x'+root};
 const db={eth_chainId:'0x1',eth_getCode:runtime,eth_getTransactionByHash:{...fields,...spec,hash:tx,input:spec.data},
  eth_getTransactionReceipt:{...fields,status:'0x1',logs:[log]},eth_getBlockByNumber:{number:'0x28',hash:block,timestamp:'0x99',transactions:[tx]}};
 const read=async m=>db[m],run=()=>observe(root,'ETH',tx,from,contract,[read,read]);
 assert.equal((await run()).observation.height,40);
 const t=db.eth_getTransactionByHash,r=db.eth_getTransactionReceipt;
 t.input='0x';await assert.rejects(run);t.input=spec.data;
 t.type='0x4';t.to=r.to='0x'+'77'.repeat(20);t.input='0xcef6d209';
 assert.equal((await run()).observation.height,40);
 for(const [obj,key,bad] of [[t,'type','0x2'],[r,'to',contract],[t,'value','0x1'],[log,'data','0x'+'ff'.repeat(64)],[log,'address',t.to],[log,'removed',true],[r,'logs',[log,log]],[log,'topics',[topic,'0x'+'00'.repeat(32)]],[r,'status','0x0'],[db.eth_getBlockByNumber,'transactions',[]]]){
  const original=obj[key];obj[key]=bad;await assert.rejects(run);obj[key]=original;
 }
 log.removed=true;await assert.rejects(run);log.removed=false;
 db.eth_getCode='0x';await assert.rejects(run);
});
test('Solana direct receipt rejects substituted signer, extra transfers and conflicting blocks',async()=>{
 const spec=request(root,'SOL',addr),id=base58.encode(new Uint8Array(64).fill(12));
 const payer={signer:true,pubkey:addr},ix=[{programId:spec.programId,parsed:spec.memo}];
 const read=async method=>({
  getGenesisHash:'5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
  getTransaction:{slot:57,blockTime:50,meta:{err:null},transaction:{signatures:[id],message:{accountKeys:[payer],instructions:ix}}},
  getSignatureStatuses:{value:[{confirmationStatus:'finalized',slot:57,err:null}]},
  getBlock:{blockhash:addr,signatures:[id]}
 })[method];
 const run=(other=read)=>observe(root,'SOL',id,addr,null,[read,other]);
 await run();
 const budget=(tag,n)=>({programId:'ComputeBudget111111111111111111111111111111',accounts:[],data:base58.encode(Uint8Array.of(tag,...new Uint8Array(n)))});
 ix.unshift(budget(2,4),budget(3,8));await run();
 ix.push(budget(2,4));await assert.rejects(run(),/compute budget/);ix.pop();
 ix.push(ix.at(-1));await assert.rejects(run(),/More than one memo/);ix.pop();
 ix.unshift(budget(3,3));await assert.rejects(run(),/compute budget/);ix.shift();
 await assert.rejects(run(async m=>m==='getTransaction'?null:read(m)),/Do not resend/);
 const guard={programId:'L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95',accounts:[addr],data:base58.encode(Uint8Array.from([6,4,3,0,...new Uint8Array(8),4,3,0,0,1,...new Uint8Array(9)]))};
 payer.writable=true;ix.push(guard);
 const meta={err:null,fee:5000,preBalances:[50000],postBalances:[45000],preTokenBalances:[],postTokenBalances:[],innerInstructions:[]};
 const reader=async m=>m==='getTransaction'?{...await read(m),meta}:read(m);
 const checkGuard=()=>observe(root,'SOL',id,addr,null,[reader,reader]);
 await checkGuard();
 meta.postBalances[0]--;await assert.rejects(checkGuard(),/guard/);meta.postBalances[0]++;
 meta.innerInstructions.push({});await assert.rejects(checkGuard(),/guard/);meta.innerInstructions.pop();
 guard.accounts.push(addr);await assert.rejects(checkGuard(),/guard/);guard.accounts.pop();
 guard.data='1';await assert.rejects(checkGuard(),/guard/);ix.pop();
 ix.splice(0,2);
 const wrong=base58.encode(ed25519.keygen().publicKey);
 payer.pubkey=wrong;await assert.rejects(run());payer.pubkey=addr;
 ix.unshift({programId:'11111111111111111111111111111111'});await assert.rejects(run());ix.shift();
 await assert.rejects(run(async m=>m==='getBlock'?{blockhash:wrong,signatures:[id]}:read(m)));
});
test('Bitcoin direct proof checks real serialization, OP_RETURN and trusted header',async()=>{
 const raw='0200000001'+'11'.repeat(32)+'0000000000ffffffff01000000000000000046'+request(root,'BTC').script+'00000000';
 const t=double(Buffer.from(raw,'hex')),id=Buffer.from(t).reverse().toString('hex');
 const header='00'.repeat(36)+t.toString('hex')+'00'.repeat(12);
 const block=double(Buffer.from(header,'hex')).reverse().toString('hex');
 const db={'/block-height/0':'000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f','/blocks/tip/height':'15','/block-height/10':block,
 ['/tx/'+id]:{txid:id,status:{confirmed:true,block_height:10,block_hash:block,block_time:1},vout:[{value:0,scriptpubkey:request(root,'BTC').script}]},
 ['/tx/'+id+'/hex']:raw,['/block/'+block+'/header']:header,['/tx/'+id+'/merkle-proof']:{block_height:10,pos:0,merkle:[]}};
 const call=async path=>db[path],e=await observe(root,'BTC',id,'',null,[call,call]);
 assert.equal(verifyAnchor(root,e.bitcoinProof,block,'QR06'),id);
 assert.throws(()=>verifyAnchor('1'.repeat(128),e.bitcoinProof,block,'QR06'));
});
test('compiled coordinator seals on timer and after upgrade, rejects anonymous writes and conflicting reports',async()=>{
 const wasm=readFileSync(new URL('coordinator.wasm',import.meta.url));
 assert.equal(createHash('sha256').update(wasm).digest('hex'),hash);
 assert(readFileSync(new URL('icp.yaml',import.meta.url),'utf8').includes(hash));
 const host=local(),ic=host.ic;
 await ic.set_observer('0201');host.as('guest');
 const report={root,spec:request(root,'ETH',from,contract),observation:{asset:'ETH',id:tx,block,height:40,time:153}};
 const job={ref:reference(report)};
 const run=()=>relay(ic,{},job,async()=>report);
 await assert.rejects(run);host.as('observer');
 await assert.rejects(ic.close());
 await assert.rejects(relay(ic,{},job,async()=>{throw Error('wrong chain')}));
 assert.equal((await run()).batch,1);
 assert.equal((await run()).batch,1);
 assert.equal(await ic.status(),'0|1');
 for(const name of ['b','c'])await ic.observe(suite.hash(name)+'|BTC|'+digest(report));
 const deadline=1000n+15n*60n*1000000000n;
 assert.equal(host.timer(),deadline);
 host.upgrade();assert.equal(host.timer(),deadline);
 host.tick();assert.equal(host.timer(),0n);
 assert.equal(await ic.status(),'1|0');
 const path=await pathFor(ic,root);
 assert(inclusion(path.path,path.root));
 assert.throws(()=>inclusion({...path.path,index:1},path.root));
 const mirror={...report,root:path.root,spec:request(path.root,'ETH',from,contract)};
 const out=await relay(ic,{}, {ref:reference(mirror),batch:1},async()=>mirror);
 assert.equal((await getBatch(ic,1)).anchors.ETH,out.proof);
 assert.deepEqual((await pathFor(ic,root)).refs.ETH,reference(mirror));
 await assert.rejects(ic.attest('1|'+path.root+'|ETH|'+'1'.repeat(128)+':'+tx+':'+from));
 host.upgrade();assert.equal((await getBatch(ic,1)).anchors.ETH,out.proof);
});
test('64 roots seal automatically, later duplicates return original batch',async()=>{
 const {ic}=local();
 const leaves=Array.from({length:64},(_,i)=>suite.hash('leaf'+i));
 for(const leaf of leaves)await ic.observe(leaf+'|SOL|'+root);
 assert.equal(await ic.status(),'1|0');
 const batch=await getBatch(ic,1);assert.equal(batch.root,merkle(leaves).root);
 assert.equal(await ic.observe(leaves[17]+'|SOL|'+root),'1');
 assert.equal(await ic.observe(root+'|SOL|'+root),'2');
 assert.equal(await ic.status(),'1|1');
});
test('observer endpoint accepts only bounded POST requests',async t=>{
 assert.equal(Ed25519KeyIdentity.generate(new Uint8Array(32).fill(9)).getPrincipal().toUint8Array().length,29);
 const server=listener(async()=>({batch:1}));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(()=>{server.closeAllConnections();server.close()});
 const url='http://127.0.0.1:'+server.address().port+'/observe';
 assert.equal((await fetch(url)).status,404);
 const post=body=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body});
 assert.equal((await post('x'.repeat(1000))).status,413);
 assert.equal((await post('{}')).status,200);
});
