import {board,display,digest,historyCheck} from './client.js';
import {statement,net} from '../app/core.js';
import {requireOk as ok,hexOf} from '../codec.js';
import {walletIndex} from './client.js';
const iso=t=>new Date(t*1000).toISOString();
export function claims({cfg,names,$,val,on,act,panel,btn,field,upload,read,note,compute,download,esc}){
 const api=board(cfg.claims);
 const network=id=>'<label>Wallet network<select id="'+id+'">'+Object.keys(net).map(a=>'<option value="'+a+'">'+names[a]+'</option>').join('')+'</select></label>';
 const warning='<div class="claimAlert"><strong>Already registered? You can stop here.</strong><p>Keep your encrypted backup, password and receipt. Store the password separately. Wait until your wallet network explicitly asks for public proof and publishes a cutoff date.</p><b>Posting is permanent.</b> Anyone can link your wallet, signature and recovery claim. Nice cannot move funds or approve recovery.</div>';
 const home='<p><a href="#claims">All claims and tools</a></p>';
 const link=(i,b)=>'#claims/'+i+'/'+digest(b);
 async function show(b,i,expected,submitted=false){
  await compute({op:'check-public',file:b});
  if(expected)ok(hexOf(walletIndex(b.network,b.wallet))===expected,'This entry was indexed under a different wallet.');
  const e=b.evidence.record?b.evidence.evidence:b.evidence,ic=e.format==='Nice-ICP-1',o=e.observation;
  const row=(name,value)=>'<p class="sub">'+name+'</p><code>'+esc(value)+'</code>';
  const published=i!==undefined;
  const url=published?new URL(link(i,b),location.href).href:'';
  panel('<small>HISTORICAL CONTROL</small><h2>'+(published?'Claim #'+i:'Claim review')+'</h2>'+
   (submitted?'<div class="claimAlert" role="status"><strong>Claim posted. Save your proof below.</strong><p>Your claim is public. Save the link and download the proof. Keep your encrypted backup and password. Follow your network’s instructions for the next step. No funds have moved.</p></div>':'')+
   '<div class="note">Recovery signature and wallet declaration match the commitment.</div><p>History and cutoff are unchecked. A valid signature alone does not establish ownership or transfer funds.</p>'+
   row('Original wallet · '+b.network,display(b.network,b.wallet))+row('Nominated replacement · control unverified',display(b.network,b.replacement))+
   row('Claimed migration cutoff (UTC)',iso(b.cutoff))+row('Registration root',b.record.pin.root)+
   row('Submitted reference · '+(ic?'ICP':o.asset),ic?e.id:o.id)+(ic?'':row('Claimed block',o.block))+
   (published?row('Share this link',url)+btn('copyClaim','Copy claim link'):'')+
   btn('saveClaim','Download public proof & evidence','plain wide')+
   '<h3>Check history independently</h3><p>Use records preserved before the migration cutoff. Do not copy the values above as your source of trust. ETH and SOL checks contact network providers. If unavailable, history remains unchecked.</p>'+
   field('pinRoot','Independently trusted registration root')+field('pinCut','Independent UTC cutoff (YYYY-MM-DDTHH:mm:ssZ)')+
   (ic?'':field('pinBlock','Trusted block hash containing the transaction'))+
   btn('checkHistory','Check inclusion and cutoff','wide')+'<div id="historyResult" role="status"></div>'+
   (!published&&cfg.claims?warning+'<p>Public disclosure is permanent. Anyone may link your wallet, replacement, registration, original signature, opening and evidence. The password and encrypted backup stay on this device.</p>'+field('ack','Type PUBLISH MY CLAIM to confirm')+btn('postClaim','Publish public recovery claim','primary wide'):'')+
   (cfg.claims?btn('competing','Find other submissions for this wallet','plain wide')+'<div id="matches"></div>':'')+home);
  on('saveClaim',()=>download('Nice-claim-'+digest(b).slice(0,16)+'.json',b));
  if(published)on('copyClaim',async()=>{await navigator.clipboard.writeText(url);note('Claim link copied.')});
  if(cfg.claims)on('competing',()=>search(b.network,b.wallet));
  const clear=()=>{$('historyResult').textContent='History unchecked.'};
  for(const k of ['pinRoot','pinCut','pinBlock'])if($(k))$(k).oninput=clear;
  on('checkHistory',async()=>{
   clear();
   const time=val('pinCut');
   ok(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(time),'Use UTC, including seconds and Z.');
   const date=await historyCheck(cfg,b,val('pinRoot'),Date.parse(time)/1000,ic?'':val('pinBlock'));
   $('historyResult').textContent='Inclusion checked. Recorded time '+date+' precedes your supplied cutoff. This relies on your independent checkpoint.';
  },'Checking historical evidence…');
  if($('postClaim'))on('postClaim',async()=>{
   ok(val('ack')==='PUBLISH MY CLAIM','Type PUBLISH MY CLAIM to confirm.');
   const mode=await api.status();ok(mode==='open'||mode===b.cutoff,'Posting unavailable. Keep your files and try again later.');
   ok(confirm('Have you confirmed your network requests a public claim for migration? Permanently reveal this wallet, signed declaration, opening and evidence? This does not move funds.'),'Cancelled.');
   $('postClaim').disabled=true;
   let slot;
   try{slot=await api.publish(b)}catch{throw Error('Publication uncertain. Search this wallet before retrying.')}
   history.replaceState(null,'',link(slot,b));
   let saved;
   try{saved=await api.get(slot,digest(b))}catch{throw Error('Board returned claim #'+slot+'. Could not reload it. Save this URL and check it before posting again.')}
   await show(saved,slot,undefined,true);
  },'Submitting public claim…');
 }
 async function search(n,w){
  const key=hexOf(walletIndex(n,w));
  $('matches').replaceChildren();
  const list=await api.search(n,w);
  $('matches').innerHTML='<p>'+list.length+' unverified submissions. Check each separately. Multiple entries may conflict or duplicate another claim.</p>';
  for(const {id,at} of list){
   const button=document.createElement('button');
   button.textContent='#'+id+' · '+at;button.className='plain wide';
   button.onclick=()=>act(async()=>{
    const b=await api.get(id);await show(b,id,key);history.replaceState(null,'',link(id,b));
   },'Checking submitted proof…');
   $('matches').append(button);
  }
 }
 const route=location.hash.match(/^#claims\/(\d{1,4})\/([0-9a-f]{128})$/);
 if(route){
  panel('<h2>Checking public claim</h2>'+home);
  return act(async()=>show(await api.get(+route[1],route[2]),+route[1]),'Loading and verifying the public signature…');
 }
 panel('<small>PUBLIC RECOVERY</small><h2>Post-quantum migration</h2>'+warning+
  '<p>Only here to register? <a href="#create">Register a commitment</a>. You do not need to post a claim.</p>'+
  (cfg.claims?btn('openClaim','My network requested proof — prepare a claim','primary wide')+'<div id="compose"></div><h3>Search by original wallet</h3><p class="sub">Search sends a deterministic wallet hash to ICP. Anyone can search a known address.</p>'+network('searchNet')+field('searchAddr','Wallet address')+btn('findClaim','Search public claims','wide')+'<div id="matches"></div>':'<p class="note">Public posting is disabled in this build.</p>')+
  '<h3>Review a saved public proof</h3>'+upload('claimFile','Public claim JSON only')+btn('reviewClaim','Check signature locally','wide'));
 on('reviewClaim',async()=>show(await read('claimFile')));
 if(!cfg.claims)return;
 on('findClaim',()=>search(net[val('searchNet')],val('searchAddr')));
 on('openClaim',async()=>{
  $('compose').replaceChildren();
  const mode=await api.status();
  ok(mode,'Posting unavailable on this board. You can still register a commitment while your wallet signatures are trusted. Keep your backup private.');
  $('compose').innerHTML='<h3>Prepare a public claim</h3>'+(mode==='open'?'<p>Enter the deadline for eligible registrations from your network’s official instructions. If you cannot find it, wait. Nice does not set or confirm this date.</p>'+field('networkCutoff','Official cutoff in UTC (YYYY-MM-DDTHH:mm:ssZ)'):'<p>Board cutoff '+iso(mode)+'</p>')+'<p>Use a direct or sponsored receipt with the original backup. This discloses the selected wallet signature, opening, registration and transaction details. Other registrations in the same backup may become linkable. Never enter a wallet seed.</p>'+
   network('claimNet')+field('claimAddr','Registered wallet')+field('replacement','Optional replacement on the same network')+
   upload('backupClaim','Encrypted Nice backup')+upload('receiptClaim','Direct or sponsored chain evidence')+field('passClaim','Backup password','password')+btn('generateClaim','Generate locally and review','primary wide');
  on('generateClaim',async()=>{
   const stamp=mode==='open'?val('networkCutoff'):'';
   const cutoff=mode==='open'?Date.parse(stamp)/1000:mode;
   if(mode==='open')ok(Number.isInteger(cutoff)&&cutoff>0&&iso(cutoff).replace('.000Z','Z')===stamp&&cutoff<=Date.now()/1000,'Enter an official UTC cutoff that has already passed, for example 2025-01-01T00:00:00Z.');
   const password=$('passClaim').value;$('passClaim').value='';
   const s=statement(net[val('claimNet')],val('claimAddr'),val('replacement'),cutoff);
   const b=await compute({op:'public-claim',file:await read('backupClaim'),challenge:s,response:await read('receiptClaim'),password});
   await show(b);
  },'Signing locally. Nothing has been published.');
 });
}
