import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ed25519} from '@noble/curves/ed25519.js';
import {GENESIS} from '../readers.js';
import {base58,base64,text} from '../codec.js';
import {spec,memoTx} from './network.js';
import contract from '../native/Nice.contract.json' with {type:'json'};

test('simulated browser adapters only attempt a broadcast after prerequisite checks',async t=>{
 const prev=globalThis.window,fetcher=globalThis.fetch;
 globalThis.window=new EventTarget();
 t.after(()=>{globalThis.fetch=fetcher;if(prev===undefined)delete globalThis.window;else globalThis.window=prev});
 const {connect}=await import('./wallets.js');
 const cfg={contract:'0x'+'56'.repeat(20),endpoints:{ETH:['https://alpha.invalid','https://beta.invalid'],SOL:['https://a.invalid','https://b.invalid']}};
 const root='a7'.repeat(64),address='0x'+'45'.repeat(20);
 const key=ed25519.getPublicKey(new Uint8Array(32).fill(42)),sol=base58.encode(key);
 const rpc={eth_chainId:'0x1',eth_getCode:'0x',getGenesisHash:GENESIS,isBlockhashValid:{value:false},getLatestBlockhash:{value:{blockhash:sol}}};
 globalThis.fetch=async (url,opts)=>{
  assert(url.hostname.endsWith('.invalid'));const {method}=JSON.parse(opts.body);
  assert(Object.hasOwn(rpc,method));return Response.json({id:1,jsonrpc:'2.0',result:rpc[method]});
 };
 let attempts=0;const submitted=()=>{attempts++};
 const eth=spec('ETH',root,address,cfg.contract);
 window.ethereum={request:async({method,params})=>{
  if(method==='eth_requestAccounts')return [address];
  if(method==='eth_chainId')return '0x1';
  assert.equal(method,'eth_sendTransaction');assert.deepEqual(params,[eth]);assert.equal(attempts,1);return 'eth-id';
 }};
 const wallet=await connect('ETH');
 await assert.rejects(wallet.send(eth,cfg,null,submitted),/bytecode/);assert.equal(attempts,0);
 rpc.eth_getCode=contract.runtime;
 assert.equal(await wallet.send(eth,cfg,null,submitted),'eth-id');
 const s=spec('SOL',root,sol),signature=new Uint8Array(64).fill(3);
 const chains=['solana:mainnet'];
 const extension={chains,features:{
  'standard:connect':{connect:async()=>({accounts:[{address:sol,chains}]})},
  'solana:signMessage':{signMessage:async input=>{assert.deepEqual(input.message,text('hello'));return [{signature}]}},
  'solana:signAndSendTransaction':{signAndSendTransaction:async input=>{
   assert.equal(attempts,2);assert.equal(input.chain,chains[0]);assert.deepEqual(input.transaction,memoTx(s,sol));return [{signature}];
  }}
 }};
 window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet',{detail:api=>api.register(extension)}));
 const sw=await connect('SOL');
 assert.equal(await sw.sign('hello'),base64.encode(signature));
 await assert.rejects(sw.send(s,cfg,null,submitted),/blockhash/);assert.equal(attempts,1);
 rpc.isBlockhashValid.value=true;
 assert.equal(await sw.send(s,cfg,null,submitted),base58.encode(signature));
 const account='bc1q-test-only';
 window.unisat={requestAccounts:async()=>[account],getAccounts:async()=>[account],
  signMessage:async(m,type)=>{assert.equal(type,'bip322-simple');return m},
  signPsbt:async(hex,opts)=>{assert.equal(hex,'unsigned');assert.equal(opts.toSignInputs[0].address,account);assert.equal(attempts,2);return 'signed'},
  pushPsbt:async hex=>{assert.equal(hex,'signed');assert.equal(attempts,3);return 'btc-id'}};
 const bw=await connect('BTC');
 assert.equal(await bw.sign('hello'),'hello');
 assert.equal(await bw.send(spec('BTC',root),cfg,{address:account,hex:'unsigned'},submitted),'btc-id');
});

test('sign-only adapter checks exact bytes, records the ID before RPC submission, rejects modified transactions',async t=>{
 const prev=globalThis.window,fetcher=globalThis.fetch;
 globalThis.window=new EventTarget();
 t.after(()=>{globalThis.fetch=fetcher;if(prev===undefined)delete globalThis.window;else globalThis.window=prev});
 const {connect,solWallets}=await import('./wallets.js');
 const seed=new Uint8Array(32).fill(55),address=base58.encode(ed25519.getPublicKey(seed)),chains=['solana:mainnet'];
 const s=spec('SOL','ac'.repeat(64),address),cfg={endpoints:{SOL:['https://a.invalid','https://b.invalid']}};
 let modify=true,id,sends=0;
 const w={features:{
  'standard:connect':{connect:async()=>({accounts:[{address,chains}]})},
  'solana:signTransaction':{signTransaction:async({transaction})=>{
   if(modify)transaction[transaction.length-1]^=1;
   transaction.set(ed25519.sign(transaction.subarray(65),seed),1);
   return [{signedTransaction:transaction}];
  }}
 }};
 solWallets.push(w);t.after(()=>solWallets.pop());
 const wallet=await connect('SOL',solWallets.length-1);
 globalThis.fetch=async (url,opts)=>{
  const {method,params}=JSON.parse(opts.body);
  if(method==='sendTransaction'){
   sends++;
   assert.equal(id,base58.encode(base64.decode(params[0]).slice(1,65)));
   return Response.json({id:1,jsonrpc:'2.0',result:id});
  }
  return Response.json({id:1,jsonrpc:'2.0',result:({getGenesisHash:GENESIS,getLatestBlockhash:{value:{blockhash:address}},isBlockhashValid:{value:true}})[method]});
 };
 await assert.rejects(wallet.send(s,cfg,null,()=>assert.fail()),/changed/);assert.equal(sends,0);
 modify=false;
 assert.equal(await wallet.send(s,cfg,null,x=>{id=x}),id);assert.equal(sends,1);
});
