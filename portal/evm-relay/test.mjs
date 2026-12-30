import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {IDL} from '@icp-sdk/core/candid';
import {rpc,providers,types} from './wire.mjs';
import {relayClients,pair,ethereumRead,target} from './client.js';
const wasm=readFileSync(new URL('relay.wasm',import.meta.url));
let input,output,call,fee,callback,rejected;
const mem=()=>new Uint8Array(instance.exports.memory.buffer);
const take=(p,n)=>mem().slice(p,p+n);
const {instance}=await WebAssembly.instantiate(wasm,{ic0:{
 time:()=>1234567890123456789n,canister_cycle_balance128:p=>new DataView(mem().buffer).setBigUint64(p,1500000000000n,true),
 msg_arg_data_size:()=>input.length,msg_arg_data_copy:(p,o,n)=>mem().set(input.slice(o,o+n),p),
 msg_reply_data_append:(p,n)=>output=take(p,n),msg_reply:()=>{},msg_reject:(p,n)=>rejected=new TextDecoder().decode(take(p,n)),
 call_new:(p,n,m,l,c)=>{assert.deepEqual(take(p,n),rpc.toUint8Array());assert.equal(new TextDecoder().decode(take(m,l)),'request');callback=c},
 call_data_append:(p,n)=>call=take(p,n),call_cycles_add128:(h,l)=>fee=l,call_perform:()=>0
}});
function run(arg){
 input=IDL.encode([IDL.Text],[arg]);call=rejected=output=null;
 instance.exports['canister_update lookup']();
 if(!call)return null;
 const [service,body,limit]=IDL.decode(types,call);
 assert.deepEqual(service,{EthMainnet:{[providers[Number(arg[0])]]:null}});
 const json=JSON.parse(body);
 assert.equal(json.method,arg.split('|')[1]);
 assert.equal(json.id,1);
 assert.equal(fee,new Map([[4096n,800000000n],[24576n,1500000000n],[131072n,5000000000n]]).get(limit));
 return json;
}
const tx='0x'+'ab'.repeat(32);
for(const bad of ['2|eth_chainId|','0|eth_sendRawTransaction|'+tx,'0|eth_getCode|latest','0|eth_getBlockByNumber|0x00','0|eth_getCode|finalized|','0|eth_getTransactionReceipt|0x01'])assert(!run(bad)&&rejected);
const wrap=result=>IDL.encode([IDL.Variant({Ok:IDL.Text,Err:IDL.Text})],[{Ok:JSON.stringify({jsonrpc:'2.0',id:1,result})}]);
const clients=relayClients('',key=>{
 const {method,params}=run(key);
 if(method==='eth_getCode')assert.deepEqual(params,[target,'finalized']);
 if(method==='eth_getBlockByNumber')assert.deepEqual(params,['0x123',false]);
 if(method.includes('Transaction'))assert.deepEqual(params,[tx]);
 input=wrap(method==='eth_chainId'?'0x1':'a'.repeat(32000));
 instance.exports.__indirect_function_table.get(callback)(0);
 return IDL.decode([IDL.Vec(IDL.Nat8)],output)[0];
});
for(const call of clients){
 assert.equal(await call('eth_chainId',[]),'0x1');
 for(const [m,p] of Object.entries({eth_getCode:[target,'finalized'],eth_getBlockByNumber:['0x123',false],eth_getTransactionReceipt:[tx],eth_getTransactionByHash:[tx]}))assert.equal((await call(m,p)).length,32000);
}
const cfg={contract:target,evmRelay:'test',endpoints:{ETH:['https://eth.drpc.org','https://ethereum.public.blockpi.network/v1/rpc/public']}};
const outage=()=>Promise.reject(Object.assign(Error('offline'),{relayUnavailable:true}));
assert.equal(await ethereumRead(cfg,c=>c?outage():'direct'),'direct');
await assert.rejects(ethereumRead(cfg,c=>c?pair([outage(),Promise.reject(Error('wrong chain'))]):'direct'),/wrong chain/);
await assert.rejects(ethereumRead({...cfg,requireRelay:true},outage),/offline/);
await assert.rejects(relayClients('',()=>wrap(undefined))[0]('eth_chainId',[]),/Malformed/);
assert.equal(await ethereumRead({...cfg,endpoints:{ETH:['a','b']}},c=>!c),true);
for(let i=0;i<61;i++)run('0|eth_chainId|');
assert.match(rejected,/budget/);
console.log('Nice EVM Wasm, Candid, provider selection, fallback and limits OK');
