import {Actor,HttpAgent} from '@icp-sdk/core/agent';
import {IDL} from '@icp-sdk/core/candid';
const api=()=>IDL.Service({lookup:IDL.Func([IDL.Text],[IDL.Vec(IDL.Nat8)],[])});
const reply=IDL.Variant({Ok:IDL.Text,Err:IDL.Reserved});
export const target='0x28Bba23A66b23E41fDE71476dD5C159883E95ddC';
const unavailable=()=>Object.assign(Error('ICP Ethereum read unavailable'),{relayUnavailable:true});
export function relayClients(id,transport){
 let actor;
 const lookup=transport??(async key=>{
  actor??=HttpAgent.create({host:'https://icp-api.io',retryTimes:0}).then(agent=>Actor.createActor(api,{agent,canisterId:id}));
  return (await actor).lookup(key);
 });
 return [0,1].map(index=>async(method,params)=>{
  if(method==='eth_getCode'&&params[0]!==target)throw Error('Wrong relay contract');
  const arg=method==='eth_getCode'?params[1]:params[0]??'';
  let raw,timer;
  try{
   raw=await Promise.race([lookup([index,method,arg].join('|')),new Promise((_,fail)=>{timer=setTimeout(fail,25000)})]);
  }catch{throw unavailable()}finally{clearTimeout(timer)}
  const [r]=IDL.decode([reply],raw);
  if('Err' in r)throw unavailable();
  const x=JSON.parse(r.Ok);
  if(x?.jsonrpc!=='2.0'||x.id!==1||('error' in x)===('result' in x))throw Error('Malformed EVM RPC response');
  if('error' in x){
   if(Number.isInteger(x.error?.code)&&[-32000,-32005,-32601,429].includes(x.error.code))throw unavailable();
   throw Error('Ethereum RPC error from ICP');
  }
  return x.result;
 });
}
// A provider dispute takes priority over a transport failure.
export async function pair(tasks){
 const results=await Promise.allSettled(tasks);
 const failures=results.filter(r=>r.status==='rejected');
 if(failures.length)throw (failures.find(r=>!r.reason?.relayUnavailable)??failures[0]).reason;
 return results.map(r=>r.value);
}
export async function ethereumRead(cfg,read){
 if(cfg.evmRelay&&cfg.contract===target&&cfg.endpoints.ETH.join('|')==='https://eth.drpc.org|https://ethereum.public.blockpi.network/v1/rpc/public'){
  try{return await read(relayClients(cfg.evmRelay))}
  catch(e){
   if(!e?.relayUnavailable||cfg.requireRelay)throw e;
   console.warn('ICP Ethereum read unavailable. Rechecking via direct HTTPS.');
  }
 }
 return read();
}
