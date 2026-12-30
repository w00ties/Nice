import {Actor,CanisterStatus,HttpAgent} from '@icp-sdk/core/agent';
import {Principal} from '@icp-sdk/core/principal';
import {IDL} from '@icp-sdk/core/candid';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
process.chdir(import.meta.dirname);
const id='grtpc-iyaaa-aaaaa-qh5aq-cai';
const old='95c02012bc82339644a55abd68d33799968a9303db4866abb89a8e537cff079a';
const next='3d61bcc41d3a5510ccc4fd6febfa8f03a7dbe1ca3d8edb416269cbc8ddd82b45';
const guarded='f29ec8cbd8389a5f70af8f46b1060c0bd6e070650e0df838cdd837846d5166ed';
const owner='l5tip-gixqe-nx6bo-alygr-oxm27-uzn7k-fksej-3flmv-zs7t3-qfg4z-pqe';
assert.equal(JSON.parse(readFileSync('.icp/data/mappings/ic.ids.json')).nice_anchor,id);
for(const [file,hash] of [['anchor.wasm',old],['forest.wasm',next]])
 assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),hash);
const agent=await HttpAgent.create({host:'https://icp-api.io',shouldFetchRootKey:false,retryTimes:1});
const canisterId=Principal.fromText(id);
const cert=await CanisterStatus.request({agent,canisterId,paths:['module_hash','controllers']});
assert.deepEqual(cert.get('controllers')?.map(String),[owner],'Unexpected controller list');
const installed=cert.get('module_hash');
assert([old,next,guarded].includes(installed),'Unexpected module. Stop and review.');
if(process.argv[2]==='protected')assert.equal(installed,guarded,'Guarded upgrade not confirmed. Check status before retrying.');
if(process.argv[2]==='mode'){
 console.log(installed===old?'legacy':installed===guarded?'guarded':'expanded');
}else if(installed===old){
 assert.notEqual(process.argv[2],'after','Upgrade not confirmed. Check status before retrying.');
 console.log('Original log installed. Capacity 262,144 entries.');
}else{
 const api=Actor.createActor(()=>IDL.Service({capacity:IDL.Func([],[IDL.Vec(IDL.Nat8)],['query'])}),{agent,canisterId});
 const raw=Buffer.from(await api.capacity());
 assert.equal(raw.length,32);
 const [used,limit,storage,time]=[0,8,16,24].map(at=>raw.readBigUInt64LE(at));
 assert(limit===4294967296n&&used<=limit);
 const segments=used===0n?1n:(used+262143n)/262144n;
 assert.equal(storage,(16n*segments+(segments>1n?1n:0n))*1048576n);
 assert.equal(used===0n,time===0n);
 if(['after','protected'].includes(process.argv[2]))assert(used>0n,'Unexpected empty live log');
 console.log('Separate submission limits:',installed===guarded?'active':'inactive');
 console.log('Expanded log',id,'Entries',String(used),'of',String(limit),'Storage',String(storage/1048576n),'MiB','Last entry',time?new Date(Number(time/1000000n)).toISOString():'none');
}
