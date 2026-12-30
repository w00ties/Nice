// Uses your local Dogecoin or Litecoin Core node. No key export, signing or broadcast.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {inspect} from '../app/core.js';
import {verifyDoge,verifyLTC,strip} from '../app/bitcoin.js';
import {cat,unhex,hexOf,sha256} from '../codec.js';
import {pathToFileURL} from 'node:url';
const double=b=>sha256(sha256(b));
export function proof(root,id,block,header,txids,raw,asset='DOGE'){
 assert(['DOGE','LTC'].includes(asset));
 const stripped=hexOf(strip(raw,root,asset));
 assert(txids.every(x=>/^[a-f0-9]{64}$/.test(x)));
 const index=txids.indexOf(id),branch=[];
 assert(index>=0&&txids.lastIndexOf(id)===index);
 let pos=index,layer=txids.map(x=>unhex(x).reverse());
 while(layer.length>1){
  if(layer.length%2)layer.push(layer.at(-1));
  branch.push(hexOf(layer[pos^1]));pos>>=1;
  const next=[];
  for(let i=0;i<layer.length;i+=2)next.push(double(cat(layer[i],layer[i+1])));
  layer=next;
 }
 const e={format:'Nice-'+asset+'-1',root,observation:{asset,id,block},bitcoinProof:{index,branch,stripped,header}};
 (asset==='LTC'?verifyLTC:verifyDoge)(root,e,block);return e;
}
export function core(asset){
 assert(['LTC','DOGE'].includes(asset));
 const ltc=asset==='LTC',marker=ltc?'4e4c3031':'4e443031';
 function cli(...args){
 return execFileSync(ltc?'litecoin-cli':'dogecoin-cli',args,{encoding:'utf8',maxBuffer:16000000}).trim();
}

 const [mode,path,id]=process.argv.slice(2);
 assert(['prepare','receipt'].includes(mode),'Use prepare PUBLIC.json or receipt PUBLIC.json TXID');
 const {root}=inspect(JSON.parse(readFileSync(path))).pin;
 assert.equal(JSON.parse(cli('getblockchaininfo')).chain,'main');
 if(ltc)assert.equal(cli('getblockhash','0'),'12a765e31ffd4059bada1e25190f6e98c99d9714d334efa41a195a7e7e04bfe2','Expected Litecoin mainnet');
 if(mode==='prepare'){
  const raw=cli('createrawtransaction','[]',JSON.stringify({data:marker+root}));
  const funded=JSON.parse(cli('fundrawtransaction',raw));
  const tx=JSON.parse(cli('decoderawtransaction',funded.hex));
  assert.equal(tx.vout.length,funded.changepos===-1?1:2);
  assert.equal(tx.vout.filter(o=>o.value===0&&o.scriptPubKey.hex==='6a44'+marker+root).length,1);
  console.log(JSON.stringify({['fee'+asset]:funded.fee,changeIndex:funded.changepos,review:tx,unsignedHex:funded.hex},null,2));
 }else{
  assert(/^[0-9a-f]{64}$/.test(id));
  const tx=JSON.parse(cli('getrawtransaction',id,ltc?'true':'1'));
  assert(tx.confirmations>=12&&/^[0-9a-f]{64}$/.test(tx.blockhash),'Wait for 12 confirmations');
  const block=JSON.parse(cli('getblock',tx.blockhash));
  assert(block.confirmations>=12&&cli('getblockhash',String(block.height))===tx.blockhash);
  const header=ltc?cli('getblockheader',tx.blockhash,'false'):cli('getblock',tx.blockhash,'0').slice(0,160);
  const e=proof(root,id,tx.blockhash,header,block.tx,tx.hex,asset);
  const out=asset+'-'+id+'.evidence.json';
  writeFileSync(out,JSON.stringify(e),{flag:'wx'});
  console.log(out,'Verify the block hash independently at',asset,'height',block.height,tx.blockhash);
 }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)core('DOGE');
