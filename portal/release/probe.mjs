import assert from 'node:assert/strict';
import {providers} from './settlement.mjs';
import {assets,liveRates,quote} from './fees.mjs';
import {routes} from './configuration.mjs';
import {history,connect} from './ic.mjs';
export async function probe(asset,clients){
 assert.equal(clients.length,2);
 const tips=await Promise.all(clients.map(async call=>{
  if(asset==='BTC'){
   assert.equal(await call('/block-height/0'),'000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f');
   return Number(await call('/blocks/tip/height'));
  }
  if(asset==='ETH'){
   assert.equal(await call('eth_chainId',[]),'0x1');
   return Number((await call('eth_getBlockByNumber',['finalized',false])).number);
  }
  assert.equal(asset,'SOL');
  assert.equal(await call('getGenesisHash',[]),'5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d');
  return Number(await call('getSlot',[{commitment:'finalized'}]));
 }));
 assert(tips.every(n=>Number.isSafeInteger(n)&&n>0));
 assert(Math.abs(tips[0]-tips[1])<={BTC:2,ETH:64,SOL:120}[asset],'Provider heights disagree');
 return Math.min(...tips);
}
export async function probeRoutes(cfg,prices,events){
 const actor=await connect(cfg);
 const {pin}=await history(actor,cfg);
 console.log('Registry height',pin.number);
 assert(pin.number<128,'Registry is full');
 const available=new Set(),paid=new Set();
 for(const a of Object.keys(assets)){
  if(!cfg.treasury[a])continue;
  routes(cfg,a,'single');paid.add(a);available.add(a);
  try{routes(cfg,a,'all');for(const k of Object.keys(assets))available.add(k)}catch{}
 }
 assert(available.size,'No configured payment route');
 for(const a of available){
  const tip=await probe(a,providers(a,cfg.endpoints[a]));
  console.log(a,'two mainnet providers responded. Lower height or slot',tip);
 }
 for(const asset of paid){
  const rates=await liveRates(asset);
  quote({...cfg,prices,events,asset,treasury:cfg.treasury[asset],plan:'single',rates,issued:Math.floor(Date.now()/1000)});
  console.log(asset,'price feed checks passed');
 }
 console.log('No transaction signed or sent. Wallet control and funds require separate checks.');
}
