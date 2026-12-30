import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync,readdirSync,existsSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assets,destination,policy,validateQuote} from './fees.mjs';
import {providers} from './settlement.mjs';
import {readiness,registryReady} from './configuration.mjs';
import {connect,queue,history,moduleHash} from './ic.mjs';
import {writer} from './suites.mjs';

const dir=fileURLToPath(new URL('.',import.meta.url));
const priv=join(dir,'private'),settings=join(priv,'settings.json'),pricing=join(dir,'pricing.json');
const json=p=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const hash=x=>createHash('sha256').update(x).digest('hex');
const fields=Object.keys(assets);
export function summary(cfg,prices){
 writer(cfg.suite);policy(prices);
 const {canisterId,registry,suite,treasury,publishers,endpoints}=cfg;
 const configured=Object.fromEntries(fields.map(a=>{
  try{providers(a,endpoints[a]);return [a,true]}catch{return [a,false]}
 }));
 return {canisterId,registry,suite,treasury,publishers,configured,prices,routes:readiness(cfg),revision:hash(JSON.stringify([cfg,prices]))};
}
export function applyChange(cfg,prices,body){
 assert.equal(summary(cfg,prices).revision,body.revision,'Settings changed. Refresh before saving.');
 if(body.action==='prices'){
  const {singleChainCents,threeChainCents,additionalAddressCents}=body;
  return {prices:policy({...prices,revision:prices.revision+1,singleChainCents,threeChainCents,additionalAddressCents})};
 }
 if(body.action==='registry'){
  const next={...cfg,canisterId:body.id};
  assert(!cfg.canisterId,'An existing registry cannot be replaced here');
  registryReady(next);return {cfg:next};
 }
 assert(body.action==='chain'&&fields.includes(body.asset));
 const a=body.asset,next=structuredClone(cfg);
 assert(typeof body.address==='string'&&typeof body.publisher==='string');
 next.treasury[a]=body.address?destination(a,body.address):'';
 if(a!=='BTC')next.publishers[a]=body.publisher?destination(a,body.publisher):'';
 if(body.urls!==undefined){
  assert(Array.isArray(body.urls)&&body.urls.every(s=>typeof s==='string'&&s.length<2048));
  providers(a,body.urls);
  next.endpoints[a]=body.urls;
 }
 return {cfg:next};
}
export function inventory(){
 const cfg=json(settings),prices=json(pricing);
 const defaults=json(join(dir,'settings.example.json'));
 assert.equal(cfg.registry,defaults.registry);
 const binary=readFileSync(join(dir,'registry.wasm'));
 const yaml=readFileSync(join(dir,'icp.yaml'),'utf8');
 const intact=WebAssembly.validate(binary)&&hash(binary)===moduleHash&&yaml.includes('sha256: '+moduleHash)&&yaml.includes(cfg.registry);
 const jobs=[];
 for(const d of readdirSync(priv,{withFileTypes:true})){
  if(!d.isDirectory()||!/^[a-z][a-z0-9-]{0,39}$/.test(d.name))continue;
  const path=f=>join(priv,d.name,f+'.json');
  if(!existsSync(path('ticket')))continue;
  try{
   const {q,events,canisterId}=json(path('ticket'));validateQuote(q,events);
   assert(canisterId===cfg.canisterId);
   const status=['attestation','evidence','receipt','paid','invoice'].find(k=>existsSync(path(k)))||'incomplete';
   jobs.push({name:d.name,asset:q.asset,plan:q.plan,issued:q.issued,cents:q.cents,order:q.order,
    status:status==='invoice'&&Date.now()>q.expires*1000?'expired':status});
  }catch{jobs.push({name:d.name,status:'review'})}
 }
 return {...summary(cfg,prices),jobs:jobs.sort((a,b)=>(b.issued||0)-(a.issued||0)),intact,moduleHash};
}
export function change(body){
 const cfg=json(settings),prices=json(pricing);
 const result=applyChange(cfg,prices,body);
 const target=result.cfg?settings:pricing;
 const tmp=target+'.'+randomBytes(8).toString('hex')+'.tmp';
 writeFileSync(tmp,JSON.stringify(result.cfg??result.prices,null,2)+'\n',{flag:'wx',mode:0o600,flush:true});
 assert.deepEqual(json(settings),cfg);assert.deepEqual(json(pricing),prices);
 renameSync(tmp,target);
 return inventory();
}
export async function remote(){
 const cfg=json(settings);registryReady(cfg);
 const actor=await connect(cfg);
 const {pin}=await history(actor,cfg);
 const entries=await queue(actor);
 assert.equal(entries.length,pin.number);
 return {height:pin.number,root:pin.root,entries};
}
