import {Principal} from '@icp-sdk/core/principal';
import {sha256,text,hexOf,base64,requireOk as ok} from '../codec.js';
import {receiptICP,verifyICP} from './ic.js';

export const isReceipt=s=>typeof s==='string'&&s.startsWith('ic1.');
export function authorization(wallet,message){
 const raw=Principal.fromText(wallet).toUint8Array();
 ok(raw.length===29&&raw[28]===2,'Expected the ICP principal shown in your wallet.');
 return hexOf(raw)+hexOf(sha256(text(message)));
}
export function command(target,name,wallet,message){
 ok(target&&Principal.fromText(target).toText()===target&&['nice-nns','nice-oisy'].includes(name));
 return 'icp canister call '+target+' authorize \'("'+authorization(wallet,message)+'")\' -n ic --identity '+name;
}
export async function fetchAuthorization(target,wallet,message,id){
 const e=await receiptICP(target,authorization(wallet,message),id,true);
 return 'ic1.'+base64.encode(text(JSON.stringify(e)));
}
export async function validateAuthorization(target,wallet,message,sig){
 ok(target,'No trusted ICP log configured in this verifier.');
 ok(isReceipt(sig)&&sig.length<=65536,'Invalid ICP authorization receipt.');
 const e=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(base64.decode(sig.slice(4))));
 await verifyICP(target,authorization(wallet,message),e,false,true);
}
const checked=new Set();
const key=(wallet,m,s)=>authorization(wallet,m)+hexOf(sha256(text(s)));
export async function prepareAuthorization(wallet,m,s){
 if(!isReceipt(s))return;
 await validateAuthorization(typeof __NICE_LOG__==='string'?__NICE_LOG__:'',wallet,m,s);
 if(checked.size>=16)checked.delete(checked.values().next().value);
 checked.add(key(wallet,m,s));
}
export function requireAuthorization(wallet,m,s){
 ok(isReceipt(s)&&s.length<=65536&&checked.has(key(wallet,m,s)),'Verify the ICP certificate against the configured log before use.');
 return s;
}

export function parseReceipt(value){
 const match=/^(?:([a-f0-9]{24})|\(\s*"([a-f0-9]{24})"\s*,?\s*\))$/.exec(value.trim());
 ok(match,'Paste the ICP receipt ID from the authorize reply.');
 return match[1]||match[2];
}
