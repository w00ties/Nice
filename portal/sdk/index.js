import {net} from '../app/core.js';
import {anchor,recordOf,pack,check} from '../vault/format.js';
import {spec,pathCheck} from '../app/network.js';
import {providers} from '../readers.js';
import {fund} from '../app/bitcoin.js';
import {anchorICP} from '../app/ic.js';
import {sha,requireOk as ok} from '../codec.js';
import {connect,publicSession,lookup,parse,chains} from '../sponsor/client.js';
import {reference,decode,loadBatch,submit,verifyRef} from '../community/refs.js';
import defaults from '../app/public.json' with {type:'json'};
export {check as verifyArchive,recordOf,net};
export const sponsor='f3sms-niaaa-aaaad-qmseq-cai';
const cfg={...defaults,sponsor,anchor};
function validate(root){
 ok(typeof root==='string'&&/^[0-9a-f]{128}$/.test(root)&&!/^0+$/.test(root),'Expected a nonzero Nice root');
 return root;
}
function chain(c){ok(chains.includes(c),'Expected BTC, ETH, SOL or ICP')}
function batchNo(n){ok(Number.isSafeInteger(n)&&n>=1&&n<=512,'Invalid batch number')}
export function publicRoot(record){
 ok(!record.box&&JSON.stringify(recordOf(record))===JSON.stringify(record),'Use a canonical public record only');
 return validate(record.pin.root);
}
export function batch(roots){
 ok(Array.isArray(roots)&&roots.length>0&&roots.length<=64&&new Set(roots).size===roots.length,'Use 1-64 distinct public roots');
 let row=roots.map(x=>sha('Nice/leaf/1|'+validate(x)));
 while(row.length>1){
  const next=[];
  for(let i=0;i<row.length;i+=2)next.push(sha('Nice/node/1|'+row[i]+'|'+(row[i+1]??row[i])));
  row=next;
 }
 const root=sha('Nice/batch/1|'+roots.length+'|'+row[0]);
 const line=[root,...roots].join('|');
 return {root,records:roots.map((_,i)=>parse(line,i))};
}
export function inclusion(leaf,record){return pathCheck(validate(leaf),record)}
export function request(c,root,payer=''){
 chain(c);validate(root);
 if(c==='ICP')return {canister:anchor,method:'publish',root};
 return spec(c,root,payer,cfg.contract);
}
export function bitcoinFunding(root,address,txid,index,fee){
 return fund(validate(root),address,txid,index,fee,providers('BTC',cfg.endpoints.BTC));
}
export async function status(root){
 validate(root);return lookup(await connect(sponsor),root);
}
export async function enqueue(root){
 validate(root);
 const board=await publicSession(sponsor);
 const reply=await board.join(root);
 ok(/^[1-9]\d{0,2}$/.test(reply),reply==='limited'?'Rate limited':'Queue unavailable or full');
 batchNo(Number(reply));return Number(reply);
}
export async function sealed(n){
 batchNo(n);const ic=await connect(sponsor);
 const b=await loadBatch(ic,n);
 return {...b,sharingAvailable:typeof ic.suggest==='function',official:Object.fromEntries(chains.map((c,i)=>[c,b.official[i]]))};
}
export async function archive(record,receipt,path=null){
 const leaf=publicRoot(record),root=path?inclusion(leaf,path):leaf;
 const r=structuredClone(receipt);
 const ref=decode(reference(1,root,r.chain,r.id,r.payer),1,root);
 const {evidence,proof}=await verifyRef(ref,cfg);
 const result=pack(record,path?{record:path,evidence}:evidence,proof);
 await check(result);
 return result;
}
export async function report(n,expectedRoot,receipt){
 batchNo(n);validate(expectedRoot);
 const {chain:c,id,payer}=receipt;
 const ref=decode(reference(n,expectedRoot,c,id,payer),n,expectedRoot);
 const b=await sealed(n);
 ok(b.root===expectedRoot&&b.sharingAvailable,'Wrong root or community upgrade pending');
 const {evidence}=await verifyRef(ref,cfg);
 return submit(cfg,n,expectedRoot,c,evidence);
}
export function publishICP(root){return anchorICP(anchor,validate(root))}
