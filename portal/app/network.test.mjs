import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bech32,base58,hexOf,sha256,unhex} from '../codec.js';
import {ed25519} from '@noble/curves/ed25519.js';
import {merkle,request} from '../native/protocol.mjs';
import {listener} from '../native/observer.mjs';
import {solWire} from '../release/transactions.mjs';
import {spec,memoTx,pathCheck} from './network.js';
import {fund,btcProof,verifyBTC} from './bitcoin.js';
const root='a4'.repeat(64),id='f0'.repeat(32);
const other='cc'.repeat(64);
test('browser matches all three native requests and exact unsigned Solana bytes',()=>{
 const sol=base58.encode(ed25519.getPublicKey(new Uint8Array(32).fill(55)));
 for(const args of [['ETH','0x'+'12'.repeat(20),'0x'+'34'.repeat(20)],['BTC'],['SOL',sol]]){
  const s=spec(args[0],root,...args.slice(1));
  assert.deepEqual(s,request(root,...args));
  if(args[0]==='SOL')assert.equal(Buffer.from(memoTx(s,sol)).toString('base64'),solWire(s,sol,sol));
  assert.throws(()=>spec(args[0],'0'.repeat(128),...args.slice(1)));
 }
});
test('Bitcoin PSBT checks two UTXO views, returns change and binds the exact zero-value marker to a trusted header',async()=>{
 const addr=bech32.encode('bc',[0,...bech32.toWords(unhex('ab'.repeat(20)))]);
 const fake=value=>async path=>{
  if(path==='/block-height/0')return '000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f';
  if(path==='/tx/'+id)return {txid:id,status:{confirmed:true},vout:[{value,scriptpubkey:'0014'+'ab'.repeat(20)}]};
  assert.equal(path,'/tx/'+id+'/outspend/0');return {spent:false};
 };
 const make=(fee,value=10000)=>fund(root,addr,id,0,fee,[fake(10000),fake(value)]);
 await assert.rejects(make(5001));await assert.rejects(make(500,9999));
 const p=await make(500);assert.equal(p.change,9500);
 assert.equal(p.hex.slice(0,14),'70736274ff0100');
 const raw=p.hex.slice(16,16+2*parseInt(p.hex.slice(14,16),16));
 assert(raw.endsWith('0000000000000000466a4451523036'+root+'1c25000000000000160014'+'ab'.repeat(20)+'00000000'));
 const d=x=>sha256(sha256(unhex(x)));
 const header='00'.repeat(36)+hexOf(d(raw))+'00'.repeat(12);
 const block=hexOf(d(header).reverse()),tx=hexOf(d(raw).reverse());
 const e={root,observation:{asset:'BTC',id:tx,block,height:50}};
 e.bitcoinProof=await btcProof(e,async path=>path.endsWith('/hex')?raw.slice(0,8)+'0001'+raw.slice(8,-8)+'010100'+raw.slice(-8):path.endsWith('/header')?header:{block_height:50,merkle:[],pos:0});
 assert.equal(verifyBTC(root,e,block),true);
 assert.throws(()=>verifyBTC(root,e,id));
 assert.throws(()=>verifyBTC(other,{...e,root:other},block));
 e.bitcoinProof.index=1;assert.throws(()=>verifyBTC(root,e,block));
});
test('observer serves a sealed odd batch path that the browser verifies locally',async t=>{
 const batch=merkle([other,'62'.repeat(64),root]);
 const server=listener(async()=>({batch:2}),async leaf=>{assert.equal(leaf,root);return {path:batch.paths[2],root:batch.root,refs:{}}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{server.closeAllConnections();server.close()});
 const base='http://127.0.0.1:'+server.address().port+'/path/';
 assert.equal((await fetch(base+'invalid')).status,404);
 const resp=await fetch(base+root);assert.equal(resp.headers.get('access-control-allow-origin'),'*');
 const record=await resp.json();
 assert.equal(pathCheck(root,record),batch.root);
 record.path.siblings[0]=other;assert.throws(()=>pathCheck(root,record));
});

test('Bitcoin chooser intersects confirmed outputs and never suggests an excessive fee',async()=>{
 const {choices}=await import('./bitcoin.js');
 const addr=bech32.encode('bc',[0,...bech32.toWords(unhex('ab'.repeat(20)))]);
 const fake=(value,rate)=>async path=>{
  if(path==='/fee-estimates')return {'6':rate};
  assert.equal(path,'/address/'+addr+'/utxo');
  return [value,11000,500,9000].map((value,vout)=>({value,vout,txid:id,status:{confirmed:vout!==3}}));
 };
 assert.deepEqual(await choices(addr,[fake(1200,1),fake(1201,2)]),{outputs:[{txid:id,index:1,value:11000}],fee:380});
 assert.equal((await choices(addr,[fake(1200,1),fake(1201,500)])).fee,null);
});

test('Solana 403 swaps only the unavailable reader and never accepts a wrong genesis or a lone provider',async t=>{
 const {checkSol,solTx}=await import('./network.js');
 const {GENESIS}=await import('../readers.js');
 const cfg={endpoints:{SOL:['https://a.invalid','https://b.invalid']},solFallback:'https://c.invalid'};
 const old=globalThis.fetch,seen=[];
 t.after(()=>globalThis.fetch=old);
 const sol=base58.encode(ed25519.getPublicKey(new Uint8Array(32).fill(55)));
 let mode='blocked';
 globalThis.fetch=async (url,opts)=>{
  const {method}=JSON.parse(opts.body);seen.push(url.hostname);
  assert.notEqual(method,'sendTransaction');
  if(url.hostname==='a.invalid'&&mode!=='wrong'||mode==='both')return new Response('',{status:403});
  return Response.json({id:1,jsonrpc:'2.0',result:({getGenesisHash:mode==='wrong'?'other':GENESIS,getLatestBlockhash:{value:{blockhash:sol}},isBlockhashValid:{value:true}})[method]});
 };
 assert.deepEqual(await checkSol(cfg),['c.invalid','b.invalid']);
 assert.equal((await solTx(spec('SOL',root,sol),cfg)).url,'https://c.invalid');
 await assert.rejects(checkSol({...cfg,solFallback:''}),/403/);
 mode='both';await assert.rejects(checkSol(cfg),/403/);
 seen.length=0;mode='wrong';
 await assert.rejects(checkSol(cfg),/Wrong Solana cluster/);
 assert(!seen.includes('c.invalid'));
});

test('Ethereum historical fallback checks same block and never hides disagreement',async t=>{
 const {checkCode}=await import('./network.js');
 const {default:contract}=await import('../native/Nice.contract.json',{with:{type:'json'}});
 const {default:cfg}=await import('./public.json',{with:{type:'json'}});
 const prev=globalThis.fetch;t.after(()=>{globalThis.fetch=prev});
 const hash='0x'+'c1'.repeat(32),at='0x197ab87';
 let mode='missing',hits=0;
 globalThis.fetch=async(url,opts)=>{
  const {method,params}=JSON.parse(opts.body),backup=url.hostname==='eth-mainnet.public.blastapi.io';
  if(backup)hits++;
  let result='0x1';
  if(method==='eth_getBlockByNumber'){
   assert.deepEqual(params,[at,false]);result={number:at,hash:mode==='fork'?'0x00':hash};
  }
  if(method==='eth_getCode'){
   assert.equal(params[1],at);
   if(!backup&&(mode==='both'||url.hostname.includes('blockpi'))&&mode!=='wrong')
    return Response.json({id:1,jsonrpc:'2.0',error:{code:-32000,message:'historical state abc is not available'}});
   result=mode==='wrong'||(backup&&mode==='bad archive')?'0x':contract.runtime;
  }
  return Response.json({id:1,jsonrpc:'2.0',result});
 };
 await checkCode(cfg,at,hash);assert.equal(hits,3);
 mode='fork';await assert.rejects(checkCode(cfg,at,hash),/disagrees/);
 mode='bad archive';await assert.rejects(checkCode(cfg,at,hash),/bytecode/);
 hits=0;mode='wrong';await assert.rejects(checkCode(cfg,at,hash),/bytecode/);
 mode='both';await assert.rejects(checkCode(cfg,at,hash),/historical state/);
 await assert.rejects(checkCode({...cfg,endpoints:{ETH:['https://a.invalid','https://b.invalid']}},at,hash),/historical state/);
 assert.equal(hits,0);
});
