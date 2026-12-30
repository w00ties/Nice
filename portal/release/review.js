const el=id=>document.getElementById(id);
const status=msg=>el('status').textContent=msg;
const wallets=[];
const api={register(...list){
 for(const wallet of list){
  if(!wallet.chains.includes('solana:mainnet')||!wallet.features['standard:connect']||!wallet.features['solana:signAndSendTransaction']||wallets.includes(wallet))continue;
  wallets.push(wallet);el('wallet').add(new Option(wallet.name,String(wallets.length-1)));
 }
 return ()=>{for(const w of list){const i=wallets.indexOf(w);if(i>=0)wallets[i]=null}};
}};
window.addEventListener('wallet-standard:register-wallet',event=>event.detail(api));
window.dispatchEvent(new CustomEvent('wallet-standard:app-ready',{detail:api}));
async function post(action){
 const response=await fetch(action,{method:'POST',headers:{'x-qr':'1'}});
 if(!response.ok)throw Error('Local request rejected, expired or unavailable');
 return response.json();
}
function encoded(data){
 const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
 let n=0n,z=0,out='';
 for(const v of data){if(!n&&!v)z++;n=n*256n+BigInt(v)}
 while(n){out=alphabet[Number(n%58n)]+out;n/=58n}
 return '1'.repeat(z)+out;
}
async function start(){
 const job=await post('job'),s=job.spec,eth=job.asset==='ETH';
 const purpose=job.createContract?'Deploy Nice contract · real mainnet gas':job.expires?'Payment · $'+(job.cents/100).toFixed(2)+' · '+job.plan+'\nBlock deadline '+new Date(job.expires*1000).toISOString():'Publish checkpoint';
 el('details').textContent=purpose+'\n'+job.asset+' mainnet\n'+(eth?BigInt(s.value)+' wei\n':'')+JSON.stringify(job,null,2);
 el('wallet').hidden=eth;
 let wallet,account;
 el('connect').disabled=false;
 el('connect').onclick=async()=>{
  el('send').disabled=true;
  try{
   if(eth){
    wallet=window.ethereum;if(!wallet)throw Error('Install an EIP-1193 wallet.');
    [account]=await wallet.request({method:'eth_requestAccounts'});
    if(await wallet.request({method:'eth_chainId'})!=='0x1')throw Error('Switch to Ethereum mainnet first.');
    if(s.from?s.from.toLowerCase()!==account.toLowerCase():account.toLowerCase()===s.to.toLowerCase())throw Error('Wrong paying or publishing account.');
   }else{
    wallet=wallets[el('wallet').value];if(!wallet)throw Error('Select a Solana Wallet Standard wallet.');
    const {accounts}=await wallet.features['standard:connect'].connect();
    account=accounts.find(a=>a.chains.includes('solana:mainnet')&&(s.signer?a.address===s.signer:a.address!==s.to));
    if(!account)throw Error('Connect the correct mainnet account.');
   }
   status('Signing account '+(eth?account:account.address));el('send').disabled=false;
  }catch(e){status(e.message)}
 };
 el('wallet').onchange=()=>{el('send').disabled=true;status('Reconnect the selected wallet')};
 el('send').onclick=async()=>{
  el('connect').disabled=el('send').disabled=el('wallet').disabled=true;
  try{
   await post('job');
   let id;
   if(eth){
    if(await wallet.request({method:'eth_chainId'})!=='0x1')throw Error('Wrong chain');
    id=await wallet.request({method:'eth_sendTransaction',params:[{from:account,...(!job.createContract&&{to:s.to}),data:s.data,value:s.value,chainId:'0x1'}]});
   }else{
    const transaction=Uint8Array.from(atob(await post('wire/'+account.address)),c=>c.charCodeAt(0));
    const [r]=await wallet.features['solana:signAndSendTransaction'].signAndSendTransaction({account,chain:'solana:mainnet',transaction});
    id=encoded(r.signature);
   }
   status('Wallet submitted. Save this transaction ID. Confirmation is pending.\n'+id);
   await post('done/'+id).catch(()=>{});
  }catch(e){status(e.message+'\nCheck wallet activity before retrying. Reload only if no transaction was sent.')}
 };
}
start().catch(e=>status(e.message));
