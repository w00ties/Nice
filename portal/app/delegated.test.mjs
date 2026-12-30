import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {bls12_381} from '@noble/curves/bls12-381.js';
import {Cbor,IC_ROOT_KEY,IC_STATE_ROOT_DOMAIN_SEPARATOR,reconstruct} from '@icp-sdk/core/agent';
import {Principal} from '@icp-sdk/core/principal';
import {cat,bytes,text,base64,hexOf,unhex} from '../codec.js';
import {authorization,validateAuthorization} from './delegated.js';
import {fold} from './ic.js';

test('offline test subnet: delegated receipt, backup, challenge and proof roundtrip',async()=>{
 const bls=bls12_381.shortSignatures,{secretKey,publicKey}=bls.keygen();
 const root=IC_ROOT_KEY.slice(0,-192)+hexOf(publicKey.toBytes());
 const target=Principal.fromUint8Array(bytes(0,1,2,1)),wallet=Principal.selfAuthenticating(text('app principal')).toText();
 // Isolated in-memory test bundle. No test key or runtime override in the public build.
 const built=await build({absWorkingDir:fileURLToPath(new URL('.',import.meta.url)),entryPoints:['core.js'],write:false,bundle:true,platform:'node',format:'cjs',packages:'external',
  define:{__NICE_LOG__:JSON.stringify(target.toText())},plugins:[{name:'test-only-trust',setup(b){
   b.onLoad({filter:/[\\/]ic\.js$/},({path})=>({contents:readFileSync(path,'utf8').replace('unhex(IC_ROOT_KEY)','unhex("'+root+'")')}));
  }}]});
 const mod={exports:{}};
 new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));
 const {work,makeChallenge}=mod.exports;
 const network='icp:mainnet';
 const [m]=await work({op:'prepare',wallets:[{network,wallet}]});
 const payload=authorization(wallet,m),id='010000000100000000000000',path=new Uint8Array(576);
 const value=unhex(fold(payload,id,path,true));
 const tree=[1,[2,text('canister'),[2,target.toUint8Array(),[2,text('certified_data'),[3,value]]]],[2,text('time'),[3,bytes(2)]]];
 const signature=bls.sign(bls.hash(cat(IC_STATE_ROOT_DOMAIN_SEPARATOR,await reconstruct(tree))),secretKey).toBytes();
 const e={format:'Nice-ICP-Auth-1',root:payload,id,path:hexOf(path),canisterId:target.toText(),certificate:base64.encode(Cbor.encode({tree,signature}))};
 const sig='ic1.'+base64.encode(text(JSON.stringify(e)));
 await assert.rejects(validateAuthorization(target.toText(),wallet,m,sig));
 const password='only an offline fixture';
 const file=await work({op:'seal',signatures:[sig],password});
 const challenge=makeChallenge(file.pin,network,wallet);
 const response=await work({op:'prove',challenge,file,password});
 assert.equal(await work({op:'verify',file,challenge,response}),true);
 const other=makeChallenge(file.pin,network,Principal.selfAuthenticating(bytes(3)).toText());
 await assert.rejects(work({op:'verify',file,challenge:other,response}));
});
