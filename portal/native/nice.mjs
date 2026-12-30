import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {direct,checkDirect,request,observe,reference,inclusion} from './protocol.mjs';
import {connect,networks,getBatch,pathFor,verifyRef,digest} from './bridge.mjs';
import {contractCheck,abi,creation,runtime,runtimeHash} from './ethereum.mjs';
import {verifyAnchor} from '../../v2/bitcoin.mjs';
import {providers} from '../release/settlement.mjs';
import {handoff} from '../release/handoff.mjs';
import {preparePSBT} from '../release/bitcoin-psbt.mjs';
import {destination} from '../release/fees.mjs';

const here=fileURLToPath(new URL('.',import.meta.url)),priv=join(here,'private');
const config=join(priv,'network.json');
const read=f=>JSON.parse(readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const cfg=()=>read(config);
function save(file,obj){
 if(existsSync(file)){assert.deepEqual(read(file),obj,'Existing output differs. Keep the originals and use another directory.');return}
 writeFileSync(file,JSON.stringify(obj,null,2)+'\n',{flag:'wx',mode:0o600,flush:true});
}
function folder(path,data){
 mkdirSync(path,{mode:0o700});
 for(const [k,v] of Object.entries(data))save(join(path,k+'.json'),v);
}
const [cmd,...args]=process.argv.slice(2);
const [a,b,c,d]=args;
function load(path){
 const get=k=>read(join(path,k+'.json'));
 if(existsSync(join(path,'batch.json'))){
  const batch=get('batch');
  assert(Number.isInteger(batch.number)&&batch.number>0);
  assert(batch.paths.length===batch.records.length&&batch.paths.length>0);
  for(const [i,path] of batch.paths.entries()){
   assert(path.index===i&&path.count===batch.paths.length&&path.leaf===batch.records[i].leaf);
   inclusion(path,batch.root);
  }
  return {root:batch.root,batch:batch.number};
 }
 const {pin}=checkDirect(get('history'),get('pin'));
 return {root:pin.root};
}
async function run(){
 if(!cmd||cmd==='help')return console.log(readFileSync(join(here,'commands.txt'),'utf8'));
 const arity={init:[0],plan:[2],contract:[0],deploy:[1],'check-contract':[0],request:[2,3],publish:[3,4],verify:[3,4],recheck:[2],bitcoin:[3],notify:[1],batch:[2],path:[2],link:[3],queue:[0],collect:[3],inspect:[2,3]};
 assert(arity[cmd]?.includes(args.length),'See Nice.cmd help');
 if(cmd==='init'){
  mkdirSync(priv,{mode:0o700,recursive:true});
  assert(!existsSync(config),'Existing settings preserved');
  save(config,read(join(here,'network.example.json')));return console.log(config);
 }
 if(cmd==='plan'){
  const {archive,pin,id}=direct(read(a));
  folder(b,{history:archive,pin});
  return console.log('Registration',id,'\nNative root',pin.root);
 }
 if(cmd==='contract')return console.log(JSON.stringify({abi,creation,runtime,runtimeHash},null,2));
 if(cmd==='deploy'){
  assert(!cfg().contract,'Already configured');
  return handoff({asset:'ETH',createContract:true,runtimeHash,spec:{from:destination('ETH',a),value:'0x0',data:creation,chainId:'0x1'}});
 }
 if(cmd==='check-contract'){
  await contractCheck(cfg().contract,providers('ETH',cfg().endpoints.ETH));
  return console.log('Finalized runtime matched',runtimeHash);
 }
 if(cmd==='queue')return console.log('Sealed batches | pending leaves',await (await connect(cfg())).status());
 if(cmd==='batch'){
  const batch=await getBatch(await connect(cfg()),Number(a));
  folder(b,{batch});return console.log('Batch root',batch.root);
 }
 if(cmd==='notify'){
  const url=new URL(cfg().observer);
  assert(url.protocol==='https:'&&!url.username&&!url.password);
  const packet=read(a);
  const {validateReference}=await import('./bridge.mjs');
  validateReference(packet.ref);
  assert.deepEqual(packet,packet.batch===undefined?{ref:packet.ref}:{ref:packet.ref,batch:packet.batch});
  if(packet.batch!==undefined)assert(Number.isInteger(packet.batch)&&packet.batch>0&&packet.batch<=512);
  const r=await fetch(url,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify(packet),signal:AbortSignal.timeout(120000)});
  assert(r.ok,'Observer unavailable or could not verify yet. Retry the same reference later.');
  const answer=await r.json();assert(Number.isInteger(answer.batch));return console.log('Reported batch',answer.batch);
 }
 const {root,batch}=load(a);
 if(cmd==='inspect'){
  const {record,evidence}=read(b);
  assert(!batch&&record.path.leaf===root&&record.root===evidence.root);
  inclusion(record.path,evidence.root);
  const o=evidence.observation;
  assert.equal(record.anchors[o.asset],digest(evidence));
  if(c){
   assert(o.asset==='BTC'&&c===o.block);
   assert.equal(verifyAnchor(evidence.root,evidence.bitcoinProof,c,'QR06'),o.id);
   return console.log('Batch inclusion matches the independently trusted Bitcoin block');
  }
  return recheck(evidence.root,evidence);
 }
 if(cmd==='collect'){
  assert(!batch&&networks.includes(b));
  const settings=cfg(),record=await pathFor(await connect(settings),root);
  assert(record.refs[b],'Batch anchor has not been reported');
  const evidence=await verifyRef(settings,record.refs[b]);
  assert.equal(digest(evidence),record.anchors[b]);
  inclusion(record.path,evidence.root);
  save(c,{record,evidence});return console.log('Batch proof and chain evidence saved');
 }
 if(cmd==='path'){
  assert(!batch);const result=await pathFor(await connect(cfg()),root);save(b,result);return console.log('Batch',result.number,result.root);
 }
 if(cmd==='link'){
  assert(!batch);const path=read(b),e=read(c);
  assert(path.path.leaf===root&&path.root===e.root);
  inclusion(path.path,e.root);
  await recheck(e.root,e);
  return console.log('Merkle path and native anchor verified via providers');
 }
 if(cmd==='recheck')return recheck(root,read(b));
 if(cmd==='bitcoin'){
  const e=read(b);
  assert(e.root===root&&e.observation.asset==='BTC'&&e.observation.block===c);
  assert.equal(verifyAnchor(root,e.bitcoinProof,c,'QR06'),e.observation.id);
  return console.log('Bitcoin inclusion matches supplied trusted block hash');
 }
 assert(networks.includes(b));
 const publisher=cmd==='verify'?d:c;
 if(b==='BTC')assert(args.length===(cmd==='request'?2:cmd==='publish'?4:3));
 else assert(args.length===(cmd==='verify'?4:3));
 const contract=b==='ETH'?cfg().contract:undefined;
 const spec=request(root,b,publisher,contract);
 if(cmd==='request')return console.log(JSON.stringify(spec,null,2));
 if(cmd==='publish'){
  assert(!existsSync(join(a,b+'.evidence.json')),'Evidence exists. Check chain history before attempting a replacement.');
  if(b==='BTC')return console.log(preparePSBT(spec,c,Number(d)));
  if(b==='ETH')await contractCheck(contract,providers('ETH',cfg().endpoints.ETH));
  return handoff({asset:b,spec,root});
 }
 assert.equal(cmd,'verify');
 const e=await observe(root,b,c,publisher,contract,providers(b,cfg().endpoints[b]));
 save(join(a,b+'.evidence.json'),e);
 save(join(a,b+'.ref.json'),{ref:reference(e),...batch&&{batch}});
 console.log('Verified by two providers. Preserve your evidence.',digest(e));
}
async function recheck(root,e){
 assert.equal(root,e.root);
 const observed=await verifyRef(cfg(),reference(e));
 assert.deepEqual(observed,e,'Evidence changed');
 console.log('Chain evidence matches',digest(e));
}
run().catch(e=>{console.error('Stopped',e.code==='ERR_ASSERTION'?e.message.split('\n')[0]:e.code==='ENOENT'?'Missing input. Check paths and run init for network settings.':e.code==='EEXIST'?'Choose a fresh output directory.':'Check files, finality, wallet and provider settings.');process.exitCode=1});
