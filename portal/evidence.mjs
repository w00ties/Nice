import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {randomBytes,createHash,generateKeyPairSync,createPrivateKey,createPublicKey,sign,verify} from 'node:crypto';
import {replay,lock,unlock} from '../v4/protocol.mjs';
import {makeAnchor,verifyAnchor} from '../v2/bitcoin.mjs';
import {pinParts,MODE,requireOk,journal} from './journal.js';
import {decodePublic} from '../v3/keys.mjs';

const enc=s=>Buffer.from(s);
const digest=s=>createHash('sha3-512').update(s).digest('hex');
const context=enc('QRecovery/5/checkpoint');
const der=key=>key.export({format:'der',type:'spki'}).toString('base64');
const msg=p=>enc(JSON.stringify(['QR5-witness',...pinParts(p)]));
const valid=p=>{pinParts(p);requireOk(p.registry!=='demo-local','Cannot endorse a demo checkpoint')};
export function witnessKeys(password){
  const pair=generateKeyPairSync('slh-dsa-shake-256s');
  const pub=der(pair.publicKey);
  return {pub,box:lock({type:'witness',key:pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64')},password)};
}
export function endorse(archive,pin,box,pw){
  valid(pin);
  const view=replay(archive,pin);
  requireOk(!view.ignored.length,'Resolve invalid journal events before endorsement');
  const secret=unlock(box,pw);requireOk(secret.type==='witness');
  const key=createPrivateKey({key:Buffer.from(secret.key,'base64'),type:'pkcs8',format:'der'});
  return {pin,pub:der(createPublicKey(key)),sig:sign(null,msg(pin),{key,context}).toString('base64')};
}
export function quorum(archive,policy,records){
  const {keys,threshold,registry}=policy;
  requireOk(Array.isArray(keys)&&keys.length<=20&&new Set(keys).size===keys.length&&Number.isInteger(threshold)&&threshold>=2&&threshold<=keys.length);
  for(const p of keys)decodePublic(p);
  requireOk(Array.isArray(records)&&records.length>=threshold&&records.length<=keys.length,'Too few independent endorsements');
  const seen=new Set(),pin=records[0].pin;valid(pin);
  requireOk(pin.registry===registry&&policy.number===pin.number,'Policy requires another registry or cutoff');
  for(const r of records){
    requireOk(msg(r.pin).equals(msg(pin))&&keys.includes(r.pub)&&!seen.has(r.pub),'Inconsistent, untrusted or repeated witness');
    const raw=Buffer.from(r.sig,'base64');
    requireOk(raw.length===29792&&raw.toString('base64')===r.sig&&verify(null,msg(pin),{key:decodePublic(r.pub),context},raw),'Bad witness signature');
    seen.add(r.pub);
  }
  requireOk(!replay(archive,pin).ignored.length);
  return pin;
}
export function inspectRecord(history,pin,receipt){
  valid(pin);const v=replay(history,pin);
  const n=receipt.number,b=history.blocks[n-1];
  requireOk(Number.isInteger(n)&&n>0&&n<=pin.number&&!receipt.demo&&receipt.registry===pin.registry&&receipt.root===b.root);
  const found=b.orders.find(es=>journal(digest).order(es)===receipt.id);
  requireOk(found,'Order absent from reported batch');
  return {registry:pin.registry,through:pin.number,includedAt:n,root:b.root,ignoredEvents:v.ignored,chainInclusionChecked:false,
    expected:{ethereumSepoliaInput:'0x51523035'+b.root,solanaDevnetMemo:'QR05:'+b.root,bitcoinScript:'6a4451523032'+b.root}};
}
export function checkAnchor(history,pin,receipt,proof,blockHash){
  const result=inspectRecord(history,pin,receipt);
  const txid=verifyAnchor(result.root,proof,blockHash);
  requireOk(txid===receipt.delivery.btcId,'Wrong Bitcoin transaction');
  return {...result,chainInclusionChecked:'Bitcoin regtest against supplied block hash only',txid,blockHash};
}
const read=f=>{const raw=readFileSync(f);requireOk(raw.length<=64*1024*1024);return JSON.parse(raw.toString())};
const output=(name,x)=>writeFileSync(name,JSON.stringify(x,null,2)+'\n',{mode:0o600,flag:'wx'});
const pass=f=>readFileSync(f,'utf8').replace(/\r?\n$/,'');
const help={
 invite:'PRIVATE_CODE_FILE',key:'PASS_FILE PRIVATE_BOX PUBLIC_KEY',
 attest:'ARCHIVE TRUSTED_PIN PRIVATE_BOX PASS_FILE RECORD',
 quorum:'ARCHIVE POLICY OUTPUT_PIN RECORD1 RECORD2 [MORE_RECORDS]',
 inspect:'ARCHIVE TRUSTED_PIN RECEIPT',proof:'RECEIPT BLOCK_DATA OUTPUT_PROOF',
 anchor:'ARCHIVE TRUSTED_PIN RECEIPT PROOF TRUSTED_BLOCK_HASH'
};
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [cmd,...args]=process.argv.slice(2),[a,b,c,d,e]=args;
 try{
   if(!Object.hasOwn(help,cmd)){for(const [k,v] of Object.entries(help))console.log(k,v)}
   else{
    requireOk(cmd==='quorum'?args.length>=5:args.length===help[cmd].split(' ').length,'Wrong argument count');
    switch(cmd){
     case 'invite':{const token=randomBytes(32).toString('hex');writeFileSync(a,token,{mode:0o600,flag:'wx'});console.log(digest('QR5/invite/'+token));break}
     case 'key':{const x=witnessKeys(pass(a));output(b,x.box);output(c,x.pub);break}
     case 'attest':output(e,endorse(read(a),read(b),read(c),pass(d)));break;
     case 'quorum':output(c,quorum(read(a),read(b),args.slice(3).map(read)));break;
     case 'inspect':console.log(JSON.stringify(inspectRecord(read(a),read(b),read(c)),null,2));break;
     case 'proof':{const {raw,header,txids}=read(b);output(c,makeAnchor(read(a).root,raw,header,txids));break}
     case 'anchor':console.log(JSON.stringify(checkAnchor(read(a),read(b),read(c),read(d),e),null,2));break;
    }
   }
 }catch(err){console.error('Rejected.',err.message);process.exitCode=1}
}
