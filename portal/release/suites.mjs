import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {journal,LIVE,LIVE_FORMAT,MODE,FORMAT,fields} from '../journal.js';
import * as credentials from '../../v4/protocol.mjs';

const sha512=s=>createHash('sha3-512').update(s).digest('hex');
const qr6=Object.freeze({
 id:LIVE,format:LIVE_FORMAT,hash:sha512,credentials:Object.freeze({...credentials,prepare(wallets){
  const result=credentials.prepare(wallets);
  result.draft.label='Nice';
  return result;
 }}),
 journal:journal(sha512,LIVE),
 networks:Object.freeze(['bitcoin:mainnet','eip155:1','solana:mainnet-beta','dogecoin:mainnet','litecoin:mainnet','icp:mainnet']),
 marker:'QR06',encode:events=>events.map(e=>fields(e).join('|')).join('\n')
});
// No module paths from configuration. New suites need a new domain, verifier,
// independent vectors and matching registry build. Old suites remain readable.
const writers=new Map([[qr6.id,qr6]]);
const readers=new Map([[LIVE,qr6],[MODE,{id:MODE,format:FORMAT,credentials,journal:journal(sha512)}]]);
export function writer(id){
 assert(writers.has(id),'Unsupported or verification-only crypto suite');
 return writers.get(id);
}
export function inspectHistory(archive,pin){
 const reader=readers.get(pin.mode);
 assert(reader&&reader.format===archive.format,'Suite does not match archive');
 const state=reader.credentials.replay(archive,pin);
 assert.equal(state.ignored.length,0,'Rejected events in history');
 return state;
}
export function validateOrder(id,events){
 const s=writer(id);
 assert(Array.isArray(events)&&events.length&&events.every(e=>e.op==='register'),'Initial registrations only');
 const order=s.journal.order(events);
 const registry='qr6-validation';
 const root=s.journal.batch(registry,1,s.journal.genesis(registry),[events]);
 const pin={registry,mode:id,root,number:1};
 inspectHistory({registry,mode:id,format:s.format,blocks:[{root,orders:[events]}]},pin);
 return order;
}
