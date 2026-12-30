import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyDeployment,rehearsal} from './deployment.mjs';
import {creation,runtime} from './ethereum.mjs';
const id='0x'+'01'.repeat(32),from='0x'+'24'.repeat(20),contractAddress='0x'+'55'.repeat(20);
test('two creation simulations require the exact Ethereum artifact and chain',async()=>{
 const urls=['https://a.invalid','https://b.invalid'];
 const db={eth_estimateGas:'0x11b87',eth_call:runtime,eth_chainId:'0x1',eth_gasPrice:'0x1'};
 const run=()=>rehearsal(urls,async(u,m,p)=>{
  if(m==='eth_call'||m==='eth_estimateGas')assert.deepEqual(p[0],{data:creation,value:'0x0'});
  return db[m];
 });
 assert.equal((await run())[1].gas,72583);
 db.eth_call='0x00';await assert.rejects(run);
 db.eth_call=runtime;db.eth_chainId='0x5';await assert.rejects(run);
});
test('creation receipt checks input, sender, inclusion, bytecode, finality and agreement',async()=>{
 const hash='0x'+'19'.repeat(32),common={from,to:null,blockNumber:'0x9',blockHash:hash,transactionIndex:'0x0'};
 const receipt={...common,status:'0x1',transactionHash:id,contractAddress};
 const tx={...common,chainId:'0x1',input:creation,value:'0x0',hash:id};
 const block={number:'0x9',transactions:[id],hash};
 const db={eth_getTransactionReceipt:receipt,eth_getTransactionByHash:tx,eth_chainId:'0x1',eth_getBlockByNumber:block,eth_getCode:runtime};
 const run=(override={})=>verifyDeployment(id,from,[async m=>db[m],async m=>({...db,...override})[m]]);
 assert.equal((await run()).address,contractAddress);
 for(const bad of [{input:creation+'00'},{value:'0x1'},{from:contractAddress},{to:from}])await assert.rejects(run({eth_getTransactionByHash:{...tx,...bad}}));
 for(const bad of [{status:'0x0'},{contractAddress:from},{blockHash:id}])await assert.rejects(run({eth_getTransactionReceipt:{...receipt,...bad}}));
 await assert.rejects(run({eth_getCode:'0x'}));
 await assert.rejects(run({eth_getBlockByNumber:{...block,number:'0x8'}}));
 await assert.rejects(run({eth_getBlockByNumber:{...block,transactions:[]}}));
});
