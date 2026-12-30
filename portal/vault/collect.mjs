// Explicit operator import. Accept public direct receipts only. Refetch every proof.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {observe} from '../app/network.js';
import {receiptICP} from '../app/ic.js';
import {anchor,compact,checkpoint} from './format.js';
import {capture} from './capture.js';
import {sha,requireOk as ok} from '../codec.js';
const folder=process.env.NICE_HISTORY_DIR||fileURLToPath(new URL('archive/dist/',import.meta.url));
const cfg=JSON.parse(fs.readFileSync(new URL('../app/public.json',import.meta.url)));
for(const a of ['BTC','SOL','ETH'])if(process.env['NICE_'+a])cfg.endpoints[a]=process.env['NICE_'+a].split(',');
const filenames=process.argv.slice(2);
ok(filenames.length,'Usage: node collect.mjs PUBLIC-RECEIPT.json [...]');
fs.mkdirSync(folder,{recursive:true});
for(const path of filenames){
 const data=JSON.parse(fs.readFileSync(path,'utf8'));
 ok(!data.box&&!data.archive&&!data.proof,'Only supply direct chain evidence');
 const e=compact(data),asset=e.observation?.asset??'ICP';
 let live,proof=null;
 if(asset==='ICP'){
  ok(e.canisterId===anchor);
  live=await receiptICP(anchor,e.root,e.id);
 }else{
  live=await observe(cfg,asset,e.root,e.spec?.signer??e.spec?.from??'',e.observation.id);
  ok(live.observation.block===e.observation.block,'Block mismatch');
  if(asset!=='BTC')proof=await capture(live,cfg.endpoints[asset]);
 }
 const snapshot={format:'Nice-snapshot-1',evidence:compact(live),proof,checkpoint:checkpoint(live)};
 const json=JSON.stringify(snapshot),name=sha(json)+'.json',dest=join(folder,name);
 if(!fs.existsSync(dest))fs.writeFileSync(dest,json,{flag:'wx'});
 ok(fs.readFileSync(dest,'utf8')===json);
 console.log(asset,name,'\nCheckpoint',snapshot.checkpoint);
}
