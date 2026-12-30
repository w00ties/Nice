import {inspect,plan,verifyPublic,verifyPrivate} from '../app/core.js';
import {verifyBTC} from '../app/bitcoin.js';
import {verifyICP} from '../app/ic.js';
import {pathCheck} from '../app/network.js';
import {sha,unhex,base58,requireOk as ok} from '../codec.js';
import {verifyEvent} from './ethereum.js';
import {verifyMemo} from './solana.js';
export const anchor='grtpc-iyaaa-aaaaa-qh5aq-cai';
const version='Nice-archive-1';
const str=v=>{ok(typeof v==='string'&&v.length<1000000);return v};
const number=v=>{ok(Number.isSafeInteger(v)&&v>=0);return v};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function recordOf(file){
 const rows=inspect(file).archive.blocks[0].orders[0];
 return plan(rows.map(({op,id,pk,stop,seal})=>({op,id,pk,stop,seal})));
}
export function compact(e){
 const root=str(e.root);ok(/^[a-f0-9]{128}$/.test(root));
 if(e.format==='Nice-ICP-1')return {format:e.format,root,canisterId:str(e.canisterId),id:str(e.id),path:str(e.path),certificate:str(e.certificate)};
 const {asset,id,block}=e.observation;
 ok(['ETH','BTC','SOL'].includes(asset));
 const r={root,observation:{asset,id:str(id),block:str(block)}};
 if(asset==='ETH')r.spec={from:str(e.spec.from)};
 if(asset==='SOL')r.spec={signer:str(e.spec.signer)};
 if(asset==='BTC'){
  const {stripped,header,index,branch}=e.bitcoinProof;
  r.bitcoinProof={stripped:str(stripped),header:str(header),index:number(index),branch:branch.map(str)};
 }
 return r;
}
export function pack(file,data,proof=null){
 const record=recordOf(file),e=data.record?data.evidence:data;
 let mirror=null;
 if(data.record){
  const {root,path:{leaf,index,count,siblings}}=data.record;
  mirror={root:str(root),path:{leaf:str(leaf),index:number(index),count:number(count),siblings:siblings.map(str)}};
 }
 const body={format:version,record,mirror,evidence:compact(e),proof};
 ok(e.root===(mirror?pathCheck(record.pin.root,mirror):record.pin.root),'Evidence is for a different commitment');
 return {...body,checksum:sha(JSON.stringify(body))};
}
export function checkpoint(e){
 if(e.format==='Nice-ICP-1')return sha(JSON.stringify(['Nice/ICP/checkpoint/1',e.canisterId,e.id,e.root]));
 const {asset,id,block}=e.observation;
 return asset==='SOL'?sha(JSON.stringify(['Nice/SOL/finalized/1',block,id,e.spec.signer,e.root])):block;
}
export async function check(bundle,pin='',cutoff=0,claim=null,challenge=null,response=null){
 const {record,mirror,evidence:e,proof}=bundle;
 ok(same(bundle,pack(record,mirror?{record:mirror,evidence:e}:e,proof)),'Archive changed or unsupported format');
 const root=record.pin.root,asset=e.format==='Nice-ICP-1'?'ICP':e.observation.asset;
 const lines=['Registration root recomputed. Archive checksum matches.'];
 if(mirror)lines.push('Merkle path links this registration to the batch.');
 let date=0;
 if(asset==='BTC'){
  verifyBTC(e.root,e,e.observation.block);
  date=new DataView(unhex(e.bitcoinProof.header).buffer).getUint32(68,true);
  lines.push('Bitcoin transaction, commitment output and Merkle path match the header.');
 }else if(asset==='ICP'){
  date=Date.parse(await verifyICP(anchor,e.root,e))/1000;
  lines.push('ICP witness and archived certificate match the pinned Nice log. Time is certificate time.');
 }else if(asset==='ETH'){
  ok(proof,'Ethereum receipt proof missing. Upgrade the receipt in Nice while online.');
  date=verifyEvent(e.root,e.spec.from,e.observation.block,proof);
  lines.push('Ethereum receipt and Nice event match the block header. Transaction hash is a lookup reference only.');
 }else{
  ok(proof&&base58.decode(e.observation.block).length===32,'Solana signed transaction missing. Upgrade the receipt online.');
  verifyMemo(e.root,e.spec.signer,e.observation.id,proof.transaction);
  lines.push('Solana signature and memo match. Execution and finality require a separately authenticated finalized checkpoint.');
 }
 if(claim){
  await verifyPublic(claim);
  const ref=claim.evidence;
  ok(same(ref.record??null,mirror)&&claim.record.pin.root===root&&same(compact(mirror?ref.evidence:ref),e),'Claim references different evidence');
  if(cutoff)ok(cutoff===claim.cutoff,'Claim and independent cutoff differ');
  lines.push('Public recovery signature valid for '+claim.network+' / '+claim.wallet+'. Replacement control is unverified.');
 }
 if(challenge||response){
  ok(challenge&&response,'Provide both the original challenge and response');
  await verifyPrivate(record,challenge,response);
  lines.push('Recovery response matches the challenge for '+challenge.wallet+'. Retire this challenge.');
 }
 const key=checkpoint(e);
 if(pin)ok(pin===key,'Trusted checkpoint mismatch');
 if(!pin)lines.push('No independent checkpoint. Historical inclusion and cutoff remain unconfirmed.');
 else lines.push('Matches the checkpoint you supplied. Its provenance and finality must be established independently.');
 if(date)lines.push('Recorded time · '+new Date(date*1000).toISOString());
 if(cutoff){
  ok(pin&&Number.isSafeInteger(cutoff)&&cutoff>0&&cutoff<=Date.now()/1000,'Supply a trusted checkpoint and past UTC cutoff');
  if(date){ok(date<cutoff,'Recorded time does not predate cutoff');lines.push('Recorded time precedes your cutoff. Confirm finality before that cutoff separately.')}
  else lines.push('No authenticated block time. Check the date of the independent Solana snapshot separately.');
 }
 return {asset,lines,key,root};
}
