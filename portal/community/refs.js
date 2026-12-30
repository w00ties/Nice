import {requireOk as ok,base58} from '../codec.js';
import {chains,parse,publicSession} from '../sponsor/client.js';
import {checksum,observe} from '../app/network.js';
import {receiptICP} from '../app/ic.js';
import {anchor,compact} from '../vault/format.js';
import {capture} from '../vault/capture.js';

export function reference(n,root,chain,id,payer=''){
 ok(Number.isInteger(n)&&n>=1&&n<=512&&/^[a-f0-9]{128}$/.test(root)&&chains.includes(chain));
 ok(typeof id==='string'&&typeof payer==='string');
 if(chain==='ETH'){
  ok(/^0x[a-f0-9]{64}$/.test(id));payer=checksum(payer).toLowerCase();
 }else if(chain==='SOL'){
  ok(/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(id)&&base58.decode(id).length===64&&payer.length<=44&&base58.decode(payer).length===32);
 }else ok(!payer&&(chain==='BTC'?/^[a-f0-9]{64}$/:/^[a-f0-9]{24}$/).test(id));
 return [n,chain,root,id,payer].join('|');
}
export function decode(line,n,root){
 const [,chain,,id,payer]=line.split('|');
 ok(reference(n,root,chain,id,payer)===line,'Wrong batch or malformed reference');
 return {chain,id,payer,root};
}
export async function loadBatch(ic,n){
 ok(Number.isSafeInteger(n)&&n>0&&n<=512,'Select a sealed batch number.');
 const raw=await ic.batch(String(n));
 const {root,path}=parse(raw);
 const official=await Promise.all(chains.map(c=>ic.receipt(n+'|'+c)));
 const suggestions=ic.suggestions?await ic.suggestions(String(n)):'';
 return {n,root,count:path.count,official,suggestions:suggestions.split('\n').filter(Boolean)};
}
export async function verifyRef(r,cfg){
 const {chain:c,id,payer,root}=r;
 const evidence=c==='ICP'?await receiptICP(anchor,root,id):await observe(cfg,c,root,payer,id);
 ok(evidence.root===root);
 const proof=['ETH','SOL'].includes(c)?await capture(evidence,cfg.endpoints[c]):null;
 return {evidence:compact(evidence),proof};
}
export async function submit(cfg,n,root,c,e){
 const ic=await publicSession(cfg.sponsor);
 ok(ic.suggest,'Community intake is not enabled yet.');
 const line=reference(n,root,c,e.id??e.observation.id,e.spec?.from??e.spec?.signer??'');
 const reply=await ic.suggest(line);
 ok(['submitted','known'].includes(reply),reply==='full'?'Reference slots full. Keep the receipt and share it directly.':'Rate limit reached. Save the receipt and try later.');
 return reply;
}
