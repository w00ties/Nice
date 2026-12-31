import {pathCheck} from './network.js';
import {isReceipt,prepareAuthorization} from './delegated.js';
import {slh_dsa_shake_256s as slh} from '@noble/post-quantum/slh-dsa.js';
import {sha512} from '@noble/hashes/sha2.js';
import {hkdf} from '@noble/hashes/hkdf.js';
import {scryptAsync} from '@noble/hashes/scrypt.js';
import {canonical,prepare,message,finish,verifyRow,encrypt} from '../client.js';
import {LIVE,LIVE_FORMAT,journal,pinParts} from '../journal.js';
import {cat,bytes,text,hexOf,unhex,sha,H,base64,base58,requireOk as ok} from '../codec.js';
const j=journal(sha,LIVE);
export const net={ICP:'icp:mainnet',BTC:'bitcoin:mainnet',ETH:'eip155:1',SOL:'solana:mainnet-beta'};
export function plan(events){
 ok(Array.isArray(events)&&events.every(e=>e.op==='register'),'Expected initial declarations');
 const id=j.order(events),registry='nice-'+id.slice(0,56);
 const root=j.batch(registry,1,j.genesis(registry),[events]);
 return {archive:{registry,mode:LIVE,format:LIVE_FORMAT,blocks:[{orders:[events],root}]},pin:{registry,mode:LIVE,number:1,root}};
}
export function inspect(file){
 const events=file.archive.blocks[0].orders[0];
 const p=plan(events);
 ok(file.archive.blocks.length===1&&file.archive.blocks[0].orders.length===1&&file.archive.blocks[0].root===p.pin.root&&file.archive.format===LIVE_FORMAT&&file.archive.mode===LIVE&&file.archive.registry===p.pin.registry);
 ok(JSON.stringify(pinParts(p.pin))===JSON.stringify(pinParts(file.pin)),'Checkpoint mismatch');
 return p;
}
export function makeChallenge(pin,network,address){
 pinParts(pin);
 return {format:'QR4-challenge',...canonical(network,address,true),pin,nonce:hexOf(crypto.getRandomValues(new Uint8Array(32)))};
}
async function decrypt(box,password){
 const {type,format,salt,iv,tag,data}=box;
 ok(type==='backup'&&format==='QR4-box'&&salt.length===64&&iv.length===24&&tag.length===32&&data.length<1500000);
 const key=await scryptAsync(text(password),unhex(salt),{N:131072,r:8,p:1,dkLen:32,maxmem:192*1024*1024});
 try{
  const k=await crypto.subtle.importKey('raw',key,'AES-GCM',false,['decrypt']);
  const out=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(iv),additionalData:text(JSON.stringify([format,type]))},k,cat(base64.decode(data),unhex(tag))));
  try{return JSON.parse(new TextDecoder().decode(out))}finally{out.fill(0)}
 }catch{throw Error('Unable to unlock the backup. Check your password and file.')}finally{key.fill(0)}
}
function claim(file,c,p){
 const {pin,archive}=inspect(file);
 ok(c.format==='QR4-challenge'&&/^[a-f0-9]{64}$/.test(c.nonce)&&JSON.stringify(pinParts(c.pin))===JSON.stringify(pinParts(pin)),'Wrong challenge or checkpoint');
 ok(canonical(c.network,c.wallet,true).wallet===c.wallet);
 const e=archive.blocks[0].orders[0].find(x=>x.id===p.id);
 ok(e&&p.openings.length===1,'Declaration missing');
 const {sig,salt}=p.openings[0],row={...c,...e};
 ok(/^[a-f0-9]{128}$/.test(salt)&&verifyRow(row,sig)===sig&&H('hidden',salt,message(row),sig)===e.seal,'Wallet authorization mismatch');
 const head=H('event',H('register',e.id,e.pk,e.stop,e.seal),'');
 return {pk:e.pk,digest:unhex(H('claim',...pinParts(pin),c.nonce,c.network,c.wallet,e.id,head))};
}
async function precheck(file,c,p){
 const s=p?.openings?.[0]?.sig;
 if(c?.network!=='icp:mainnet'||!isReceipt(s))return;
 const entry=inspect(file).archive.blocks[0].orders[0].find(x=>x.id===p.id);
 ok(entry,'Declaration missing');
 await prepareAuthorization(c.wallet,message({...c,...entry}),s);
}
const options={context:text('QRecovery/4')};
export function verify(file,c,response){
 const {pk,digest}=claim(file,c,response);
 ok(response.format==='QR4-response'&&slh.verify(base64.decode(response.signature),digest,base64.decode(pk).slice(18),options),'Invalid recovery signature');
 return true;
}
export async function verifyPrivate(file,c,p){await precheck(file,c,p);return verify(file,c,p)}
export async function prove(file,c,password){
 return signClaim(file,c,password,options);
}
async function signClaim(file,c,password,context){
 const backup=await decrypt(file.box,password);
 const r=backup.rows.find(x=>x.network===c.network&&x.wallet===c.wallet);
 ok(r&&r.index>=0&&r.index<8&&Number.isInteger(r.index),'Address is absent from backup');
 await precheck(file,c,r);
 const {pk,digest}=claim(file,c,r);
 const buf=hkdf(sha512,unhex(r.seed),text('QRecovery/v3/child'),cat(bytes(0,0,0,r.index),text(JSON.stringify([r.network,r.wallet]))),160);
 const key=slh.keygen(buf.slice(0,96));buf.fill(0);
 try{
  ok(hexOf(key.publicKey)===hexOf(base64.decode(pk).slice(18)));
  const p={format:'QR4-response',id:r.id,openings:r.openings,signature:base64.encode(slh.sign(digest,key.secretKey,context))};
  if(context===options)verify(file,c,p);return p;
 }finally{key.secretKey.fill(0)}
}
// Public claims have a separate signing context and cannot reuse private challenge responses.
const publicOptions={context:text('Nice/public-claim/v1')};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const str=x=>{ok(typeof x==='string'&&x.length<=65536,'Expected text');return x};
export function statement(network,address,replacement,cutoff){
 ok(Object.values(net).includes(network),'Unsupported claim network');
 const {wallet}=canonical(network,str(address),true);
 ok(Number.isSafeInteger(cutoff)&&cutoff>0&&cutoff<=Math.floor(Date.now()/1000),'Invalid migration cutoff');
 const next=replacement===''?'':canonical(network,str(replacement),true).wallet;
 ok(next!==wallet,'Choose a different replacement address');
 return {network,wallet,replacement:next,cutoff};
}
function receipt(e,root){
 if(e.record){
  const {path:{leaf,count,index,siblings},root:parent}=e.record;
  const record={root:str(parent),path:{leaf:str(leaf),index,count,siblings:siblings.map(str)}};
  ok(Number.isInteger(count)&&Number.isInteger(index)&&!e.evidence.record);
  return {record,evidence:receipt(e.evidence,pathCheck(root,record))};
 }
 ok(e.root===root,'Evidence is for another registration');
 if(e.format==='Nice-ICP-1'){
  const {format,canisterId,id,path,certificate}=e;
  ok(/^[a-z0-9-]{5,64}$/.test(canisterId)&&/^[0-9a-f]{24}$/.test(id)&&typeof path==='string'&&(path.length===1152||path.length===2048)&&/^[0-9a-f]+$/.test(path)&&base64.decode(certificate).length>0,'Invalid ICP evidence');
  return {format,root,canisterId:str(canisterId),id:str(id),path:str(path),certificate:str(certificate)};
 }
 const {asset,id,block}=e.observation;
 ok(Object.hasOwn(net,asset)&&asset!=='ICP'&&typeof asset==='string');
 const out={root,observation:{asset,id:str(id),block:str(block)}};
 if(asset==='ETH'){ok([id,block].every(h=>/^0x[0-9a-f]{64}$/.test(h)),'Invalid Ethereum reference');canonical(net.ETH,str(e.spec.from),true);out.spec={from:e.spec.from}}
 else if(asset==='SOL'){ok(base58.decode(id).length===64&&base58.decode(block).length===32&&base58.decode(str(e.spec.signer)).length===32,'Invalid Solana reference');out.spec={signer:e.spec.signer}}
 else{
  const {stripped,header,index,branch}=e.bitcoinProof;
  ok(Number.isSafeInteger(index)&&index>=0&&Array.isArray(branch)&&branch.length<=24);
  ok([id,block,...branch].every(h=>/^[0-9a-f]{64}$/.test(h))&&/^[0-9a-f]{160}$/.test(header)&&/^[0-9a-f]+$/.test(stripped),'Invalid transaction proof');
  out.bitcoinProof={stripped:str(stripped),header:str(header),index,branch:branch.map(str)};
 }
 return out;
}
function intent(file,s,e){
 const {network,wallet,replacement,cutoff}=statement(s.network,s.wallet,s.replacement,s.cutoff);
 const events=inspect(file).archive.blocks[0].orders[0].map(({op,id,pk,stop,seal})=>({op,id,pk,stop,seal}));
 const record=plan(events);
 const body={format:'Nice-public-claim-1',network,wallet,replacement,cutoff,record,evidence:receipt(e,record.pin.root)};
 const challenge={format:'QR4-challenge',network,wallet,pin:record.pin,nonce:H('Nice/public-claim/v1',JSON.stringify(body)).slice(0,64)};
 return {body,challenge};
}
export async function verifyPublic(bundle){
 const {body,challenge}=intent(bundle.record,bundle,bundle.evidence);
 const {id,openings,signature}=bundle.proof;
 const proof={id:str(id),openings:[{sig:str(openings[0].sig),salt:str(openings[0].salt)}],signature:str(signature)};
 ok(same(bundle,{...body,proof}),'Unexpected public fields or noncanonical claim');
 await precheck(body.record,challenge,proof);
 const {pk,digest}=claim(body.record,challenge,proof);
 ok(slh.verify(base64.decode(signature),digest,base64.decode(pk).slice(18),publicOptions),'Invalid public recovery signature');
 return true;
}
export async function publicClaim(file,password,s,e){
 const {body,challenge}=intent(file,s,e);
 const response=await signClaim(file,challenge,password,publicOptions);
 const {sig,salt}=response.openings[0];
 const bundle={...body,proof:{id:response.id,openings:[{sig,salt}],signature:response.signature}};
 await verifyPublic(bundle);
 return bundle;
}
let draft;
export async function work({op,wallets,signatures,password,file,challenge,response}){
 switch(op){
  case 'prepare':
   draft=prepare(wallets,true).rows;
   return draft.map(r=>message(r));
  case 'seal':{
   ok(draft&&signatures.length===draft.length);
   for(const [i,r] of draft.entries())if(r.network==='icp:mainnet')await prepareAuthorization(r.wallet,message(r),signatures[i].trim());
   const {events,backup}=finish(draft,signatures);
   const box=await encrypt(backup,password);
   const check=await decrypt(box,password);
   ok(JSON.stringify(backup)===JSON.stringify(check),'Backup verification failed');
   draft=undefined;
   return {format:'Nice-backup-1',...plan(events),box};
  }
  case 'public-claim':return publicClaim(file,password,challenge,response);
  case 'check-public':return verifyPublic(file);
  case 'prove':return prove(file,challenge,password);
  case 'verify':await precheck(file,challenge,response);return verify(file,challenge,response);
  default:throw Error('Unknown operation');
 }
}
