import {decode,verifyRef} from '../community/refs.js';
import {chains,lookup,connect,publicSession} from './client.js';
import {pack,check,recordOf} from '../vault/format.js';
import {requireOk as ok} from '../codec.js';
import {receiptICP} from '../app/ic.js';
import {anchor} from '../vault/format.js';
import {observe} from '../app/network.js';
import {capture} from '../vault/capture.js';
const publishers={BTC:'bc1qfunta89v06fxravp3yzg3nffs7n6qkugymq4un',ETH:'0x4F830A6BD663fC197aD94C329EA3C3a4D3AAE690',SOL:'HHacCBoibnSZ8wLBambFP1uvceSaF7YAM3cJEeSoiL2h'};
export async function resolveReference(ref,c,root,cfg){
 ok(ref.chain===c&&ref.root===root&&typeof ref.id==='string');
 if(c==='ICP')return {evidence:await receiptICP(anchor,root,ref.id),proof:null};
 ok(c==='SOL'?/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(ref.id):c==='BTC'?/^[a-f0-9]{64}$/.test(ref.id):c==='ETH'&&/^0x[a-f0-9]{64}$/.test(ref.id));
 const evidence=await observe(cfg,c,root,publishers[c],ref.id);
 return {evidence,proof:c==='BTC'?null:await capture(evidence,cfg.endpoints[c])};
}
export function sponsorUI({cfg,id,file,download,on,btn,panel,esc,$,back,note}){
 const leaf=file.pin.root;
 panel('<small>SPONSORED PUBLICATION</small><h2>One registration, four networks</h2><p>Nice groups up to 64 public commitments. A batch closes 24 hours after its first entry. The sponsor pays network fees. Each network confirms separately and may be delayed.</p>'+
 '<div class="note warn">The queue receives your public root and a temporary browser identity for rate limiting. Anyone can see it and link the batch across networks. Queue entry alone does not establish chain inclusion. For time-sensitive evidence, use direct publication.</div><code>'+esc(leaf)+'</code>'+
 btn('joinBatch','Submit commitment','primary wide')+btn('seeBatch','Check batch & receipts','wide')+
 btn('keepRecord','Save public record','plain wide')+
 '<p>Return through Resume registration with this public record. Keep your encrypted backup and password separately.</p><div id="batchResult" role="status"></div>'+btn('direct','Back to direct publication','plain'));
 on('direct',back);
 on('keepRecord',()=>download('Nice-public.json',recordOf(file)));
 async function refresh(submit){
  const ic=await connect(id);
  const out=$('batchResult');out.replaceChildren();
  if(submit){
   if(!confirm('Share this public commitment with the sponsored queue? No wallet funds will be spent.'))return;
   $('joinBatch').disabled=true;
   let result;
   try{result=await (ic.suggest?await publicSession(id):ic).join(leaf)}
   catch{throw Error('Submission uncertain or paused. Check batch status before trying again.')}
   if(result==='limited'){ $('joinBatch').disabled=false;throw Error('Sponsored queue rate limit. One entry per browser session per batch. Wait for capacity or publish directly.')}
   ok(result!=='full','This batch is full. Check back after sealing or publish directly.');
  }
  const {n,deadline,active,record,results}=await lookup(ic,leaf);
  $('joinBatch').disabled=!!n||!active;
  if(!n){out.textContent=active?'No queue entry found.':'New submissions are paused.';return}
  if(!record){
   out.textContent='Batch #'+n+' · queued. Expected seal '+new Date(deadline/1e6).toLocaleString()+'. You can close this page. Keep your backup and public record. Publication is still pending. Return after this time to check the batch and save your receipts.';return;
  }
  out.innerHTML='<h3>Batch #'+n+' · '+record.path.count+' commitments</h3><code>'+esc(record.root)+'</code><p>Archive checks use the supplied evidence. Preserve independent checkpoints for finality and timing.</p>'+btn('savePath','Save inclusion path','plain');
  on('savePath',()=>download('Nice-path-'+n+'.json',record));
  let alternatives=[];if(ic.suggestions){try{alternatives=(await ic.suggestions(String(n))).split('\n').filter(Boolean)}catch{out.append('Community references unavailable.')}}
  for(const [i,result] of results.entries()){
   const c=chains[i],row=document.createElement('div');
   const outRow=row;out.append(row);
   for(const [j,line] of alternatives.entries()){
    let r;try{r=decode(line,n,record.root)}catch{continue}
    if(r.chain!==c)continue;
    const alt=document.createElement('div');out.append(alt);
    alt.innerHTML='<h3>'+c+' community reference</h3><code>'+esc(r.id)+'</code><p>Unverified. Check against network providers before using.</p>'+btn('alt'+j,'Verify community receipt','wide');
    on('alt'+j,async()=>display(await verifyRef(r,cfg),alt,'alt'+j),'Checking independent publication.');
   }
   if(result.status!=='fulfilled'||!result.value){row.textContent=c+(result.status==='fulfilled'?' · awaiting evidence':' · lookup unavailable');continue}
   let ref;
   async function display(source,row=outRow,suffix=c){
    const {evidence,proof}=source;
    const data={record,evidence};
    const archive=pack(file,data,proof),report=await check(archive);
    ok(report.asset===c);
    row.innerHTML='<h3>'+c+' · proof checked locally</h3><p>Save the archive and evidence below. Keep your encrypted backup and store the password separately. No public claim is needed now.</p><p>'+esc(report.lines.find(l=>l.startsWith('Solana'))||'Check against an independent checkpoint.')+'</p><code>'+esc(evidence.id??evidence.observation.id)+'</code>'+btn('keep'+suffix,'Save '+c+' archive','primary wide')+btn('ref'+suffix,'Save '+c+' evidence for claims','plain wide');
    on('keep'+suffix,()=>download('Nice-'+n+'-'+c+'.archive.json',archive));
    on('ref'+suffix,()=>download('Nice-'+n+'-'+c+'.evidence.json',data));
   }
   try{
    ref=JSON.parse(result.value);
    if(ref.format==='Nice-anchor-reference-1'){
     ok(ref.chain===c&&ref.root===record.root&&typeof ref.id==='string');
     row.innerHTML='<h3>'+c+' publication reference</h3><code>'+esc(ref.id)+'</code><p>Check inclusion before relying on this reference. Checking contacts network providers.</p>'+btn('fetch'+c,'Verify and prepare archive','wide');
     on('fetch'+c,async()=>display(await resolveReference(ref,c,record.root,cfg)),'Checking chain history and preparing the archive.');
    }else await display(ref);
   }catch{row.textContent=c+' · invalid evidence. Do not rely on this receipt.'}
  }
 }
 on('seeBatch',()=>refresh(false),'Checking sponsored batch…');
 on('joinBatch',()=>refresh(true),'Checking sponsored queue…');
}
