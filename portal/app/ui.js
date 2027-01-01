import {support} from './support.js';
import {connect as getBoard,chains as boardChains} from '../sponsor/client.js';
import {loadBatch,submit as shareBatch} from '../community/refs.js';
let communityBatch=null;
async function communityPage(){
 const ic=await getBoard(cfg.sponsor);
 const [sealed,count]= (await ic.status()).split('|').map(Number);
 panel('<small>COMMUNITY PUBLICATION</small><h2>Sponsor a sealed batch</h2><p>'+sealed+' sealed, '+count+' commitments waiting for the next seal.</p>'+
 (sealed?field('batchN','Sealed batch number','number',String(sealed))+btn('openBatch','Check batch root')+'<div id="selectedBatch"></div>':'<p>No sealed batches yet. No payment is needed.</p>')+btn('homeBatch','Back to registration','plain wide'));
 on('homeBatch',()=>{reset();start()});
 if(!sealed)return;
 $('batchN').oninput=()=>$('selectedBatch').replaceChildren();
 on('openBatch',async()=>{
  const n=Number(val('batchN'));ok(n<=sealed,'Batch has not sealed.');
  const b=await loadBatch(ic,n);
  $('selectedBatch').innerHTML='<h3>Batch #'+n+' &middot; '+b.count+' commitments</h3><code>'+b.root+'</code><p>Root recomputed from the public list. '+b.suggestions.length+' unverified community references. Publishing publicly links your payer. The automatic worker may also pay for the same batch. No reimbursement.</p>'+boardChains.map((c,i)=>btn('pay'+c,c+(b.official[i]?' - check existing transaction':' - publish or verify'),'wide')).join('');
  for(const c of boardChains)on('pay'+c,()=>{reset();asset=c;communityBatch=b;publish()});
 },'Checking sealed commitments.');
}
async function approveBatch(){
 const b=communityBatch;
 if(!b)return true;
 const current=await loadBatch(await getBoard(cfg.sponsor),b.n);
 ok(current.root===b.root,'Batch changed.');
 ok(!current.official[boardChains.indexOf(asset)],'The automatic publisher already recorded this network. Verify the existing transaction instead.');
 const pending=current.suggestions.filter(x=>x.split('|')[1]===asset).length;
 return confirm('Publish batch #'+b.n+' on '+asset+'? '+pending+' community references already listed. Your payment is public and may duplicate a pending transaction. No reimbursement.');
}
function communityDone(e){
 const b=communityBatch,c=asset;
 panel('<h2>Batch #'+b.n+' checked on '+c+'</h2><code>'+esc(e.id??e.observation.id)+'</code><p>Save your evidence. Sharing adds a public transaction reference for others to check. The automatic worker continues independently.</p>'+btn('saveBatch','Download evidence')+btn('shareBatch','Share public reference','primary wide')+btn('backBatch','Back to batches','plain wide'));
 on('saveBatch',()=>download('Nice-batch-'+b.n+'-'+c+'.json',e));
 on('backBatch',()=>{reset();return communityPage()});
 on('shareBatch',async()=>{
  if(!confirm('Share the public batch root, network, transaction ID and applicable publisher address?'))return;
  ok(c!=='ETH'||e.spec.to===PUBLIC_SETTINGS.contract,'Expected the official Nice contract.');
  await shareBatch(cfg,b.n,b.root,c,e);$('shareBatch').disabled=true;note('Reference listed for independent verification.');
 },'Sharing public transaction reference.');
}
import {sponsorUI} from '../sponsor/ui.js';
import {pack,check as checkArchive,recordOf} from '../vault/format.js';
import {capture} from '../vault/capture.js';
const vaultBtns=()=>'<h3>Keep an offline copy</h3><p>Save an archive and the standalone verifier. The archive contains public registration data and may link activity. Keep the encrypted backup separately. ETH and SOL proof retrieval contacts providers.</p>'+btn('archive','Build evidence archive','primary wide')+btn('verifier','Save offline verifier','plain wide')+'<div id="archiveStatus" role="status"></div>';
function vaultActions(source){
 on('verifier',()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([atob(OFFLINE_HTML)].map(s=>Uint8Array.from(s,c=>c.charCodeAt(0))),{type:'text/html'}));
  a.download='Nice-Verifier.html';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000);
 });
 on('archive',async()=>{
  $('archiveStatus').replaceChildren();
  const [f,data]=await source(),receipt=data.format==='Nice-snapshot-1'?data.evidence:data,e=receipt.record?receipt.evidence:receipt;
  const asset=e.observation?.asset;
  pack(f,receipt);
  const proof=data.format==='Nice-snapshot-1'?data.proof:['ETH','SOL'].includes(asset)?await capture(e,cfg.endpoints[asset]):null;
  const bundle=pack(f,receipt,proof);
  const {root,key,asset:chain}=await checkArchive(bundle);
  download('Nice-'+chain+'-'+root.slice(0,16)+'.archive.json',bundle);
  $('archiveStatus').textContent='Archive checked locally. Preserve an independent checkpoint separately. Reference only · '+key;
  $('archiveStatus').style.overflowWrap='anywhere';
 },'Preparing evidence for offline review…');
}
import {claims} from '../claims/ui.js';
import {command,fetchAuthorization} from './delegated.js';
import {anchorICP,receiptICP,verifyICP} from './ic.js';
import {verifyDoge,verifyLTC} from './bitcoin.js';
import {canonical} from '../client.js';
import {net,inspect,makeChallenge} from './core.js';
import {requireOk as ok} from '../codec.js';
import {connect,solWallets} from './wallets.js';
import {providers} from '../readers.js';
import {verifyBTC,fund,choices} from './bitcoin.js';
import {diagnoseSol,findSol,spec,observe,coordinate,pathCheck,ref,checksum} from './network.js';

