import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {LIVE} from '../journal.js';
import {writer,validateOrder,inspectHistory} from './suites.mjs';
const s=writer(LIVE),c=s.credentials;
const load=f=>JSON.parse(readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const pass=f=>readFileSync(f,'utf8').replace(/\r?\n$/,'');
function mainnet(rows){
 assert(Array.isArray(rows)&&rows.length>=1&&rows.length<=8&&rows.every(r=>s.networks.includes(r.network)));
}
function output(dir,files){
 mkdirSync(dir,{mode:0o700});
 for(const [key,value] of Object.entries(files))writeFileSync(join(dir,key+'.json'),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log('Saved',Object.keys(files).join(', '),'in',dir);
}
const [cmd,a,b,d,out]=process.argv.slice(2);
try{
 assert(process.argv.length===(cmd==='prove'?8:7));
 if(cmd==='prepare'){
  const rows=load(a),p=pass(b),e=pass(d);
  mainnet(rows);assert(p.length>=16&&e.length>=16&&p!==e);
  const {draft,emergency}=c.prepare(rows);
  output(out,{draft:c.lock(draft,p),requests:c.requests(draft),emergency:c.lock(emergency,e)});
 }else if(cmd==='enroll'){
  const password=pass(b),draft=c.unlock(load(a),password);
  assert(draft.type==='draft');mainnet(c.requests(draft));
  const {backup,events}=c.complete(draft,load(d));
  const order=validateOrder(s.id,events);
  output(out,{box:c.lock(backup,password),order:events});
  console.log('Match invoice order digest',order);
 }else if(cmd==='challenge'){
  mainnet([{network:b}]);
  output(out,{challenge:c.challenge(load(a),{network:b,wallet:d})});
 }else if(cmd==='prove'){
  const challenge=load(out),history=load(d);
  mainnet([challenge]);inspectHistory(history,challenge.pin);
  output(process.argv[7],{response:c.prove(history,c.unlock(load(a),pass(b)),challenge)});
 }else if(cmd==='verify'){
  const pin=load(a),history=load(b),challenge=load(d);
  mainnet([challenge]);assert.deepEqual(challenge.pin,pin);
  inspectHistory(history,pin);
  console.log(c.verifyClaims(history,challenge,[load(out)]));
 }else throw Error();
}catch(e){
 console.error(e.code==='EEXIST'?'Use a fresh output folder.':'Stopped. Check syntax, mainnet address, signatures, backup, passphrases and checkpoint.');
 process.exitCode=1;
}
