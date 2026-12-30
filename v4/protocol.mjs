import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import { randomBytes, createHash, sign, verify, generateKeyPairSync, createPrivateKey,
  createCipheriv,createDecipheriv,scryptSync } from 'node:crypto';
import { bytes,check,pathFor } from '../v2/batch.mjs';
import { base64,verifyAnchor,double } from '../v2/bitcoin.mjs';
import { checkWalletSignature } from '../v2/control.mjs';
import { canonical as oldCanonical } from '../v3/address.mjs';
import {extra,extraWallet,extraSignature} from '../portal/extra.js';
const canonical=x=>extra(x.network)?extraWallet(x.network,x.wallet):oldCanonical(x);
import { orderCommitment } from '../v3/multi.mjs';
import { decodePublic,derive } from '../v3/keys.mjs';
import {journal,readJournal,pinParts,FORMAT,MODE,LIVE,LIVE_FORMAT} from '../portal/journal.js';

export const random=(n=64)=>randomBytes(n).toString('hex');
const json=xs=>JSON.stringify(xs);
const hash=(name,...xs)=>createHash('sha3-512').update(json(['QR4',name,...xs])).digest('hex');
const algorithm='slh-dsa-shake-256s';
const context=Buffer.from('QRecovery/4');
const spki=key=>key.export({format:'der',type:'spki'}).toString('base64');
const signWith=(key,m)=>sign(null,bytes(m,64),{key,context}).toString('base64');
function authenticate(pk,m,s){
  const sig=base64(s,29792);
  check(sig.length===29792 && verify(null,bytes(m,64),{key:decodePublic(pk),context},sig),'Invalid post-quantum signature');
}
function exact(o,keys){
  check(o && typeof o==='object' && !Array.isArray(o) &&
    Object.keys(o).sort().join(' ')===keys.split(' ').sort().join(' '),'Unexpected record fields');
}
function list(a,max=128){check(Array.isArray(a) && a.length>0 && a.length<=max,'Invalid list size');}
function normalized(x){
  const v=canonical(x);
  check(x.wallet===v.wallet && x.network===v.network,'Use canonical address');return v;
}
function kid(pk,stop){return hash('id',pk,stop);}
function digest(e){
  if(e.op==='register'){
    exact(e,'op id pk stop seal');
    check(e.id===kid(e.pk,e.stop) && e.pk!==e.stop,'Mismatched registration');
    decodePublic(e.pk);decodePublic(e.stop);bytes(e.seal,64);
    return hash('register',e.id,e.pk,e.stop,e.seal);
  }
  bytes(e.id,64);
  if(e.op==='rotate'){
    exact(e,'op id pk prior seal auth');
    bytes(e.prior,64);decodePublic(e.pk);bytes(e.seal,64);
    return hash('rotate',e.id,e.prior,e.pk,e.seal);
  }
  exact(e,'op id by auth');
  check(e.op==='revoke' && ['active','emergency'].includes(e.by),'Unknown operation');
  return hash('revoke',e.id,e.by);
}
function eventHash(e){return hash('event',digest(e),e.auth??'');}
export function quoteInput(events){
  list(events);
  return {count:events.length,root:hash('order',events.map(eventHash))};
}
function apply(map,e){
  const d=digest(e),old=map.get(e.id);
  if(e.op==='register'){
    check(!old,'Duplicate registration ID');
    map.set(e.id,{pk:e.pk,stop:e.stop,head:eventHash(e),revoked:false,history:[e]});
    return;
  }
  check(old && !old.revoked,'Missing or revoked credential');
  if(e.op==='rotate'){
    check(e.prior===old.head && e.pk!==old.stop && !old.history.some(x=>x.pk===e.pk),'Stale or repeated rotation');
    authenticate(old.pk,d,e.auth);
    old.pk=e.pk;
  }else{
    authenticate(e.by==='active'?old.pk:old.stop,d,e.auth);
    old.revoked=true;
  }
  old.head=eventHash(e);old.history.push(e);
}
function statusRoot(map){
  let row=[...map.keys()].sort().map(id=>{
    const x=map.get(id);
    return hash('status',id,x.pk,x.stop,x.head,x.revoked);
  });
  while(row.length>1){
    const next=[];
    for(let i=0;i<row.length;i+=2)next.push(hash('pair',row[i],row[i+1]??row[i]));
    row=next;
  }
  return hash('map',map.size,row[0]);
}
function step(map,prev,mode,number,batch,orders){
  list(orders);
  check(Number.isInteger(batch) && batch>=0 && batch<128,'Bad registry batch');
  const leaves=orders.map(es=>orderCommitment(quoteInput(es)));
  const registryRoot=pathFor(batch,leaves,0).root;
  for(const es of orders)for(const e of es)apply(map,e);
  check(map.size<=4096,'Pilot registry limit reached');
  const state=statusRoot(map);
  const root=hash('checkpoint',mode,number,prev,registryRoot,state);
  return {root,state,registryRoot};
}
export function empty(mode='simulation'){
  check(['simulation','regtest'].includes(mode));
  return {format:'QR4-history',mode,blocks:[]};
}
function pinArray(pin){
  if([MODE,LIVE].includes(pin?.mode))return pinParts(pin);
  exact(pin,'mode number blockHash root');
  bytes(pin.blockHash,32);bytes(pin.root,64);
  check(['simulation','regtest'].includes(pin.mode) && Number.isInteger(pin.number) && pin.number>0 && pin.number<=128);
  return [pin.mode,pin.number,pin.blockHash,pin.root];
}
export function replay(archive,expected){
  if([FORMAT,LIVE_FORMAT].includes(archive?.format))
    return readJournal(archive,expected,journal(s=>createHash('sha3-512').update(s).digest('hex'),archive.format===LIVE_FORMAT?LIVE:MODE),apply);
  exact(archive,'format mode blocks');
  const {format,mode,blocks}=archive;
  check(format==='QR4-history' && ['regtest','simulation'].includes(mode) && Array.isArray(blocks) && blocks.length<=128,'Bad history');
  const end=expected?pinArray(expected)[1]:blocks.length;
  check(end<=blocks.length,'History ends before requested checkpoint');
  const map=new Map();
  let previous=hash('genesis',mode),pin=null,txid=null,state=null,last=-1;
  for(let i=0;i<end;i++){
    const {batch,orders,anchor}=blocks[i];
    exact(blocks[i],'batch orders anchor');
    exact(anchor,'stripped header branch index');
    check(batch>last,'Unordered registry batch');last=batch;
    const s=step(map,previous,mode,i+1,batch,orders);
    const blockHash=double(bytes(anchor.header,80)).reverse().toString('hex');
    txid=verifyAnchor(s.root,anchor,blockHash);
    pin={mode,number:i+1,blockHash,root:s.root};
    state=s.state;previous=hash('link',...pinArray(pin),txid);
  }
  if(expected)check(json(pinArray(expected))===json(pinArray(pin)),'Independent checkpoint does not match history');
  return {map,pin,state,previous,txid};
}
export function candidate(archive,batch,orders){
  const {map,previous}=replay(archive);
  check(archive.blocks.length<128 && batch>(archive.blocks.at(-1)?.batch??-1),'Closed batch');
  return step(map,previous,archive.mode,archive.blocks.length+1,batch,orders);
}
export function append(archive,batch,orders,anchor){
  const next={...archive,blocks:[...archive.blocks,{batch,orders,anchor}]};
  const {pin,state,txid}=replay(next);
  return {archive:next,pin,state,txid};
}
function message({network,wallet,id,pk,prior},nice=false){
  return [(nice?'Nice':'QRecovery')+' v4 | Historical control only. No permission to spend.',
    prior?'Replace the recovery key for this registration.':'Register this recovery key for my address.',
    'Sign only if you created and control this recovery key.',
    'Network: '+network,'Wallet: '+wallet,'Registration: '+id,
    'Previous: '+(prior||'none'),'Recovery key: '+pk].join('\n');
}
function seal(w,msg,sig,salt){
  bytes(salt,64);
  if(w.network==='icp:mainnet'&&typeof sig==='string'&&sig.startsWith('ic1.')){
    check(sig.length<=65536);
    const script=fileURLToPath(new URL('../portal/native/check-delegated.mjs',import.meta.url));
    const result=execFileSync(process.execPath,[script],{input:json({wallet:w.wallet,msg,sig}),encoding:'utf8',windowsHide:true,timeout:15000});
    check(result==='verified','Invalid delegated certificate');
  }else if(extra(w.network))extraSignature(w.network,w.wallet,msg,sig);else checkWalletSignature(w.network,w.wallet,msg,sig);
  return hash('hidden',salt,msg,sig);
}
function entry(seed,index,w){
  const {pk,salt}=derive(seed,index,w);
  const emergency=generateKeyPairSync(algorithm);
  const stop=spki(emergency.publicKey);
  const id=kid(pk,stop);
  const key=emergency.privateKey.export({type:'pkcs8',format:'der'}).toString('base64');
    return {row:{...w,seed,index,pk,salt,stop,id,prior:'',openings:[]},emergency:{id,stop,key,...w}};
}
export function prepare(wallets){
  list(wallets);
  const addresses=wallets.map(canonical);
  check(new Set(addresses.map(w=>json([w.network,w.wallet]))).size===addresses.length,'Duplicate address');
  const seed=random();
  const a=addresses.map((w,i)=>entry(seed,i,w));
  return {draft:{type:'draft',rows:a.map(x=>x.row)},emergency:{type:'emergency',keys:a.map(x=>x.emergency)}};
}
function activeKey(row){
  const x=derive(row.seed,row.index,row);
  check(x.pk===row.pk && x.salt===row.salt,'Wrong recovery material');
  return x.key;
}
export function rotate(backup,index){
  check(backup.type==='backup' && Number.isInteger(index) && backup.rows[index]);
  const old=backup.rows[index],seed=random();
  const {pk,salt}=derive(seed,index,old);
  return {type:'rotate',index,backup,rows:[{...old,prior:old.head,seed,pk,salt}]};
}
export function requests(draft){
  check(['draft','rotate'].includes(draft.type));
  return draft.rows.map(r=>({network:r.network,wallet:r.wallet,message:message(r,draft.label==='Nice')}));
}
export function complete(draft,signatures){
  const req=requests(draft);
  check(Array.isArray(signatures) && signatures.length===req.length,'One signature per address required');
  const rotating=draft.type==='rotate',events=[];
  const updated=draft.rows.map((r,i)=>{
    let sig=signatures[i];
    check(typeof sig==='string' && sig.length<=(r.network==='icp:mainnet'&&sig.startsWith('ic1.')?65536:512),'Bad wallet signature');
    if(r.network.startsWith('bitcoin:') && sig.startsWith('Ak'))sig='smp'+sig;
    const hidden=seal(r,req[i].message,sig,r.salt);
    const e=rotating?{op:'rotate',id:r.id,prior:r.prior,pk:r.pk,seal:hidden,auth:''}:
      {op:'register',id:r.id,pk:r.pk,stop:r.stop,seal:hidden};
    if(rotating)e.auth=signWith(activeKey(draft.backup.rows[draft.index]),digest(e));
    events.push(e);
    return {...r,head:eventHash(e),openings:[...r.openings,{sig,salt:r.salt}]};
  });
  const rows=rotating?draft.backup.rows.map((r,i)=>i===draft.index?updated[0]:r):updated;
  return {backup:{type:'backup',rows},events};
}
export function revoke(bundle,index){
  check(Number.isInteger(index) && index>=0 && ['emergency','backup'].includes(bundle.type));
  const stop=bundle.type==='emergency',row=stop?bundle.keys[index]:bundle.rows[index];
  check(row,'Missing slot');
  const key=stop?createPrivateKey({key:base64(row.key,512),format:'der',type:'pkcs8'}):activeKey(row);
  const e={op:'revoke',id:row.id,by:stop?'emergency':'active',auth:''};
  e.auth=signWith(key,digest(e));
  return [e];
}
export function challenge(pin,address){
  pinArray(pin);
  return {format:'QR4-challenge',...canonical(address),pin,nonce:random(32)};
}
function audit(c,id,openings,view){
  exact(c,'format network wallet pin nonce');normalized(c);bytes(c.nonce,32);
  check(c.format==='QR4-challenge' && json(pinArray(c.pin))===json(pinArray(view.pin)),'Wrong challenge');
  const x=view.map.get(id);
  check(x && !x.revoked,'Missing or revoked credential at this checkpoint');
  check(Array.isArray(openings) && x.history.length===openings.length,'Credential superseded or incomplete history');
  for(const [i,e] of x.history.entries()){
    exact(openings[i],'sig salt');
    const {salt,sig}=openings[i];
    const row={...c,id,pk:e.pk,prior:e.prior};
    const current=message(row,true);
    // Existing signed declarations retain their original bytes and seal.
    const msg=c.pin.mode===LIVE&&hash('hidden',salt,current,sig)===e.seal?current:message(row);
    check(seal(c,msg,sig,salt)===e.seal,'Wallet declaration mismatch');
  }
  return {pk:x.pk,d:hash('claim',...pinArray(c.pin),c.nonce,c.network,c.wallet,id,x.head)};
}
export function prove(archive,backup,c){
  check(backup.type==='backup');
  const r=backup.rows.find(x=>x.wallet===c.wallet && x.network===c.network);
  check(r,'Requested wallet is not in this backup');
  const {pk,d}=audit(c,r.id,r.openings,replay(archive,c.pin));
  const signature=signWith(activeKey(r),d);
  authenticate(pk,d,signature);
  return {format:'QR4-response',id:r.id,openings:r.openings,signature};
}
export function verifyClaims(archive,c,proofs){
  list(proofs,16);
  const view=replay(archive,c.pin);
  const ids=new Set();
  for(const p of proofs){
    exact(p,'format id openings signature');
    check(p.format==='QR4-response' && !ids.has(p.id),'Duplicate or malformed response');
    const {pk,d}=audit(c,p.id,p.openings,view);
    authenticate(pk,d,p.signature);ids.add(p.id);
  }
  return {result:ids.size>1?'conflict':'verified',mode:view.pin.mode,at:view.pin.number,
    wallet:c.wallet,network:c.network,...([MODE,LIVE].includes(view.pin.mode)?
      {registry:view.pin.registry,root:view.pin.root,anchorChecked:false,ignored:view.ignored.length}:
      {blockHash:view.pin.blockHash}),
    disclosed:[...ids],undisclosedClaimsChecked:false,ownershipProven:false};
}
const kind='QR4-box';
function passwordKey(password,salt){
  check(typeof password==='string' && password.length>=16 && password.length<=512,'Use at least 16 characters');
  return scryptSync(password,salt,32,{N:131072,r:8,p:1,maxmem:192*1024*1024});
}
export function lock(item,password){
  const salt=random(32),iv=random(12),type=item.type;
  const cipher=createCipheriv('aes-256-gcm',passwordKey(password,bytes(salt,32)),bytes(iv,12));
  cipher.setAAD(Buffer.from(json([kind,type])));
  const data=Buffer.concat([cipher.update(json(item)),cipher.final()]);
  check(data.length<=2**20,'Encrypted package too large');
  return {format:kind,type,salt,iv,tag:cipher.getAuthTag().toString('hex'),data:data.toString('base64')};
}
export function unlock(box,password){
  check(box.format===kind && typeof box.type==='string','Unknown encrypted package');
  const dec=createDecipheriv('aes-256-gcm',passwordKey(password,bytes(box.salt,32)),bytes(box.iv,12));
  dec.setAAD(Buffer.from(json([kind,box.type])));
  dec.setAuthTag(bytes(box.tag,16));
  const plain=Buffer.concat([dec.update(base64(box.data,2**20)),dec.final()]);
  try{const x=JSON.parse(plain);check(x.type===box.type);return x;}finally{plain.fill(0);}
}
