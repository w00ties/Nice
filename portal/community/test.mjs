import {base58} from '../codec.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {local} from '../sponsor/host.mjs';
import {communityHash,parse} from '../sponsor/client.js';
import {reference,decode,loadBatch} from './refs.js';
const read=p=>fs.readFileSync(new URL(p,import.meta.url));
const wasm=read('community.wasm');
assert.equal(createHash('sha256').update(wasm).digest('hex'),communityHash);
const h=local(),{ic}=h;
const user=i=>h.as(Buffer.from(i.toString(16).padStart(56,'0')+'02','hex'));
const leaf=i=>i.toString(16).padStart(128,'0');
const who='02'.repeat(29);
await ic.configure('enroll|'+who);
await ic.configure([who,'01'.repeat(20),'03'.repeat(32)].join('|'));
h.upgrade(read('../autonomous/bridge.wasm'));
h.as('guest');await ic.join(leaf(1));
const prior=await ic.status();
h.upgrade(wasm);assert.equal(await ic.status(),prior);
assert.equal(await ic.join(leaf(1)),'1');
await assert.rejects(ic.join(leaf(2)));
for(let i=2;i<10;i++){
 user(i);assert.equal(await ic.join(leaf(i)),'1');
 assert.equal(await ic.join(leaf(101)),'limited');
}
user(10);assert.equal(await ic.join(leaf(10)),'limited');
h.advance(1200000000000n);assert.equal(await ic.join(leaf(10)),'1');
h.tick();const {root,count}=await loadBatch(ic,1);assert.equal(count,10);
assert.equal(await ic.join(leaf(99)),'2');
const line=i=>reference(1,root,'BTC',i.toString().repeat(64));
assert.equal(await ic.suggest(line(1)),'submitted');
assert.equal(await ic.suggest(line(1)),'known');
assert.equal(await ic.suggest(line(2)),'limited');
await assert.rejects(ic.suggest(line(2).replace(root,leaf(99))));
await assert.rejects(ic.store('1|BTC|{}'));
for(let i=2;i<=4;i++){user(i);assert.equal(await ic.suggest(line(i)),'submitted')}
user(5);assert.equal(await ic.suggest(line(5)),'full');
h.upgrade(wasm);
assert.equal((await ic.suggestions('1')).split('\n').length,4);
assert.equal(await ic.receipt('1|BTC'),'');
for(const [c,id,payer] of [['ETH','0x'+'ab'.repeat(32),'0x'+'11'.repeat(20)],['SOL',base58.encode(Buffer.alloc(64,23)),base58.encode(Buffer.alloc(32,33))],['ICP','ab'.repeat(12),'']]){
 const s=reference(1,root,c,id,payer);assert.equal(decode(s,1,root).chain,c);
 assert.throws(()=>decode(s,2,root));assert.equal(await ic.suggest(s),'submitted');
}
h.tick();assert.equal(parse(await ic.batch('2')).path.count,1);
h.advance(7n*86400000000000n);assert.equal(await ic.suggest(line(5)),'submitted');
h.as('admin');await ic.configure('pause');user(8);await assert.rejects(ic.suggest(line(6)));
console.log('Passed upgrade, rollover, rate limits, isolation, all four reference formats, retention and pause.');

import {nextStep} from './plan.mjs';
const old={site:false,version:'bridge',enabled:1,active:true,busy:false};
const staged={...old,site:true};
const paused={...staged,enabled:0,active:false};
const upgraded={...paused,version:'community'};
assert.equal(nextStep(old),'site');
assert.equal(nextStep(staged),'upgrade');
assert.equal(nextStep(paused),'upgrade');
assert.equal(nextStep(upgraded),'start');
assert.equal(nextStep({...upgraded,enabled:1}),'start');
assert.equal(nextStep({...upgraded,enabled:1,active:true}),'done');
assert.throws(()=>nextStep({...staged,busy:true}));
assert.throws(()=>nextStep({...upgraded,active:true}));
assert.throws(()=>nextStep({...old,version:'unknown'}));
console.log('Release planning passed, including partial upgrades and unexpected states.');

import {pendingGuard} from './plan.mjs';
const pending='0|1|1798581716710025867|1',now=1798500000000000000n;
const idle='State { active: true, busy: false, '+('Job { done: 0, id: "", sent: 0, attempts: 0, next: 0, reason: "" }').repeat(4)+' }';
assert.equal(pendingGuard(pending,idle,'1',now),pending.split('|')[2]);
for(const entry of ['1|0|0|1',pending.slice(0,-1)+'0','0|0|0|1'])assert.throws(()=>pendingGuard(entry,idle,'1',now));
assert.throws(()=>pendingGuard(pending,idle,'0',now));
assert.throws(()=>pendingGuard(pending,idle.replace('busy: false','busy: true'),'1',now));
assert.throws(()=>pendingGuard(pending,idle,'1',1798581710000000000n));
// Reproduce the live worker handoff, an outstanding entry and an in-place upgrade.
const activeHost=local(),board=activeHost.ic,operator='01'.repeat(10);
await board.configure('enroll|'+who);
await board.configure([who,'01'.repeat(20),'03'.repeat(32)].join('|'));
activeHost.upgrade(read('../autonomous/bridge.wasm'));
await board.configure('pause');
await board.configure('handoff|'+operator);
await board.configure('activate|'+operator);
const testLeaf=read('mainnet-test.txt').toString().trim();
activeHost.as('guest');await board.join(testLeaf);
const originalTimer=activeHost.timer(),beforeUpgrade=await board.status();
activeHost.upgrade(wasm);
assert.equal(activeHost.timer(),originalTimer);
assert.equal(await board.status(),beforeUpgrade);
assert.equal(await board.find(testLeaf),'1');
await assert.rejects(board.join(leaf(120)));
for(let i=1;i<=8;i++){
 activeHost.as(Buffer.from(i.toString(16).padStart(56,'0')+'02','hex'));
 assert.equal(await board.join(leaf(i)),'1');
}
activeHost.upgrade(wasm);
assert.equal(await board.join(leaf(110)),'limited');
activeHost.as(Buffer.from('ab'.repeat(28)+'02','hex'));
assert.equal(await board.join(leaf(111)),'limited');
assert.equal(activeHost.timer(),originalTimer);
activeHost.tick();
assert.equal(parse(await board.batch('1')).path.leaf,testLeaf);
activeHost.as(Buffer.from(operator,'hex'));
assert.equal(await board.store('1|BTC|{}'),'saved');
assert.equal(await board.receipt('1|BTC'),'{}');
console.log('Pre-seal upgrade preserves worker authority, queue, timer, rate limits and test inclusion.');
