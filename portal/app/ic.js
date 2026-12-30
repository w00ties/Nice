import {Actor,HttpAgent,Certificate,IC_ROOT_KEY,lookupResultToBuffer} from '@icp-sdk/core/agent';
import {IDL} from '@icp-sdk/core/candid';
import {Principal} from '@icp-sdk/core/principal';
import {cat,sha256,bytes,hexOf,unhex,text,base64,requireOk as ok} from '../codec.js';
const blob=IDL.Vec(IDL.Nat8);
const service=()=>IDL.Service({publish:IDL.Func([blob],[blob],[]),witness:IDL.Func([blob],[blob],['query'])});
export function fold(root,id,path,auth=false){
 ok((auth?/^[0-9a-f]{122}$/:/^[0-9a-f]{128}$/).test(root)&&/^[0-9a-f]{24}$/.test(id)&&[576,1024].includes(path.length),'Invalid ICP witness');
 const raw=unhex(id),v=new DataView(raw.buffer,raw.byteOffset);
 let n=v.getUint32(0,true),hash=sha256(cat(text(auth?'Nice/ICP/auth/1':'Nice/ICP/1'),raw,unhex(root)));
 ok(path.length===1024||n<262144);
 for(let j=0;j<path.length;j+=32){
  const p=path.slice(j,j+32);
  hash=sha256(n&1?cat(bytes(1),p,hash):cat(bytes(1),hash,p));n>>=1;
 }
 return hexOf(hash);
}
// The evidence envelope and receipt ID stay unchanged. Only the sibling
// count changes when the log switches from one tree to the forest.
export function splitWitness(raw){
 const extended=hexOf(raw.slice(576,582))==='4e4943453332';
 const end=extended?1030:576;
 ok(raw.length>end,'Truncated ICP witness');
 const path=extended?cat(raw.slice(0,576),raw.slice(582,end)):raw.slice(0,end);
 return {path:hexOf(path),certificate:base64.encode(raw.slice(end))};
}
async function actor(canisterId){
 return Actor.createActor(service,{agent:await HttpAgent.create({host:'https://icp-api.io',retryTimes:0}),canisterId});
}
export async function anchorICP(canisterId,root){
 ok(canisterId&&/^[0-9a-f]{128}$/.test(root));
 return hexOf(await (await actor(canisterId)).publish(unhex(root)));
}
export async function receiptICP(canisterId,root,id,auth=false){
 ok(canisterId&&/^[0-9a-f]{24}$/.test(id),'Enter the ICP receipt ID.');
 const raw=await (await actor(canisterId)).witness(unhex(id.slice(0,8)));
 const e={format:auth?'Nice-ICP-Auth-1':'Nice-ICP-1',root,canisterId,id,...splitWitness(raw)};
 await verifyICP(canisterId,root,e,true,auth);return e;
}
export async function verifyICP(expected,root,e,fresh=false,auth=false){
 ok(expected&&expected===e.canisterId&&e.format===(auth?'Nice-ICP-Auth-1':'Nice-ICP-1')&&e.root===root,'Unexpected ICP registry or root');
 const canisterId=Principal.fromText(expected);
 // Archived certificates prove a historical state only. Fresh reads enforce SDK time limits.
 const cert=await Certificate.create({certificate:base64.decode(e.certificate),rootKey:unhex(IC_ROOT_KEY),principal:{canisterId},disableTimeVerification:!fresh});
 const value=lookupResultToBuffer(cert.lookup_path(['canister',canisterId.toUint8Array(),'certified_data']));
 ok(value&&hexOf(value)===fold(root,e.id,unhex(e.path),auth),'ICP certificate does not cover this commitment.');
 const time=lookupResultToBuffer(cert.lookup_path(['time']));
 ok(time&&time.length>0&&time.length<=10);
 let ns=0n;
 for(let i=time.length-1;i>=0;i--)ns=ns*128n+BigInt(time[i]&127);
 ok(ns>=new DataView(unhex(e.id).buffer).getBigUint64(4,true),'ICP receipt time mismatch');
 return new Date(Number(ns/1000000n)).toISOString();
}
