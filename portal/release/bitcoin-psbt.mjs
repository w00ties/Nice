import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {btcOutputs,checkPSBT} from './transactions.mjs';

export function preparePSBT(spec,wallet,cap){
 assert(/^[a-zA-Z0-9_-]{1,60}$/.test(wallet)&&Number.isSafeInteger(cap)&&cap>0&&cap<=1000000,'Specify a Bitcoin Core wallet name and fee cap in sats');
 const win=process.platform==='win32';
 function rpc(method,...args){
  const a=['-chain=main','-rpcwallet='+wallet,'-stdin',method];
  const input=args.map(v=>typeof v==='string'?v:JSON.stringify(v)).join('\n')+'\n';
  const raw=execFileSync(win?'wsl.exe':'bitcoin-cli',win?['--exec','bash','-lc','exec bitcoin-cli "$@"','bitcoin-cli',...a]:a,
   {input,timeout:30000,windowsHide:true,encoding:'utf8',stdio:['pipe','pipe','pipe']});
  return JSON.parse(raw);
 }
 const state=rpc('getblockchaininfo');
 assert(state.chain==='main'&&state.initialblockdownload===false&&state.blocks===state.headers,'Bitcoin Core mainnet must be synchronized');
 const funded=rpc('walletcreatefundedpsbt',[],btcOutputs(spec),0,{add_inputs:true,conf_target:3,replaceable:true,minconf:1},true);
 const decoded=rpc('decodepsbt',funded.psbt);
 const review=checkPSBT(spec,funded,decoded,cap);
 const change=rpc('getaddressinfo',review.change);
 assert(change.ismine===true&&change.ischange===true,'Unexpected change address');
 return {...review,psbt:funded.psbt};
}
