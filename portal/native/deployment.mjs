// Read-only RPCs. Use the same checks for wallet or canister deployments.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {creation,runtime,runtimeHash,abi} from './ethereum.mjs';
import {checksum} from '../app/network.js';
import {providers} from '../readers.js';
const quantity=x=>{assert(/^0x(0|[1-9a-f][a-f0-9]*)$/.test(x));return BigInt(x)};
const rpc=async (url,method,params)=>{
 assert(['eth_call','eth_estimateGas','eth_gasPrice','eth_chainId'].includes(method));
 const r=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(18000),headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
 assert(r.ok,'Provider unavailable');
 const data=await r.json();assert(data.id===1&&data.jsonrpc==='2.0'&&!data.error&&data.result!=null,'RPC failed');
 return data.result;
};
export async function rehearsal(urls,read=rpc){
 providers('ETH',urls);
 assert.deepEqual(JSON.parse(readFileSync(new URL('Nice.contract.json',import.meta.url))),{abi,creation,runtime,runtimeHash});
 return Promise.all(urls.map(async url=>{
  const tx={value:'0x0',data:creation};
  assert.equal(await read(url,'eth_chainId',[]),'0x1','Unexpected chain');
  assert.equal(await read(url,'eth_call',[tx,'latest']),runtime,'Creation simulation mismatch');
  const gas=quantity(await read(url,'eth_estimateGas',[tx]));
  const price=quantity(await read(url,'eth_gasPrice',[]));
  assert(gas>53000n&&gas<100000n&&price>0n,'Unexpected deployment estimate');
  return {host:new URL(url).hostname,gas:Number(gas),estimateWei:String(price*gas),runtimeHash};
 }));
}
export async function verifyDeployment(id,deployer,clients){
 assert(/^0x[0-9a-f]{64}$/.test(id)&&clients.length===2);
 const from=checksum(deployer);
 const [a,b]=await Promise.all(clients.map(async call=>{
  assert.equal(await call('eth_chainId',[]),'0x1');
  const receipt=await call('eth_getTransactionReceipt',[id]);
  assert(receipt?.status==='0x1'&&receipt.transactionHash===id&&receipt.to===null,'Pending, reverted or incorrect receipt');
  const address=checksum(receipt.contractAddress);
  const tx=await call('eth_getTransactionByHash',[id]);
  assert(tx?.hash===id&&tx.chainId==='0x1'&&tx.to===null&&tx.input===creation&&tx.value==='0x0','Unexpected deployment transaction');
  assert(checksum(tx.from)===from&&checksum(receipt.from)===from,'Wrong deployer');
  const {blockNumber,blockHash,transactionIndex}=receipt;
  assert(tx.blockNumber===blockNumber&&/^0x[0-9a-f]{64}$/.test(blockHash)&&tx.blockHash===blockHash&&tx.transactionIndex===transactionIndex);
  const final=await call('eth_getBlockByNumber',['finalized',false]);
  assert(quantity(final.number)>=quantity(blockNumber),'Wait for finality');
  const block=await call('eth_getBlockByNumber',[blockNumber,false]);
  assert(block.hash===blockHash&&block.number===blockNumber&&block.transactions[Number(quantity(transactionIndex))]===id,'Unexpected inclusion');
  for(const at of [blockNumber,'finalized'])assert.equal(await call('eth_getCode',[address,at]),runtime,'Unexpected runtime');
  return {id,from,address,blockNumber,blockHash,runtimeHash};
 }));
 assert.deepEqual(a,b,'Providers disagree');
 return a;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const {endpoints:{ETH}}=JSON.parse(readFileSync(new URL('../app/public.json',import.meta.url)));
 const args=process.argv.slice(2);
 assert(args.length===0||args.length===2,'Pass the transaction hash and deployer, or no arguments for simulation');
 console.log(args.length?await verifyDeployment(...args,providers('ETH',ETH)):await rehearsal(ETH));
}
