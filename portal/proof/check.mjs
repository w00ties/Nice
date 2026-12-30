import {Actor,HttpAgent,CanisterStatus} from '@icp-sdk/core/agent';
import {Principal} from '@icp-sdk/core/principal';
import {IDL} from '@icp-sdk/core/candid';
import {hexOf,sha} from '../codec.js';
import {verifyICP,receiptICP} from '../app/ic.js';

export const site='hy6rz-3qaaa-aaaae-qkxeq-cai', log='grtpc-iyaaa-aaaaa-qh5aq-cai';
export const owner='l5tip-gixqe-nx6bo-alygr-oxm27-uzn7k-fksej-3flmv-zs7t3-qfg4z-pqe';
export class Mismatch extends Error {}
function need(b,msg){if(!b)throw new Mismatch(msg)}
export function digest(s){
 need(typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)&&!/^0+$/.test(s),'Missing or invalid fingerprint');
 return s;
}
export function verifierId(id){
 need(typeof id==='string'&&id.endsWith('-cai')&&Principal.fromText(id).toText()===id&&id!==site&&id!==log,'Invalid checker ID');
 return id;
}
export function root(m){
 need(m.format==='Nice.Web.1'&&m.site===site&&m.log===log&&m.owner===owner&&m.release===1&&m.previous===null,'Unexpected initial release');
 return sha(JSON.stringify([m.format,m.release,m.previous,m.site,m.log,m.owner,verifierId(m.checker),digest(m.module),digest(m.state),digest(m.html),digest(m.headers)]));
}
export async function agent(){return HttpAgent.create({host:'https://icp-api.io',shouldFetchRootKey:false,retryTimes:1})}
export async function identity(a,id){
 const cert=await CanisterStatus.request({agent:a,canisterId:Principal.fromText(id),paths:['module_hash','controllers']});
 const mod=cert.get('module_hash'),controllers=cert.get('controllers');
 if(!mod||!Array.isArray(controllers))throw Error('ICP identity proof unavailable');
 return {module:digest(mod),controllers:controllers.map(String)};
}
export async function state(a,id){
 // Consensus-backed update. The method only reads the cached asset digest.
 const api=Actor.createActor(()=>IDL.Service({state_hash:IDL.Func([],[IDL.Vec(IDL.Nat8)],[])}),{agent:a,canisterId:Principal.fromText(id)});
 const h=hexOf(await api.state_hash());
 if(/^0+$/.test(h))throw Error('Sync incomplete or no state hash yet');
 return digest(h);
}
export function compare(m,info){
 need(info.module===m.module,'Website canister code changed');
 need(info.controllers.length===1&&info.controllers[0]===owner,'Website controllers changed');
}
export async function inspect(r,expected,show=()=>{},io={agent,identity,state,receiptICP,verifyICP}){
 const m=r.manifest,h=root(m);
 need(h===expected&&h===r.root,'Release fingerprint differs from pin');
 const when=await io.verifyICP(log,h,r.receipt,false);
 show('Archived ICP certificate',when);
 const fresh=await io.receiptICP(log,h,r.receipt.id);
 show('Current log inclusion',await io.verifyICP(log,h,fresh,true));
 const a=await io.agent();
 const before=await io.identity(a,site);
 show('Live website module',before.module);
 show('Live controllers',before.controllers.join(', ')||'None');
 compare(m,before);
 const actual=await io.state(a,site);
 show('Live asset state',actual);
 need(actual===m.state,'Live assets differ from this release');
 compare(m,await io.identity(a,site));
 return when;
}
