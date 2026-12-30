import {ed25519} from '@noble/curves/ed25519.js';
import {base58,base64,hexOf,text,requireOk as ok} from '../codec.js';
import {checkCode,solTx,solSignature} from './network.js';
export const solWallets=[];
const api={register(...list){
 for(const w of list)if(w.chains?.includes('solana:mainnet')&&w.features['standard:connect']&&!solWallets.includes(w))solWallets.push(w);
 return ()=>{for(const w of list){const i=solWallets.indexOf(w);if(i>=0)solWallets.splice(i,1)}};
}};
window.addEventListener('wallet-standard:register-wallet',e=>e.detail(api));
window.dispatchEvent(new CustomEvent('wallet-standard:app-ready',{detail:api}));
export async function connect(asset,index=0){
 if(asset==='ETH'){
  const w=window.ethereum;ok(w,'No Ethereum extension found. Use an address and manual signature instead.');
  const [address]=await w.request({method:'eth_requestAccounts'});
  return {address,sign:m=>w.request({method:'personal_sign',params:['0x'+hexOf(text(m)),address]}),send:async(s,cfg,p,submitting)=>{
   await checkCode(cfg);
   ok(s.from.toLowerCase()===address.toLowerCase()&&await w.request({method:'eth_chainId'})==='0x1','Select Ethereum mainnet and the original publisher.');
   submitting();
   return w.request({method:'eth_sendTransaction',params:[s]});
  }};
 }
 if(asset==='SOL'){
  const w=solWallets[index];ok(w,'No compatible Solana extension. Try manual signing.');
  const {accounts}=await w.features['standard:connect'].connect();
  const account=accounts.find(a=>a.chains.includes('solana:mainnet'));ok(account,'Select a Solana mainnet account');
  return {address:account.address,sign:async m=>{
   const [r]=await w.features['solana:signMessage'].signMessage({account,message:text(m)});
   return base64.encode(r.signature);
  },send:async(s,cfg,p,submitting)=>{
   const feature=w.features['solana:signAndSendTransaction'];
   const signOnly=w.features['solana:signTransaction'];
   ok(s.signer===account.address&&(feature?.signAndSendTransaction||signOnly?.signTransaction),'Select the connected Solana publisher with transaction support.');
   const {transaction,url}=await solTx(s,cfg);
   ok(!w.accounts?.length||w.accounts.some(a=>a.address===account.address),'Reconnect the selected Solana publisher.');
   if(!feature?.signAndSendTransaction){
    const [r]=await signOnly.signTransaction({account,chain:'solana:mainnet',transaction:transaction.slice()});
    const signed=r?.signedTransaction;
    ok(signed instanceof Uint8Array&&signed.length===transaction.length&&signed[0]===1&&
      transaction.subarray(65).every((b,i)=>signed[i+65]===b)&&
      ed25519.verify(signed.subarray(1,65),signed.subarray(65),base58.decode(s.signer),{zip215:false}),
      'Wallet changed the memo transaction or returned an invalid signature.');
    const id=solSignature(signed.subarray(1,65));
    const body=JSON.stringify({jsonrpc:'2.0',id:1,method:'sendTransaction',params:[base64.encode(signed),{encoding:'base64',skipPreflight:false,preflightCommitment:'confirmed',maxRetries:2}]});
    submitting(id);
    const res=await fetch(url,{method:'POST',body,headers:{'content-type':'application/json'},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
    const result=await res.json();
    ok(res.ok&&result.id===1&&!result.error&&result.result===id,'RPC did not confirm submission of the signed transaction.');
    return id;
   }
   submitting();
   const reply=await feature.signAndSendTransaction({account,chain:'solana:mainnet',transaction});
   const result=Array.isArray(reply)&&typeof reply[0]!=='number'?reply[0]:reply;
   const raw=result?.signature??result;
   return solSignature(Array.isArray(raw)&&raw.every(b=>Number.isInteger(b)&&b>=0&&b<=255)?Uint8Array.from(raw):raw);
  }};
 }
 const w=window.unisat;ok(w,'No UniSat extension. Use manual BIP-322 signing instead.');
 const [address]=await w.requestAccounts();
 return {address,sign:m=>w.signMessage(m,'bip322-simple'),send:async(s,cfg,p,submitting)=>{
  ok(p?.address===address&&(await w.getAccounts())[0]===address,'Reconnect your Bitcoin address');
  const signed=await w.signPsbt(p.hex,{autoFinalized:true,toSignInputs:[{index:0,address}]});
  submitting();
  return w.pushPsbt(signed);
 }};
}
