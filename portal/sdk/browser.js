import {sameTransaction} from './guard.js';
import {net,request,bitcoinFunding} from './index.js';
import {connect,solWallets} from '../app/wallets.js';
import {requireOk as ok} from '../codec.js';
import defaults from '../app/public.json' with {type:'json'};
export {solWallets};
export async function wallet(c,index=0){
 ok(['BTC','SOL','ETH'].includes(c));
 const provider=c==='BTC'?window.unisat:null;
 const w=await connect(c,index);
 return {address:w.address,sign:w.sign,async review(root,input){
  const plan=request(c,root,w.address);
  const p=c==='BTC'?await bitcoinFunding(root,w.address,input.txid,input.index,input.fee):undefined;
  let used=false;
  return {request:structuredClone(plan),funding:structuredClone(p),async send(onAttempt=()=>{}){
   ok(!used,'Already attempted. Check wallet history before retrying.');
   used=true;
   if(c==='BTC'){
    ok(provider===window.unisat&&(await provider.getAccounts())[0]===w.address,'Reconnect the original Bitcoin publisher');
    const signed=await provider.signPsbt(p.hex,{autoFinalized:true,toSignInputs:[{index:0,address:w.address}]});
    sameTransaction(p.hex,signed);
    onAttempt();return provider.pushPsbt(signed);
   }
   return w.send(plan,defaults,p,onAttempt);
  }};
 }};
}
export async function registration(addresses){
 ok(Array.isArray(addresses)&&addresses.length>=1&&addresses.length<=8);
 const wallets=addresses.map(({chain,wallet})=>{
  ok(Object.hasOwn(net,chain)&&typeof wallet==='string');
  return {network:net[chain],wallet};
 });
 const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});
 let closed=false,abort;
 function cancel(){closed=true;worker.terminate();abort?.(Error('Registration cancelled'))}
 const call=data=>new Promise((resolve,reject)=>{
  abort=reject;
  worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.value);
  worker.onerror=()=>reject(Error('Registration worker failed'));
  worker.postMessage(data);
 });
 try{
  const messages=await call({op:'prepare',wallets});
  return {messages,cancel,async seal(signatures,password){
   ok(!closed,'Begin a fresh registration');closed=true;
   try{
    ok(Array.isArray(signatures)&&signatures.length===wallets.length&&signatures.every(x=>typeof x==='string'));
    ok(typeof password==='string'&&password.length>=16&&password.length<=512);
    return await call({op:'seal',signatures,password});
   }finally{worker.terminate()}
  }};
 }catch(e){cancel();throw e}
}
