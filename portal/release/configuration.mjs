import assert from 'node:assert/strict';
import {Principal} from '@icp-sdk/core/principal';
import {assets,destination} from './fees.mjs';
import {providers} from './settlement.mjs';

export function registryReady(cfg){
 const id=Principal.fromText(cfg.canisterId);
 assert(id.toText()===cfg.canisterId&&id.toUint8Array().length===10,'Invalid canister ID');
}
export function routes(cfg,asset,plan){
 assert(Object.hasOwn(assets,asset)&&['single','all'].includes(plan),'Expected BTC, ETH or SOL and single or all');
 registryReady(cfg);
 assert(cfg.treasury?.[asset],'Receiving disabled for '+asset);
 const treasury=destination(asset,cfg.treasury[asset]);
 const publishers={};
 for(const a of plan==='all'?Object.keys(assets):[asset]){
  providers(a,cfg.endpoints[a]);
  if(a!=='BTC')publishers[a]=destination(a,cfg.publishers[a]);
 }
 return {treasury,publishers};
}
export function rotate(cfg,a,address){
 assert(Object.hasOwn(assets,a),'Expected BTC, ETH or SOL');
 const next=address==='off'?'':destination(a,address);
 return {...cfg,treasury:{...cfg.treasury,[a]:next}};
}
export function readiness(cfg){
 const lines=[];
 for(const a of Object.keys(assets)){
  for(const plan of ['single','all']){
   try{routes(cfg,a,plan);lines.push([a,plan,true])}catch{lines.push([a,plan,false])}
  }
 }
 return lines;
}
