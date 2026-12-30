import {spawnSync} from 'node:child_process';import {IDL} from '@icp-sdk/core/candid';import {pubResult} from '../deployer/interface.mjs';import {base58} from '../codec.js';import assert from 'node:assert/strict';import pools from './pools.json' with {type:'json'};import {fileURLToPath} from 'node:url';
const pk=base58.decode(pools.SOL.address);
for(const pass of [true,false]){
 if(!pass)pk[0]^=1;
 const raw=Buffer.from(IDL.encode([pubResult],[{public_key:pk,chain_code:new Uint8Array(32)}])).toString('hex');
 const proc=spawnSync(process.execPath,[fileURLToPath(new URL('./support-check.mjs',import.meta.url)),'SOL','(\n "'+raw+'",\n)'],{encoding:'utf8'});
 assert.equal(proc.status===0,pass,proc.stderr);
 if(!pass)assert.match(proc.stderr,/Live sponsor receiving address mismatch/);
 console.log(pass?'Matching key accepted':'Changed key rejected');
}