const $=id=>document.getElementById(id),val=id=>$(id).value.trim();
const names={BTC:'Bitcoin',ETH:'Ethereum',SOL:'Solana',ICP:'ICP'};
const assets=['BTC','ETH','SOL'],networks=Object.keys(names);
const manual=()=>asset==='ICP';
const icons={
 ICP:'<defs><linearGradient id="ic-left" x1="0" y1="0" x2=".38" y2="1"><stop stop-color="#442682"/><stop offset="1" stop-color="#ed1e79"/></linearGradient><linearGradient id="ic-right" x1="0" x2=".92" y2=".56"><stop stop-color="#ee3923"/><stop offset="1" stop-color="#fbb03b"/></linearGradient></defs><g transform="translate(0 8) scale(.066)"><path fill="url(#ic-left)" d="M0 121C0 58 55 0 118 0L118 48C83 48 47 84 47 121S83 195 118 195C155 195 192 144 242 89L273 124C221 184 175 243 118 243C55 243 0 184 0 121Z"/><path fill="url(#ic-right)" d="M211 118C260 62 309 0 366 0C430 0 484 57 484 121S430 243 366 243V195C402 195 437 158 437 121S402 48 366 48C330 48 288 102 242 154Z"/><path fill="#29abe2" d="M3 93C14 43 65 0 118 0C216 0 304 201 403 201C439 201 470 181 481 150C470 201 419 243 366 243C268 243 180 42 81 42C45 42 14 62 3 93Z"/></g>',
 BTC:'<circle cx="16" cy="16" r="16" fill="#f79a16"/><text x="16" y="23" font-size="21" font-weight="bold" text-anchor="middle" fill="white" transform="rotate(13 16 16)">₿</text>',
 ETH:'<circle cx="16" cy="16" r="16" fill="#5c74de"/><path fill="#fff" d="M16 4L9 16l7 4 7-4zM9 18l7 10 7-10-7 4z"/><path fill="#becafa" d="M16 4v16l7-4zM16 22v6l7-10z"/>',
 SOL:'<circle cx="16" cy="16" r="16" fill="#141629"/><path fill="#66efd3" d="M10 8h16l-4 4H6z"/><path fill="#9c9aff" d="M6 14h16l4 4H10z"/><path fill="#c16bff" d="M10 20h16l-4 4H6z"/>'
};
import {installSolReader} from '../readers.js';
import {viaICP} from '../sol-relay/client.js';
let cfg=PUBLIC_SETTINGS;
if(cfg.relay)installSolReader(viaICP(cfg.relay));
if(location.origin==='http://127.0.0.1:8764'){
 cfg.endpoints.SOL=['https://solana-rpc.publicnode.com','https://api.mainnet.solana.com'];
 cfg.solFallback='';
}
let worker,asset='BTC',rows=[],messages=[],file=null,evidence=null,psbt=null,stage=1,wallet=null,mode='create',busy=false,attempted=false;
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const btn=(id,label,style='')=>'<button id="'+id+'" class="'+style+'">'+label+'</button>';
const field=(id,label,type='text',value='')=>'<label>'+label+'<input id="'+id+'" type="'+type+'" autocomplete="off" value="'+esc(value)+'"></label>';
const upload=(id,label)=>field(id,label,'file');
const note=(m,error=false)=>{const n=$('notice');n.textContent=m;n.hidden=!m;n.className=error?'error':''};
function download(name,obj){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000);
}
async function read(id){
 const f=$(id).files[0];ok(f&&f.size<=4*1024*1024,'Choose a JSON file under 4 MB.');
 return JSON.parse(await f.text());
}
function compute(data){
 if(!worker)worker=new Worker(URL.createObjectURL(new Blob([WORKER_SOURCE],{type:'text/javascript'})));
 return new Promise((resolve,reject)=>{
  worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.value);
  worker.onerror=()=>reject(Error('Local cryptography worker failed. Use a current browser with Web Crypto.'));
  worker.postMessage(data);
 });
}
async function act(fn,msg){
 if(busy)return;
 busy=true;document.body.classList.add('busy');$('stage').inert=true;note(msg||'Working locally…');
 try{await fn();if($('notice').textContent===(msg||'Working locally…'))note('')}
 catch(e){note(e.message||'Check the wallet, files and network settings.',true);$('notice').scrollIntoView({block:'nearest'})}
 finally{busy=false;document.body.classList.remove('busy');$('stage').inert=false}
}
const on=(id,fn,msg)=>$(id).onclick=()=>act(fn,msg);
function panel(html){$('stage').innerHTML=html;note('')}
function reset(){communityBatch=null;
 worker?.terminate();worker=null;rows=[];messages=[];file=null;wallet=null;psbt=null;evidence=null;attempted=false;solReceipt=null;stage=1;
}
function side(){
 $('side').innerHTML=mode==='create'?'<h3>Registration</h3><div class="steps">'+['Select your wallets','Sign & save backup','Publish & verify'].map((x,i)=>'<div class="step '+(stage===i+1?'active':'')+'"><b>'+(stage>i+1?'✓':i+1)+'</b>'+x+'</div>').join('')+'</div><div class="rule"></div><div class="row"><span>Nice service fee</span><span class="amount">$0</span></div><p class="sub">Network fees apply when publishing.</p>':'<h3>Privacy first</h3><p>Keep your password and recovery backup on a trusted device. Never enter a wallet seed phrase.</p><p class="sub">Verification of a historic claim requires a trusted pre-migration checkpoint.</p>';
}
function coins(){
 return '<div class="coins">'+networks.map(a=>'<button class="coin '+(a===asset?'active':'')+'" data-asset="'+a+'" aria-pressed="'+(a===asset)+'"><svg viewBox="0 0 32 32" aria-hidden="true">'+icons[a]+'</svg>'+names[a]+'</button>').join('')+'</div>';
}
function pick(render){
 for(const b of document.querySelectorAll('[data-asset]'))b.onclick=()=>{if(!busy&&b.dataset.asset!==asset){asset=b.dataset.asset;wallet=null;psbt=null;render()}};
}
function walletChoice(){
 return asset==='SOL'?'<label>Solana wallet<select id="solWallet">'+(solWallets.map((w,i)=>'<option value="'+i+'">'+esc(w.name)+'</option>').join('')||'<option value="0">Detect wallet on connect</option>')+'</select></label>':'';
}
const linkWallet=()=>connect(asset,Number($('solWallet')?.value||0));
function add(address,account){
 const w=canonical(net[asset],address,true);
 ok(!rows.some(r=>r.w.network===w.network&&r.w.wallet===w.wallet),'Address already added.');
 ok(rows.length<8,'Eight addresses per order.');
 rows.push({w,account,address,asset,kind:asset==='ICP'&&val('icKind')!=='direct'?val('icKind'):null});start();
}
const appDomains={NNS:'nns.ic0.app',OISY:'oisy.com'};
function icChoice(){
 return '<label>ICP signer<select id="icKind"><option value="NNS">NNS · Internet Identity</option><option value="OISY">OISY · Internet Identity</option><option value="direct">Direct key · offline</option></select></label><div id="icHelp"></div>';
}
function icHelp(){
 const kind=val('icKind'),name='nice-'+kind.toLowerCase(),domain=appDomains[kind];
 $('add').disabled=!!domain&&!PUBLIC_SETTINGS.anchor;
 $('icHelp').innerHTML=domain?
  (!PUBLIC_SETTINGS.anchor?'<p class="note warn">Internet Identity registration needs the Nice ICP log. It is not deployed in this build.</p>':
  '<p>Use a trusted computer. Linking grants the local ICP CLI a session for your '+kind+' identity. Only link once. If already linked, skip the first command.</p><code>icp identity link web '+name+' --app '+domain+' --storage password</code><code>icp identity principal --identity '+name+'</code><p>Compare the principal with '+kind+' before adding it. The proof covers this ICP principal only. The app name is a setup aid. Use the principal, not the ledger account ID. Never paste your session, key or password here.</p>'):
  '<p>Direct Ed25519 or secp256k1 principal only. Use the offline signing helper with a direct key. Never export a session key.</p>';
}
function authPanel(r,i){
 const cmd=command(PUBLIC_SETTINGS.anchor,'nice-'+r.kind.toLowerCase(),r.w.wallet,messages[i]);
 return '<h3>'+r.kind+' · ICP principal</h3><pre>'+esc(messages[i])+'</pre><p>Check the declaration. This update sends the principal and a declaration digest to the Nice log. It records authorization on ICP and does not transfer tokens. Only run for a recovery key you created. Keep this tab open.</p><code>'+esc(cmd)+'</code>'+
 btn('cmd'+i,'Copy authorization command','tiny')+field('receipt'+i,'Paste the 24-character receipt ID or the full Candid reply')+
 btn('auth'+i,'Verify ICP authorization','primary')+'<p id="authState'+i+'" role="status"></p><input type="hidden" id="sig'+i+'">';
}
function start(){
 stage=1;side();
 panel('<div class="row"><small>STEP 01 / 03</small><span class="tag">Mainnet</span></div><h2>Choose a wallet network</h2><p>Connect your wallet or sign manually. Never enter a seed phrase.</p>'+coins()+walletChoice()+
 (manual()?icChoice():btn('connect','Connect '+(asset==='BTC'?'UniSat':names[asset]+' wallet')+' &nbsp; ↗','primary wide'))+
 '<details '+(manual()?'open':'')+'><summary>Use an address instead</summary>'+field('address',asset==='BTC'?'Native SegWit address (bc1q)':asset==='ICP'?'ICP principal':names[asset]+' address')+btn('add','Add address')+'</details>'+
 (rows.length?'<div class="rule"></div>'+rows.map((r,i)=>'<div class="row"><small>'+r.asset+'</small>'+btn('remove'+i,'Remove','tiny')+'</div><code>'+esc(r.address)+'</code>').join('')+
 '<p class="sub">Every address must sign. Grouping them can link your wallets. Choose a separate order for privacy.</p>'+btn('prepare','Prepare '+rows.length+' declaration'+(rows.length>1?'s':'')+' →','primary wide'):'')+
 '<div class="rule"></div><div class="row"><span class="sub">Already have a backup?</span>'+btn('resume','Resume registration →','plain')+'</div>');
 if(!rows.length&&cfg.sponsor){$('stage').insertAdjacentHTML('beforeend',btn('batches','Sponsor a sealed batch','plain wide'));on('batches',communityPage,'Reading sponsored queue.')}
 pick(start);if(asset==='ICP'){$('icKind').onchange=icHelp;icHelp()}
 if(!manual())on('connect',async()=>{const w=await linkWallet();add(w.address,w)},'Waiting for wallet access…');
 on('add',()=>{if(asset==='ICP'&&val('icKind')!=='direct')ok(PUBLIC_SETTINGS.anchor,'ICP log not configured');add(val('address'))});
 rows.forEach((r,i)=>on('remove'+i,()=>{rows.splice(i,1);start()}));
 on('resume',resume);
 if(rows.length)on('prepare',async()=>{
  messages=await compute({op:'prepare',wallets:rows.map(r=>r.w)});sign();
 },'Generating independent recovery keys on this device. Keep the tab open…');
}
function sign(){
 stage=2;side();
 panel('<small>STEP 02 / 03</small><h2>Authorize your recovery key</h2><p>Sign each exact declaration. NNS and OISY use a separate ICP authorization update. Other wallets sign a message. Check that the address and message match your wallet.</p>'+
 rows.map((r,i)=>r.kind?authPanel(r,i):'<h3>'+names[r.asset]+'</h3><pre>'+esc(messages[i])+'</pre><div class="row">'+btn('copy'+i,'Copy declaration','tiny')+(r.asset==='ICP'?btn('request'+i,'Save declaration JSON','tiny'):'')+(r.account?btn('sign'+i,'Sign in wallet','primary'):'')+'</div><label>Signature · '+(r.asset==='BTC'?'BIP-322 simple':r.asset==='ETH'?'personal_sign hex':r.asset==='ICP'?'DER.signature · node native/sign-icp.mjs key.pem declaration.json':'base64')+'<textarea id="sig'+i+'" rows="2" spellcheck="false"></textarea></label>').join('')+
 '<div class="rule"></div><h3>Encrypt your backup</h3><p>Use a unique password of 16–512 characters. Nobody can reset it. Keep it away from the backup file.</p>'+field('pass','Backup password','password')+field('confirm','Repeat password','password')+
 btn('seal','Check signatures & encrypt →','primary wide')+btn('restart','Discard draft','plain'));
 rows.forEach((r,i)=>{
  if(r.kind){
   const cmd=command(PUBLIC_SETTINGS.anchor,'nice-'+r.kind.toLowerCase(),r.w.wallet,messages[i]);
   on('cmd'+i,async()=>{await navigator.clipboard.writeText(cmd);note('Command copied. Review in Ubuntu.')});
   $('receipt'+i).oninput=()=>{$('sig'+i).value='';$('authState'+i).textContent=''};
   on('auth'+i,async()=>{
    const id=parseReceipt(val('receipt'+i));
    $('sig'+i).value=await fetchAuthorization(PUBLIC_SETTINGS.anchor,r.w.wallet,messages[i],id);
    $('authState'+i).textContent='Principal and declaration verified against the certified log.';
   },'Checking the ICP certificate.');return;
  }
  if(r.asset==='ICP')on('request'+i,()=>download('declaration.json',{declaration:messages[i]}));
  on('copy'+i,async()=>{await navigator.clipboard.writeText(messages[i]);note('Copied exact message.')});
  if(r.account)on('sign'+i,async()=>{$('sig'+i).value=await r.account.sign(messages[i])},'Review the message in your wallet…');
 });
 on('restart',()=>{reset();start()});
 on('seal',async()=>{
  const password=$('pass').value;
  ok(password.length>=16&&password.length<=512&&password===$('confirm').value,'Use two identical passwords of 16–512 characters.');
  file=await compute({op:'seal',signatures:rows.map((r,i)=>val('sig'+i)),password});
  worker.terminate();worker=null;asset=rows[0].asset;wallet=rows[0].account;messages=[];saved();
 },'Checking every signature, encrypting and testing the backup locally…');
}
function saveBackup(){download('Nice-'+file.pin.root.slice(0,12)+'.json',file)}
function saved(){
 panel('<small>STEP 02 / 03</small><h2>Save the encrypted backup</h2><p>Keep the full JSON file. It contains your encrypted Nice recovery seed and signed declarations. Save your password separately. The public hash below cannot unlock or replace the file.</p><code>'+file.pin.root+'</code>'+btn('download','Download backup ↓','primary wide')+
 '<label><input type="checkbox" id="kept">I saved the backup and my password separately.</label>'+btn('next','Continue to publishing →','wide')+'<p class="sub">The final commitment still needs publication. Any ICP authorization is a separate record.</p>');
 $('next').disabled=true;let downloaded=false;
 const update=()=>$('next').disabled=!downloaded||!$('kept').checked;
 $('kept').onchange=update;
 on('download',()=>{saveBackup();downloaded=true;update()});
 on('next',publish);
}
function resume(){
 panel('<h2>Resume registration</h2><p>Load a Nice backup or public record. Only the public checkpoint is used here. Check your wallet history before sending another transaction.</p>'+upload('backup','Nice JSON file')+btn('load','Load checkpoint','primary')+btn('back','Back','plain'));
 on('back',start);on('load',async()=>{const data=await read('backup');inspect(data);file=data;wallet=null;rows=[];publish()});
}
let solReceipt=null;
function offerSponsor(){
 if(communityBatch){
  $('record').hidden=true;
  $('stage').insertAdjacentHTML('afterbegin','<div class="note warn">Community batch #'+communityBatch.n+' &middot; Save the transaction ID. Return to this batch to check it later. Duplicate fees are possible.</div>');
  return;
 }
 if(!cfg.sponsor)return;
 $('stage').insertAdjacentHTML('afterbegin','<div class="note"><strong>Prefer sponsored publication?</strong><p>Send just the public root for a daily batch on ICP, Bitcoin, Ethereum and Solana. No wallet payment.</p>'+btn('sponsor','Review sponsored option','wide')+'</div>');
 on('sponsor',()=>sponsorUI({cfg,id:cfg.sponsor,file,download,on,btn,panel,esc,$,back:publish,note}));
}
function extraPublish(root){
 const target=PUBLIC_SETTINGS.anchor;
 panel('<small>STEP 03 / 03</small><h2>Publish on '+names[asset]+'</h2>'+coins()+btn('record','Download public record','plain')+
 (target?'<p>Only the public commitment goes to the sponsored ICP log. The operator pays cycles. Keep the receipt ID and preserve independent history.</p><code>'+esc(target)+'</code><code>'+root+'</code>'+btn('submitIC','Publish public root on ICP','primary')+field('icId','Existing ICP receipt ID')+btn('readIC','Check certificate and download evidence'):'<p>ICP log deployment pending. Choose another publication network above. Your ICP declaration remains valid.</p>')+
 (communityBatch?'':vaultBtns())+btn('again','Finish & clear this session','plain'));
 if(!communityBatch)vaultActions(async()=>{ok(evidence?.format==='Nice-ICP-1'&&evidence.root===root,'Check your ICP certificate first.');return [file,evidence]});
 pick(publish);offerSponsor();on('again',()=>{reset();start()});on('record',()=>download('Nice-public.json',inspect(file)));
 if(target){
  const save=async()=>{
   const id=val('icId'),e=await receiptICP(target,root,id);
   evidence=e;if(communityBatch)return communityDone(e);download('ICP-'+id+'.evidence.json',e);note('Registered on ICP. Check that the evidence downloaded. Keep it with your encrypted backup and save the password separately. You can finish now.');
  };
  on('readIC',save);
  $('submitIC').disabled=attempted;
  on('submitIC',async()=>{
   ok(!attempted&&!val('icId'),'Check your existing receipt instead.');
   if(!confirm('Publish this public root permanently on ICP?'))return;
   if(communityBatch&&!await approveBatch())return;
   attempted=true;$('submitIC').disabled=true;
   const id=await anchorICP(target,root);$('icId').value=id;
   download('ICP-'+id+'.reference.json',{root,canisterId:target,id});
   await save();
  });
 }
}
function publish(){
 stage=3;side();const root=communityBatch?.root??file.pin.root;
 if(manual())return extraPublish(root);
 const previous=rows.find(r=>r.asset===asset);
 wallet=wallet||previous?.account;
 const savedSol=asset==='SOL'&&solReceipt?.root===root?solReceipt:null;
 panel('<small>STEP 03 / 03</small><h2>Publish the commitment</h2><p>Publish the commitment while your wallet signatures are still trusted. Keep your recovery proof private.</p><p>Only this public root goes on chain. The publisher pays network fees. It may be a different wallet from the signer.</p><code>'+root+'</code>'+btn('record','Download public record','tiny')+coins()+walletChoice()+
 (asset!=='BTC'?field('publisher','Publisher address', 'text',savedSol?.publisher||wallet?.address||previous?.address||''):'')+
 btn('link',wallet?'Change publisher':'Connect publisher','plain')+
 (asset==='BTC'?'<details open><summary>Choose Bitcoin funding</summary><p>Use a separate payment account. Nice cannot detect inscriptions, runes or other collectibles. Only use ordinary BTC.</p><p class="sub">Finding outputs shares this address with both Bitcoin providers. You can also enter the details below manually.</p>'+btn('findCoins','Find confirmed outputs')+'<div id="coinsFound"></div><p>Choose one confirmed output from your connected bc1q address. All change goes back to that address. Verify the fee in your wallet.</p>'+field('utxo','Funding transaction ID')+'<div class="line">'+field('index','Output index','number','0')+field('fee','Total fee in sats','number')+'</div>'+btn('fund','Check input & prepare PSBT')+'<div id="preview"></div></details>':'')+
 '<div class="actions">'+btn('show','Show exact request')+btn('send','Review in wallet ↗','primary')+'</div><div id="raw"></div>'+
 '<div class="note warn">Real mainnet transaction. Check every field before approval. If you already submitted, verify the existing transaction below.</div>'+
 (asset==='SOL'?'<p class="sub">Your wallet fills this after you approve the publication transaction. Already approved? Search the last 100 transactions. Both providers will see the publisher address.</p>'+btn('findSol','Find existing transaction'):'')+
 field('txid',asset==='SOL'?'Transaction signature':'Transaction ID','text',savedSol?.id||'')+btn('verify','Verify on two providers','primary wide')+
 (communityBatch?'':btn('manualCheck','Check it myself & continue','plain wide')+'<div id="manualReview"></div>')+
 '<p class="sub">Use Settings for network providers. Wait for '+(asset==='BTC'?'six confirmations':'finality')+'. You can return later with your backup and transaction ID.</p>'+btn('again','Start another order','plain'));
 pick(publish);offerSponsor();
 const readiness=()=>{
  const missing=asset==='ETH'&&!cfg.contract?'Ethereum deployment is pending. Set the verified Nice contract in Settings.':
   cfg.endpoints[asset].length!==2?'Before sending, set two browser-compatible '+names[asset]+' providers in Settings.':'';
  $('send').disabled=!!missing||attempted||!!val('txid');
  $('verify').disabled=!!missing;
  $('availability').textContent=missing;
  $('availability').hidden=!missing;
 };
 const availability=document.createElement('p');
 availability.id='availability';availability.className='note warn';
 $('raw').before(availability);
 $('options').onclose=()=>{if(availability.isConnected)readiness()};
 readiness();
 $('txid').oninput=readiness;
 const address=()=>asset==='BTC'?'':val('publisher');
 const plan=()=>spec(asset,root,address(),cfg.contract);
 if($('manualCheck'))on('manualCheck',()=>{
  const id=val('txid'),publisher=address(),request=plan();
  ok(asset==='ETH'?/^0x[a-f0-9]{64}$/.test(id):asset==='BTC'?/^[a-f0-9]{64}$/.test(id):/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(id),'Enter the transaction ID from your wallet history first.');
  const link=({ETH:'https://etherscan.io/tx/',BTC:'https://mempool.space/tx/',SOL:'https://explorer.solana.com/tx/'})[asset]+id;
  const details=asset==='ETH'?'<p>Check that the transaction succeeded and is finalized. In Logs, find the Committed event from this contract. Compare its publisher and both data words in order. A wallet may route through a different destination.</p><code>'+esc(request.to)+'</code><p>Publisher</p><code>'+esc(request.from)+'</code><p>High and low words</p><code>0x'+root.slice(0,64)+'</code><code>0x'+root.slice(64)+'</code>':
   asset==='BTC'?'<p>Check six confirmations and compare the zero-value OP_RETURN script.</p><code>'+request.script+'</code>':'<p>Check finalized success, signer and exact memo.</p><code>'+esc(request.signer)+'</code><code>'+request.memo+'</code>';
  $('manualReview').innerHTML='<h3>Check the transaction yourself</h3><a href="'+link+'" target="_blank" rel="noopener noreferrer">Open transaction in explorer ↗</a>'+details+'<p>Opening the explorer shares your transaction ID with it. You can also use your own node.</p><div class="note warn">This saves a reference only. Nice has not checked inclusion. Keep your encrypted backup and verify later to get chain evidence.</div>'+btn('manualContinue','I checked the details · Continue','wide');
  on('manualContinue',()=>{
   ok(id===val('txid')&&publisher===address()&&root===file.pin.root,'Details changed. Check again.');
   const record=inspect(file),reference={format:'Nice-manual-reference-1',verified:false,asset,id,publisher,root,request};
   panel('<small>DIRECT REGISTRATION</small><h2>Save your records</h2><p>Manually reviewed. Chain verification is pending. Save both files and keep your encrypted backup. Return with your backup and this transaction ID to verify later. Do not send another transaction.</p><code>'+id+'</code>'+btn('saveRef','Download manual reference','primary wide')+btn('public','Download public record','plain wide')+btn('again','Finish & clear session','plain'));
   on('saveRef',()=>download(reference.asset+'.manual-reference.json',reference));
   on('public',()=>download('Nice-public.json',record));
   on('again',()=>{reset();start()});
  });
 });
 const fillId=id=>{
  $('txid').value=id;
  if(asset==='SOL')solReceipt={root,publisher:address(),id};
  readiness();
  $('txid').scrollIntoView({block:'center'});
 };
 if(asset==='SOL')on('findSol',async()=>{
  ok(address(),'Connect the publisher or enter its Solana address first.');
  const id=await findSol(cfg,plan());
  fillId(id);
  note('Found a matching memo. Use Verify on two providers after finalization. No transaction was sent.');
 },'Looking for your commitment without sending a transaction.');
 on('record',()=>download('Nice-public.json',inspect(file)));
 on('show',()=>{$('raw').innerHTML='<pre>'+esc(JSON.stringify(plan(),null,2))+'</pre>'});
 on('link',async()=>{wallet=await linkWallet();psbt=null;if(asset!=='BTC')$('publisher').value=wallet.address;else {$('preview').replaceChildren();$('coinsFound').replaceChildren();$('utxo').value=''};note('Publisher connected · '+wallet.address)});
 if(asset==='BTC')on('findCoins',async()=>{
  ok(wallet,'Connect a UniSat publisher first.');
  psbt=null;$('preview').replaceChildren();$('coinsFound').replaceChildren();
  $('utxo').value='';$('fee').value='';
  const {outputs,fee}=await choices(wallet.address,providers('BTC',cfg.endpoints.BTC));
  $('coinsFound').innerHTML='<label>Confirmed outputs<select id="coinChoice"><option value="">Choose ordinary BTC</option>'+
    outputs.map((o,i)=>'<option value="'+i+'">'+o.value+' sats / '+esc(o.txid.slice(0,12))+':'+o.index+'</option>').join('')+'</select></label><p class="sub">'+
    (fee?'Estimated total fee for a six-block target. Edit it below.':'No estimate within limits. Enter the total fee manually.')+'</p>';
  $('coinChoice').onchange=()=>{
   const o=outputs[val('coinChoice')];psbt=null;$('preview').replaceChildren();
   $('utxo').value=o?.txid??'';$('index').value=o?.index??'';$('fee').value=fee??'';
  };
 },'Looking for matching confirmed outputs.');
 if(asset==='BTC')on('fund',async()=>{
  ok(wallet&&val('index')&&val('fee'),'Connect a UniSat publisher, then enter the funding output and fee.');
  psbt=null;psbt=await fund(root,wallet.address,val('utxo'),Number(val('index')),Number(val('fee')),providers('BTC',cfg.endpoints.BTC));
  $('preview').innerHTML='<p>Miner fee <strong>'+psbt.fee+' sats</strong>. Returning '+psbt.change+' sats to '+esc(psbt.address)+'.</p><details><summary>Inspect unsigned transaction</summary><pre>'+esc(JSON.stringify(psbt,null,2))+'</pre></details>';
 },'Checking the selected output with two providers…');
 if(asset==='BTC')for(const id of ['utxo','index','fee'])$(id).oninput=()=>{psbt=null;$('preview').replaceChildren()};
 on('send',async()=>{
  if(communityBatch){ok(asset!=='ETH'||cfg.contract===PUBLIC_SETTINGS.contract,'Use the official Nice contract.');if(!await approveBatch())return;}
  ok(!attempted&&!val('txid'),'Submission already attempted. Check wallet history and use Verify.');
  if(asset==='SOL'&&!wallet){
   wallet=await linkWallet();
   if(!address())$('publisher').value=wallet.address;
   $('link').textContent='Change publisher';
  }
  ok(wallet,'Connect a publisher first.');const s=plan();
  ok(asset!=='BTC'||psbt,'Prepare the PSBT first.');
  if(asset!=='SOL'&&!confirm('Review a real '+names[asset]+' transaction in your wallet? Network fees apply.'))return;
  try{
   if(asset==='SOL'){
    note('Checking Solana mainnet before opening the wallet...');
    $('notice').scrollIntoView({block:'nearest'});
   }
   const id=await wallet.send(s,cfg,psbt,known=>{attempted=true;if(known)fillId(known)});
   ok(typeof id==='string'&&id.length>0);
   fillId(id);
   note('Wallet reported submission. Save the transaction ID now. Confirmation is pending.');
  }catch(e){
   if(e?.code===4001)attempted=false;
   readiness();
   if(attempted&&asset==='SOL')throw Error('Submission uncertain. Use Find existing transaction or check wallet history. Do not resend. '+(e?.message||'No wallet response.'));
   if(!attempted&&asset==='SOL')throw Error('No transaction sent. '+(e?.message||'Wallet request cancelled.'));
   if(attempted)throw Error('Submission uncertain. Check wallet history before retrying. Enter the transaction ID below to verify. If nothing was sent, reload and resume from the saved backup.');
   throw e;
  }
 },'Waiting for wallet submission. Do not resend…');
 on('verify',async()=>{
  ok(val('txid'),'Enter the transaction ID.');evidence=await observe(cfg,asset,root,address(),val('txid'));done();
 },'Checking mainnet inclusion and confirmation…');
 on('again',()=>{reset();start()});
}
function done(){if(communityBatch)return communityDone(evidence);
 const e=evidence;
 panel('<small>DIRECT REGISTRATION</small><h2>Registration confirmed</h2><p><strong>Last step — download your chain evidence.</strong> Keep it with your encrypted backup. Store the password separately. Then you can finish. No public claim is needed now.</p><p>Two providers agreed on the '+names[e.observation.asset]+' transaction. Download the evidence and preserve an independent checkpoint before any suspected compromise.</p><pre>'+esc(JSON.stringify(e.observation,null,2))+'</pre>'+
 btn('proof','Download chain evidence ↓','primary wide')+btn('public','Download public record ↓','plain')+
 vaultBtns()+'<div class="rule"></div><h3>Optional multichain backup</h3><p>Submitting shares the transaction ID, publisher and root with your configured observer. A separate publisher must fund and sign each additional anchor.</p>'+
 '<div class="actions">'+btn('notify','Submit reference')+btn('path','Check mirrors')+'</div><div id="mirrors"></div>'+btn('again','Finish & clear this session','plain'));
 vaultActions(async()=>[file,evidence]);
 on('proof',()=>download(e.observation.asset+'.evidence.json',e));
 on('public',()=>download('Nice-public.json',inspect(file)));
 on('notify',async()=>{const r=await coordinate(cfg,e,'report');note('Observer reported batch '+r.batch+'. Mirror publication is separate.')});
 on('path',async()=>{
  const record=await coordinate(cfg,e,'path');
  const list=assets.filter(a=>record.refs[a]);
  $('mirrors').innerHTML=list.map(a=>btn('collect'+a,'Check & save '+a+' mirror','wide')).join('')||'<p>Batch sealed. No additional anchors yet.</p>';
  list.forEach(a=>on('collect'+a,async()=>{
   const r=record.refs[a];
   const ev=await observe(cfg,a,record.root,r.publisher,r.id);
   download('Nice-'+a+'-mirror.json',{record,evidence:ev});
  }));
 });
 on('again',()=>{reset();start()});
}
function verifyPage(){
 panel('<small>HISTORICAL CHECK</small><h2>Check a chain receipt</h2><p>Use the public record and a direct or mirrored evidence file. For offline Bitcoin verification, supply a trusted pre-migration block hash from an independent source.</p>'+
 upload('public','Public record or backup')+upload('ev','Chain evidence or saved snapshot')+field('trusted','Trusted Bitcoin block hash · optional')+btn('check','Check inclusion','primary wide')+'<div id="report"></div>'+vaultBtns());
 vaultActions(async()=>[recordOf(await read('public')),await read('ev')]);
 on('check',async()=>{
  $('report').replaceChildren();
  const {pin}=inspect(await read('public')),data=await read('ev');ok(data.format!=='Nice-snapshot-1','For a snapshot use Build evidence archive below, then check it offline.');
  const root=data.record?pathCheck(pin.root,data.record):pin.root;
  const e=data.record?data.evidence:data;ok(e.root===root,'Wrong root');
  if(e.format==='Nice-ICP-1'){
   const date=await verifyICP(PUBLIC_SETTINGS.anchor,root,e);
   $('report').textContent='ICP certificate verified at '+date+'. Compare with an independently preserved pre-migration checkpoint.';return;
  }
  if(e.format==='Nice-LTC-1'){
   ok(!data.record&&val('trusted'),'Supply a trusted Litecoin block hash.');
   verifyLTC(root,e,val('trusted'));$('report').textContent='Litecoin commitment matches the supplied trusted block.';return;
  }
  if(e.format==='Nice-DOGE-1'){
   ok(!data.record&&val('trusted'),'Supply a trusted Dogecoin block hash.');
   verifyDoge(root,e,val('trusted'));$('report').textContent='Dogecoin commitment matches the supplied trusted block.';return;
  }
  if(val('trusted'))verifyBTC(root,e,val('trusted'));
  else{
   const r=ref(e);ok(assets.includes(r.asset),'Unknown chain');
   const seen=await observe(cfg,r.asset,root,r.publisher,r.id);
   ok(['id','asset','time','height','block'].every(k=>seen.observation[k]===e.observation[k]),'Evidence differs');
  }
  $('report').innerHTML='<div class="note">Inclusion checked '+(val('trusted')?'against the supplied block hash':'with two providers')+'. Compare the block with your cutoff before relying on this root. This does not identify the owner.</div><code>'+pin.root+'</code>';
 });
}
function restore(){
 panel('<small>OFFLINE TOOLS</small><h2>Check a wallet claim</h2><p>These challenges are private. Use <a href="#claims">Claims</a> only if your network requests a public proof during migration.</p><p>Use an independently verified pre-migration root. These checks prove access to a recovery credential. They cannot move coins.</p>'+
 '<label>Action<select id="action"><option value="ask">Verifier · issue a challenge</option><option value="reply">Holder · answer a challenge</option><option value="check">Verifier · check a response</option></select></label><div id="fields"></div>');
 const render=()=>{
  const op=val('action');note('');
  $('fields').innerHTML=upload('public',op==='reply'?'Encrypted Nice backup':'Public record')+
   (op==='reply'?'':field('root','Independently verified direct root'))+
   (op==='ask'?'<label>Wallet network<select id="network">'+networks.map(a=>'<option value="'+a+'">'+names[a]+'</option>').join('')+'</select></label>'+field('addr','Wallet address'):upload('challenge','Original challenge'))+
   (op==='reply'?field('password','Backup password','password')+'<p class="note warn">A response reveals the wallet declaration signature and its opening. Share it only with the intended verifier.</p>':op==='check'?upload('response','Holder response'):'')+
   btn('go',op==='ask'?'Save fresh challenge':op==='reply'?'Generate response':'Verify response','primary wide');
  on('go',async()=>{
   const f=await read('public'),publicData=inspect(f);
   if(op!=='reply')ok(val('root')===publicData.pin.root,'Trusted root mismatch');
   if(op==='ask'){download('challenge.json',makeChallenge(publicData.pin,net[val('network')],val('addr')));note('Use this challenge once. Retain your original copy.');return}
   const challenge=await read('challenge');
   if(op==='reply'){
    ok(confirm('Disclose a claim for '+challenge.network+' '+challenge.wallet+' at '+publicData.pin.root+'?'),'Cancelled');
    const password=$('password').value;$('password').value='';
    const response=await compute({op:'prove',file:f,challenge,password});
    download('response.json',response);note('Response created locally. Send only the response file.');
   }else{
    await compute({op:'verify',file:publicData,challenge,response:await read('response')});
    note('Valid response for '+challenge.network+' '+challenge.wallet+'. Retire this challenge. Ownership and chain cutoff are separate checks.');
   }
  },'Checking cryptographic material locally. This can take several minutes…');
 };
 $('action').onchange=render;render();
}
function guide(){
 panel('<h2>How Nice works</h2><p>Register while your wallet signatures are still trusted. Share a public claim only if your network asks for proof during its move to post-quantum signatures. A public claim discloses the original wallet signature and opening.</p><h3>1 · Authorize a recovery key</h3><p>Your browser generates a separate SLH-DSA-SHAKE-256s key. Each wallet signs a declaration. Only a SHA3-512 commitment to the registration is published. Keep the backup and password apart.</p><h3>2 · Establish a date</h3><p>Choose Bitcoin OP_RETURN, an Ethereum event, a Solana memo, or a sponsored ICP log where configured. Verify the receipt, then save the evidence and independent block records. Reusing roots across chains can link activity.</p><h3>3 · Answer a future challenge</h3><p>A verifier checks the pre-migration record and sends a fresh challenge. Use the encrypted backup to respond offline. Your public hash alone is insufficient. Competing claims, stolen backups and legal ownership require separate assessment.</p><h3>Limits</h3><p>Ethereum and Solana chain checks require providers. Bitcoin needs an independent trusted block hash for offline inclusion. ICP certificates attest historical state under the IC trust root. Preserve independent checkpoints. No guarantee of quantum immunity or asset recovery. Pilot software has not been independently audited.</p><a href="#create">Start a registration →</a>');
}
function route(){
 if(busy){history.replaceState(null,'','#'+mode);return}
 const next=location.hash.slice(1).split('/')[0];
 if((rows.length||file)&&!confirm('Leave registration? Unsaved credentials and transaction details will be lost.')){history.replaceState(null,'','#'+mode);return}
 reset();mode=['support','verify','restore','guide','claims'].includes(next)?next:'create';
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+mode));
 $('headline').textContent={support:'Support Nice.',claims:'Recovery claims.',create:'Prove wallet control.',verify:'Verify a record.',restore:'Recovery proof.',guide:'What a commitment proves.'}[mode];
 $('dek').textContent={support:'Keep the website and its services running with ICP cycles.',claims:'A public claim links your wallet to your registration. Check your network’s post-quantum migration instructions first.',create:'Sign a declaration, save your encrypted backup and publish a commitment on your chosen chain.',verify:'Match your commitment to a confirmed transaction or a published batch.',restore:'Prove access to your separate recovery key using a fresh challenge.',guide:'Evidence you can keep even if Nice is unavailable.'}[mode];
 side();({support:()=>support({panel,$,icons,btn}),claims:()=>claims({cfg,names,$,val,on,act,panel,btn,field,upload,read,note,compute,download,esc}),create:start,verify:verifyPage,restore,guide})[mode]();
}
$('settings').onclick=()=>{
 if(busy)return;
 $('urls').innerHTML=field('contract','Ethereum contract · checksummed','text',cfg.contract)+field('observer','Optional observer · HTTPS /observe','url',cfg.observer)+assets.map(a=>'<details><summary>'+names[a]+' providers</summary>'+[0,1].map(i=>field(a+i,(a==='BTC'?'Esplora base URL ':'RPC URL ')+(i+1),'url',cfg.endpoints[a][i]||'')).join('')+'</details>').join('')+'<p id="prefError"></p>';
 $('prefError').insertAdjacentHTML('beforebegin',field('spare','Optional Solana fallback URL','url',cfg.solFallback||'')+'<p class="sub">If a provider is unavailable, the fallback may see public lookup requests. Clear to disable. This test sends no wallet information.</p><button type="button" id="probeSol">Check Solana mainnet access</button>');
 $('probeSol').onclick=async()=>{
  const out=$('prefError'),button=$('probeSol');
  button.disabled=true;out.textContent='Checking Solana mainnet access...';
  try{
   const pair=await diagnoseSol({endpoints:{SOL:[val('SOL0'),val('SOL1')]},solFallback:val('spare')});
   out.textContent=pair.join(' | ');
  }catch(e){out.textContent=e.message}
  finally{button.disabled=false}
 };
 if(PUBLIC_SETTINGS.evmRelay){
  $('urls').insertAdjacentHTML('afterbegin','<label><input type="checkbox" id="useEvm"> Use ICP for Ethereum checks</label><p class="sub" id="evmInfo"></p>');
  $('useEvm').checked=!!cfg.evmRelay;
  $('evmInfo').textContent='Nice relay '+PUBLIC_SETTINGS.evmRelay+' checks the default contract via ICP EVM RPC. On outages, or with custom settings, your browser contacts providers directly. Both routes expose public lookup data to providers.';
 }
 if(PUBLIC_SETTINGS.relay){
  const info=document.createElement('p');
  info.textContent='Nice uses ICP relay '+PUBLIC_SETTINGS.relay+' for the two default Solana sources. Public addresses and transaction lookups may be visible to the relay. Custom endpoints use direct HTTPS.';
  $('urls').prepend(info);
 }
 $('options').showModal();
};
$('cancel').onclick=()=>$('options').close();
$('prefs').onsubmit=e=>{
 e.preventDefault();
 try{
  const next={solFallback:val('spare'),contract:val('contract'),observer:val('observer'),endpoints:{}};
  if(next.contract)ok(checksum(next.contract)===next.contract,'Use a checksummed contract address');
  for(const a of assets){const urls=[val(a+0),val(a+1)].filter(Boolean);if(urls.length)providers(a,urls);next.endpoints[a]=urls}
  if(next.solFallback)for(const url of next.endpoints.SOL)providers('SOL',[url,next.solFallback]);
  cfg={...PUBLIC_SETTINGS,...next,relay:PUBLIC_SETTINGS.relay,evmRelay:PUBLIC_SETTINGS.evmRelay&&$('useEvm').checked?PUBLIC_SETTINGS.evmRelay:undefined};$('options').close();note('Settings updated for this tab only.');
 }catch(e){$('prefError').textContent=e.message}
};

window.addEventListener('hashchange',route);
window.addEventListener('beforeunload',e=>{if(busy||rows.length){e.preventDefault();e.returnValue=''}});
route();

import {mount as mountPublicationStats} from './counter.js';
mountPublicationStats();
