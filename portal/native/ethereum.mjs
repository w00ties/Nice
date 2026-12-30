import assert from 'node:assert/strict';
import {hexOf,keccak_256,text,unhex} from '../codec.js';
import {destination} from '../release/fees.mjs';

const keccak=b=>hexOf(keccak_256(b));
export const selector=keccak(text('commit(bytes32,bytes32)')).slice(0,8);
export const topic='0x'+keccak(text('Committed(address,bytes32,bytes32)'));
// Runtime implements the ABI of Nice.sol directly. All offsets use bytes.
// Exact selector, length and non-payable guard. Reject a zero 512-bit root.
// Copy 64 bytes of calldata into memory and emit LOG2(topic, caller, root).
const guard='60003560e01c63'+selector+'14'+'3660441416'+'341516'+'60043560243517151516';
const dest=guard.length/2+3+5;
const byte=n=>{assert(n>=0&&n<=255);return n.toString(16).padStart(2,'0')};
const code=guard+'60'+byte(dest)+'57'+'60006000fd'+'5b60406004600037337f'+topic.slice(2)+'60406000a200';
export const runtime='0x'+code;
export const creation='0x60'+byte(code.length/2)+'600c60003960'+byte(code.length/2)+'6000f3'+code;
export const runtimeHash='0x'+keccak(unhex(code));
export const abi=[
 {type:'function',name:'commit',stateMutability:'nonpayable',inputs:[{name:'high',type:'bytes32'},{name:'low',type:'bytes32'}],outputs:[]},
 {type:'event',name:'Committed',anonymous:false,inputs:[{name:'publisher',type:'address',indexed:true},{name:'high',type:'bytes32',indexed:false},{name:'low',type:'bytes32',indexed:false}]}
];
export function contractSpec(root,contract,publisher){
 assert(/^[0-9a-f]{128}$/.test(root)&&!/^0+$/.test(root));
 return {chainId:'0x1',to:destination('ETH',contract),from:destination('ETH',publisher),value:'0x0',data:'0x'+selector+root};
}
export async function contractCheck(address,clients,at='finalized'){
 destination('ETH',address);assert.equal(clients.length,2);
 await Promise.all(clients.map(async call=>{
  assert.equal(await call('eth_chainId',[]),'0x1');
  assert.equal(await call('eth_getCode',[address,at]),runtime,'Unexpected Nice contract runtime');
 }));
}
export function logCheck(spec,receipt){
 assert.equal(receipt.logs.filter(log=>!log.removed&&log.address.toLowerCase()===spec.to.toLowerCase()&&
  log.transactionHash===receipt.transactionHash&&log.blockHash===receipt.blockHash&&
  log.topics.length===2&&log.topics[0]===topic&&log.topics[1]==='0x'+spec.from.slice(2).toLowerCase().padStart(64,'0')&&
  log.data==='0x'+spec.data.slice(10)).length,1,'Missing exact Nice event');
}
