import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {registryReady} from './configuration.mjs';
import {available,admission,recorded,queue,routeFor} from './ic.mjs';
import {sha} from '../codec.js';
export function submit(cfg,argument,method='admit'){
 assert(['admit','complete'].includes(method));
 registryReady(cfg);
 const windows=process.platform==='win32';
 const program=windows?'wsl.exe':'bash';
 const cwd=fileURLToPath(new URL('.',import.meta.url));
 const args=windows?['--cd',cwd,'--exec','bash']:[];
 // Fixed command, exact target principal, single Candid argument, selected CLI identity.
 execFileSync(program,[...args,'-lc','exec icp canister call "$1" "$2" "$3" -e ic','qr6',cfg.canisterId,method,argument],
  {cwd,encoding:'utf8',timeout:180000,windowsHide:true,stdio:['inherit','inherit','inherit']});
}
export async function fulfill(actor,cfg,q,events,paid,send){
 const arg='('+JSON.stringify(admission(q,events,paid))+')';
 const index=await actor.lookup(q.order);
 if(index==='0'){
  await available(actor,cfg,events);
  await send(cfg,arg);
 }else assert(/^[1-9]\d*$/.test(index),'Invalid lookup');
 return recorded(actor,cfg,q);
}
export async function finish(actor,cfg,q,evidence,send){
 const {pin}=await recorded(actor,cfg,q);
 assert.deepEqual(evidence.pin,pin);
 assert.equal(evidence.order,q.order);
 assert.equal(evidence.canisterId,cfg.canisterId);
 const assets=q.plan==='all'?['BTC','ETH','SOL']:[q.asset];
 assert.deepEqual(Object.keys(evidence.observations).sort(),assets);
 const digest=sha(JSON.stringify(['QR6/observations',cfg.canisterId,pin.registry,pin.number,pin.root,q.order,
  assets.map(a=>{const {id,block,height,time}=evidence.observations[a];return [a,id,block,height,time]})]));
 const current=(await queue(actor))[pin.number-1];
 if(current.digest==='-'){
  const body=[pin.number,q.order,pin.root,routeFor(q),digest].join('|');
  await send(cfg,'('+JSON.stringify(body)+')','complete');
 }
 const result=(await queue(actor))[pin.number-1];
 assert.equal(result.digest,digest,'Existing receipt differs');
 return result;
}
