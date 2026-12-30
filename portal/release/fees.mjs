import assert from 'node:assert/strict';
import {writer,validateOrder} from './suites.mjs';
import {solWallet} from '../local-ic/direct-solana.mjs';
import {canonical} from '../../v3/address.mjs';
import {keccak_256,hexOf,text} from '../codec.js';
export const assets=Object.freeze({BTC:8,ETH:18,SOL:9});
const integer=(v,min,max)=>assert(Number.isSafeInteger(v)&&v>=min&&v<=max,'Invalid price policy or timestamp');
export function policy(input){
 const {revision,singleChainCents,threeChainCents,additionalAddressCents,quoteSeconds,maxRateAgeSeconds,maxSpreadBps}=input;
 const p={revision,singleChainCents,threeChainCents,additionalAddressCents,quoteSeconds,maxRateAgeSeconds,maxSpreadBps};
 assert.deepEqual(input,p,'Unexpected pricing field');
 integer(revision,1,1e9);
 integer(singleChainCents,1,1000000);integer(threeChainCents,singleChainCents,1000000);
 integer(additionalAddressCents,0,1000000);integer(quoteSeconds,60,86400);
 integer(maxRateAgeSeconds,1,900);integer(maxSpreadBps,1,500);
 return p;
}
export function destination(asset,address){
 assert(Object.hasOwn(assets,asset)&&typeof address==='string');
 if(asset==='BTC'){
  assert(address.startsWith('bc1q')&&address===address.toLowerCase(),'Use Bitcoin mainnet P2WPKH');
  assert(!/^00140{40}$/.test(canonical({network:'bitcoin:mainnet',wallet:address}).wallet));
 }else if(asset==='SOL')solWallet(address);
 else{
  const lower=address.toLowerCase();
  canonical({network:'eip155:1',wallet:lower});
  const mask=hexOf(keccak_256(text(lower.slice(2))));
  const expected='0x'+[...lower.slice(2)].map((x,i)=>parseInt(mask[i],16)>=8?x.toUpperCase():x).join('');
  assert(address===expected,'Use a checksummed Ethereum address');
 }
 return address;
}
function scaled(s){
 assert(typeof s==='string'&&/^(0|[1-9][0-9]{0,9})(\.[0-9]{1,12})?$/.test(s),'Expected a decimal market price');
 const [whole,part='']=s.split('.');
 return BigInt(whole+part.padEnd(12,'0'));
}
export function quote({suite,events,asset,plan,treasury,prices,rates,issued,registry}){
 const engine=writer(suite),order=validateOrder(suite,events);
 assert(/^qr6-[a-z0-9-]{3,60}$/.test(registry));
 assert(plan==='single'||plan==='all');
 destination(asset,treasury);
 const p=policy(prices);
 integer(issued,1,1e11);
 const cents=(plan==='all'?p.threeChainCents:p.singleChainCents)+p.additionalAddressCents*(events.length-1);
 assert(Array.isArray(rates)&&rates.length===2);
 const feed=rates.map(({source,usd,at,symbol},i)=>{
  assert(source===['coinbase','kraken'][i]&&symbol===asset,'Incorrect rate sources');
  integer(at,Math.max(1,issued-p.maxRateAgeSeconds),issued);
  assert(scaled(usd)>0n,'Zero rate');
  return {source,usd,at,symbol};
 });
 const [lo,hi]=feed.map(x=>scaled(x.usd)).sort((a,b)=>a<b?-1:a>b?1:0);
 assert((hi-lo)*10000n<=lo*BigInt(p.maxSpreadBps),'Rate sources disagree');
 const denom=(hi+lo)*100n;
 const value=(BigInt(cents)*2n*10n**BigInt(assets[asset]+12)+denom-1n)/denom;
 if(asset==='BTC')assert(value>=546n,'Amount too small for BTC');
 assert(value>0n&&value<2n**64n);
 const terms={suite,registry,order,plan,asset,treasury,units:String(value),cents,issued,expires:issued+p.quoteSeconds,prices:p,rates:feed};
 return {...terms,id:engine.hash(JSON.stringify(['QRecovery/quote/1',terms]))};
}
export function validateQuote(q,events){assert.deepEqual(q,quote({...q,events}),'Altered invoice');return q}
export async function liveRates(asset,fetcher=fetch){
 assert(Object.hasOwn(assets,asset));
 async function read(url){
  const r=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(8000),headers:{'User-Agent':'Nice/0.6'}});
  assert(r.ok,'Market data unavailable');return r.json();
 }
 const [cb,kr]=await Promise.all([read('https://api.exchange.coinbase.com/products/'+asset+'-USD/ticker'),
 read('https://api.kraken.com/0/public/Trades?pair='+(asset==='BTC'?'XBT':asset)+'USD&count=1')]);
 assert(kr.error.length===0);
 const rows=Object.values(kr.result).filter(Array.isArray);
 assert(rows.length===1);
 const [usd,,ts]=rows[0].at(-1);
 return [{source:'coinbase',usd:cb.price,at:Math.floor(Date.parse(cb.time)/1000),symbol:asset},
 {source:'kraken',usd,at:Math.floor(ts),symbol:asset}];
}
