import {IDL} from '@icp-sdk/core/candid';
import {pubResult} from '../deployer/interface.mjs';
import {identity} from '../sponsor/transactions.mjs';
import pools from './pools.json' with {type:'json'};
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const bytes=p=>readFileSync(new URL(p,import.meta.url));
assert.equal(createHash('sha256').update(bytes('pools.json')).digest('hex'),'1d77bd4d8b7c7ddfc1e9de31a24ec70b381ae6dadb6606fbbb8e3673181e4bbd');
const worker=bytes('../autonomous/worker.wasm');
assert.equal(createHash('sha256').update(worker).digest('hex'),'180aa0331a51f5410484b6a67048b34610a449b5ee847d746a81d20e97425bee');
for(const {address} of Object.values(pools))assert(worker.includes(address));
const [chain,raw]=process.argv.slice(2);
if(chain!=='--check'){
 assert(Object.hasOwn(pools,chain));
 const m=/^\s*\(\s*"([0-9a-f]{16,1024})"\s*,?\s*\)\s*$/.exec(raw);
 assert(m,'No valid Candid key response');
 const [key]=IDL.decode([pubResult],Uint8Array.from(Buffer.from(m[1],'hex')));
 const a=identity(chain,key.public_key).from;
 assert.equal(a,pools[chain].address,'Live sponsor receiving address mismatch. Stop.');
 console.log('Verified sponsor',chain,a);
}
