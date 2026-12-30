import {Ed25519KeyIdentity} from '@icp-sdk/core/identity';
export const communityHash='021d5c89b518b725046c5ab181389686fdff709a7df87c1369f4283304d5b11e';
let session;
import {Actor,HttpAgent,CanisterStatus} from '@icp-sdk/core/agent';
import {Principal} from '@icp-sdk/core/principal';
import {IDL} from '@icp-sdk/core/candid';
import {sha,requireOk as ok} from '../codec.js';
import {pathCheck} from '../app/network.js';
export const hash='d1a2730c7326cb6cbe7e85122d67467e5236d1a2165578464390bebbf9a1d03b';
export const chains=['ICP','ETH','BTC','SOL'];
export async function connect(id,identity){
 const agent=await HttpAgent.create({host:'https://icp-api.io',retryTimes:0,...identity&&{identity}});
 const canisterId=Principal.fromText(id);
 const state=await CanisterStatus.request({agent,canisterId,paths:['module_hash']});
 ok([hash,communityHash,'c78f9e941e67ef3864cfdfb201062a014a3d5cd4e678207b03682d536d78d0c8','7ce060c50f5cc50daa9574094187744e8ab2fe4eaa041d26e948c4634627e9f8'].includes(state.get('module_hash')),'Sponsored module changed. Review the deployment.');
 const methods=['join','find','batch','status','key','receipt','store','signed','sign'];
 const community=[communityHash,'c78f9e941e67ef3864cfdfb201062a014a3d5cd4e678207b03682d536d78d0c8'].includes(state.get('module_hash'));
 if(community)methods.push('suggest','suggestions');
 const actor=Actor.createActor(()=>IDL.Service(Object.fromEntries(methods.map(m=>[m,IDL.Func(m==='status'?[]:[IDL.Text],[IDL.Text],[])]))),{agent,canisterId});
 return actor;
}
export function publicSession(id){
 session??=Ed25519KeyIdentity.generate(crypto.getRandomValues(new Uint8Array(32)));
 return connect(id,session);
}
export function parse(line,index=0){
 const [root,...leaves]=line.split('|');
 const count=leaves.length,siblings=[];
 ok(count>0&&count<=64&&new Set(leaves).size===count&&leaves.every(x=>/^[a-f0-9]{128}$/.test(x)));
 let p=index,row=leaves.map(l=>sha('Nice/leaf/1|'+l));
 while(row.length>1){
  siblings.push(row[p^1]??row[p]);
  const next=[];
  for(let i=0;i<row.length;i+=2)next.push(sha('Nice/node/1|'+row[i]+'|'+(row[i+1]??row[i])));
  p>>=1;row=next;
 }
 const path={leaf:leaves[index],index,count,siblings},record={root,path};
 pathCheck(path.leaf,record);return record;
}
export async function lookup(ic,leaf){
 const n=Number(await ic.find(leaf));
 const [sealed,count,deadline,active]=(await ic.status()).split('|').map(Number);
 if(!n)return {n,active,count};
 if(n>sealed)return {n,deadline,active};
 const line=await ic.batch(String(n));
 const record=parse(line,line.split('|').slice(1).indexOf(leaf));
 const results=await Promise.allSettled(chains.map(c=>ic.receipt(n+'|'+c)));
 return {n,record,results};
}
