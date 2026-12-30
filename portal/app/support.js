import {intro,attach} from './treasury.js';
import pools from './pools.json' with {type:'json'};
const networks={
 BTC:['Bitcoin','https://mempool.space/address/','Send ordinary BTC on Bitcoin mainnet. Do not send inscriptions or tokens. Outputs below 5,546 sats may be too small to use on their own.'],
 ETH:['Ethereum','https://etherscan.io/address/','Send ETH on Ethereum mainnet only. No tokens, wrapped assets or layer 2 transfers.'],
 SOL:['Solana','https://explorer.solana.com/address/','Send native SOL on Solana mainnet only. Do not send SPL tokens.']
};
const canisters={Registry:'o6mwd-taaaa-aaaah-qvhmq-cai',
 'Sponsorship':'f3sms-niaaa-aaaad-qmseq-cai','Automatic publisher':'4iqnt-ayaaa-aaaag-azmza-cai','Website':'hy6rz-3qaaa-aaaae-qkxeq-cai','ICP log':'grtpc-iyaaa-aaaaa-qh5aq-cai','Solana reads':'vxdhn-3qaaa-aaaac-qhtxq-cai','Claims':'lnub2-xiaaa-aaaai-ra6ta-cai'
};
const sources={
 BTC:['https://blockstream.info/api','https://mempool.space/api'],
 ETH:['https://eth.drpc.org','https://ethereum.public.blockpi.network/v1/rpc/public'],
 SOL:['https://solana-rpc.publicnode.com','https://api.mainnet-beta.solana.com']
};
function valid(b){if(!b)throw Error('Unverified response')}
async function read(u,method,params){
 const r=await fetch(u,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000),
 ...method&&{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}});
 valid(r.ok);const x=await r.json();
 if(!method)return x;
 valid(x.id===1&&!x.error&&x.result!=null);return x.result;
}
async function single(c,u,a){
 if(c==='BTC'){
  const [outputs,height]=await Promise.all([read(u+'/address/'+a+'/utxo'),read(u+'/blocks/tip/height')]);
  valid(Array.isArray(outputs)&&Number.isSafeInteger(height)&&height>0);
  const coins=outputs.filter(o=>o.status.confirmed&&Number.isSafeInteger(o.status.block_height)&&o.status.block_height>0&&height-o.status.block_height>=5)
    .map(o=>{valid(Number.isSafeInteger(o.value)&&o.value>=0);return BigInt(o.value)});
  return [coins.reduce((x,y)=>x+y,0n),coins.reduce((x,y)=>x>y?x:y,0n)];
 }
 if(c==='ETH'){
  const x=await read(u,'eth_getBalance',[a,'latest']);valid(/^0x[0-9a-f]{1,64}$/i.test(x));return [BigInt(x)];
 }
 const x=await read(u,'getBalance',[a,{commitment:'finalized'}]);valid(Number.isSafeInteger(x.value)&&x.value>=0);return [BigInt(x.value)];
}
function units(value,n){
 const x=value.toString().padStart(n+1,'0');
 return (x.slice(0,-n)+'.'+x.slice(-n)).replace(/0+$/,'').replace(/\.$/,'');
}
export async function balance(c){
 const [a,b]=await Promise.all(sources[c].map(u=>single(c,u,pools[c].address)));
 valid(a.join()===b.join());
 const v=a[0];
 const count=c==='BTC'?(a[1]-546n)/5000n:c==='ETH'?v/300000000000000n:v<1000000n?0n:1n+(v-1000000n)/5000n;
 return units(v,{BTC:8,ETH:18,SOL:9}[c])+' '+c+(c==='BTC'?' (6+ confirmations)':'')+' · about '+count.toLocaleString()+' batches at the example fee';
}
function qr(c){
 const {bits}=pools[c];
 const lines=bits.flatMap((row,y)=>[...row].map((bit,x)=>bit==='1'?'M'+(x+4)+' '+(y+4)+'h1v1h-1z':'')).join('');
 return '<svg role="img" aria-label="'+c+' receiving address QR code" viewBox="0 0 41 41" shape-rendering="crispEdges"><rect width="41" height="41" fill="white"/><path d="'+lines+'"/></svg>';
}
export function support({panel,$,icons,btn}){
 const treasury=typeof PUBLIC_SETTINGS==='undefined'?'':PUBLIC_SETTINGS.treasury;
 const cards=Object.entries(networks).map(([c,[name,base,hint]])=>{
  const a=pools[c].address;
  return '<section class="pool"><div class="poolTitle"><svg viewBox="0 0 32 32" aria-hidden="true">'+icons[c]+'</svg><h3>'+name+'</h3><a href="'+base+a+'" rel="noreferrer" target="_blank">History &#8599;</a></div>'+
  '<div class="poolInfo" id="funds'+c+'" aria-live="polite">Balance not loaded</div>'+
  '<details><summary>Donate '+c+'</summary><p>'+hint+'</p><div class="poolBody">'+qr(c)+'<div><strong>'+c+' mainnet address</strong><code>'+a+'</code>'+btn('copy'+c,'Copy address','plain')+'</div></div></details></section>';
 }).join('');
 const primary=['Website','ICP log','Claims','Solana reads','Registry'];
 const services=[...primary,'Sponsorship','Automatic publisher'];
 const purpose=['Serves the Nice website and browser tools.','Records public roots and serves certified witnesses.','Stores public migration claims.','Helps verify Solana transactions.','Maintains the original Nice registry.','Groups public commitments and signs sponsored transactions.','Publishes batches and checks confirmations.'];
 panel('<small>ICP INFRASTRUCTURE</small><h2>Keep Nice online</h2>'+(treasury?intro:'')+'<p>Each service runs on its own ICP canister. Anyone can add cycles to pay for storage and computation. A top-up funds only the service you select.</p>'+
 '<label for="service">Choose a service</label><select id="service"><optgroup label="Core and supporting services">'+services.map((name,i)=>(i===primary.length?'</optgroup><optgroup label="Optional sponsorship">':'')+'<option value="'+i+'">'+name+'</option>').join('')+'</optgroup></select>'+
 '<div class="pool"><p id="purpose"></p><strong>Canister ID</strong><code id="canisterID"></code>'+btn('copyService','Copy ID','plain')+' <a id="inspectService" rel="noreferrer" target="_blank">ICP dashboard &#8599;</a></div>'+
 '<p>Use the canister top-up option in your ICP tools. Check the ID and amount before confirming. An ordinary ICP token transfer does not add cycles.</p>'+
 '<a target="_blank" rel="noreferrer" href="https://docs.internetcomputer.org/guides/canister-management/cycles-management/#topping-up-canisters">Official top-up instructions &#8599;</a>'+
 '<details><summary>Using the ICP command line</summary><p>This example spends 1 trillion cycles from your cycles balance, plus applicable fees. Review the amount before running it.</p><code id="topUp"></code></details>'+
 '<div class="rule"></div><details id="nativePools"><summary>Optional · Sponsor network fees</summary><p>Donations pay for future batches on the network you choose. They are public, irreversible and do not reserve a place in a batch. Nice retains administrative control.</p>'+
 '<div class="note warn">Use your own wallet. Check the network and full address on your device before sending. No wallet connection is needed here.</div>'+
 cards+btn('refreshPools','Check pool balances','primary wide')+'<p class="sub" id="poolStamp">Checks contact two public providers per network and expose your IP address and the pool addresses.</p>'+
 '<details><summary>How estimates work</summary><p>Each estimate covers one network only. Bitcoin uses the largest eligible output at 5,000 sats per batch with 546 sats left for change. Ethereum uses the 0.0003 ETH fee cap. Solana assumes 5,000 lamports per signature and a 0.001 SOL starting threshold per batch. Actual fees, other balances and provider availability can limit publication.</p></details>'+
 '</details>');
 if(treasury)attach($,treasury);
 $('side').innerHTML='<h3>Two separate costs</h3><p>Cycles keep the site and its services running. Each service needs its own balance.</p><p>BTC, ETH and SOL pay for optional sponsored publications. Users can also publish directly using their own wallets.</p>';
 function choose(){
  const i=Number($('service').value),id=canisters[services[i]];
  $('purpose').textContent=purpose[i];
  $('canisterID').textContent=id;
  $('inspectService').href='https://dashboard.internetcomputer.org/canister/'+id;
  $('topUp').textContent='icp canister top-up --amount 1T '+id+' -n ic';
  $('copyService').textContent='Copy ID';
 }
 $('service').onchange=choose;choose();
 $('copyService').onclick=async()=>{
  const id=$('canisterID').textContent,button=$('copyService');
  try{await navigator.clipboard.writeText(id);if(button.isConnected&&$('canisterID').textContent===id)button.textContent='Copied'}
  catch{button.textContent='Select and copy the ID above'}
 };
 for(const c of Object.keys(networks)){
  const button=$('copy'+c);
  button.onclick=async()=>{try{await navigator.clipboard.writeText(pools[c].address);button.textContent='Copied'}catch{button.textContent='Select and copy the address above'}};
 }
 const refresh=$('refreshPools'),stamp=$('poolStamp');
 refresh.onclick=async()=>{
  refresh.disabled=true;
  const results=await Promise.all(Object.keys(networks).map(async c=>{
   const label=$('funds'+c);label.textContent='Checking both providers…';
   try{label.textContent=await balance(c);return true}
   catch{label.textContent='Balance unavailable or providers disagree. Check History.';return false}
  }));
  stamp.textContent='Checked '+new Date().toLocaleString()+' · '+results.filter(Boolean).length+' of 3 pools confirmed by both providers. Refresh contacts the providers again.';
  refresh.disabled=false;
 };
}
