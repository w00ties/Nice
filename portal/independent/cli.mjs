import fs from 'node:fs';
import {check} from '../vault/format.js';
import {makeChallenge,net} from '../app/core.js';
import {pathCheck} from '../app/network.js';

const help = `Nice offline verifier | Node 22+
  node nice.cjs verify ARCHIVE [--root HEX] [--checkpoint HASH] [--before UTC]
                  [--claim FILE | --challenge ORIGINAL --response FILE] [--json]
  node nice.cjs challenge ARCHIVE BTC|ETH|SOL|ICP WALLET NEW_FILE
  node nice.cjs path PUBLIC_ROOT PATH_FILE BATCH_ROOT
UTC example: 2026-01-01T00:00:00Z. Checkpoints must come from independent history.
Exit 0 = requested local checks passed, 1 = failed, 2 = history unresolved.
Never supply a backup, password or wallet key. No transaction or network access.`;
const requireThat=(v,msg)=>{if(!v)throw Error(msg)};
const rootPattern=/^[a-f0-9]{128}$/;
function read(path){
 const st=fs.statSync(path);
 requireThat(st.isFile()&&st.size<=4194304,'Expected a JSON file up to 4 MiB');
 let data;
 try{data=JSON.parse(fs.readFileSync(path,'utf8'))}catch{throw Error('Unreadable JSON')}
 requireThat(data&&typeof data==='object'&&!Array.isArray(data)&&!data.box&&!data.seed,'Use public evidence, never a backup');
 return data;
}
async function main(args){
 const [cmd,input,...rest]=args;
 if(!cmd||cmd==='--help')return console.log(help);
 if(cmd==='path'){
  requireThat(rest.length===2&&rootPattern.test(input)&&rootPattern.test(rest[1]),help);
  requireThat(pathCheck(input,read(rest[0]))===rest[1],'Unexpected batch root');
  return console.log('Registration included in supplied batch root. Chain inclusion has not been checked.');
 }
 requireThat(['verify','challenge'].includes(cmd)&&input,help);
 const archive=read(input);
 requireThat(archive.format==='Nice-archive-1','Expected Nice-archive-1');
 if(cmd==='challenge'){
  const [chain,wallet,out]=rest;
  requireThat(rest.length===3&&Object.hasOwn(net,chain),help);
  await check(archive);
  const challenge=makeChallenge(archive.record.pin,net[chain],wallet);
  fs.writeFileSync(out,JSON.stringify(challenge),{flag:'wx',mode:0o600});
  return console.log('Fresh challenge created. Retain your original. Use only once. Wallet membership is checked with the response.');
 }
 const opts=Object.create(null);
 for(let i=0;i<rest.length;i++){
  const k=rest[i];
  requireThat(['--json','--root','--checkpoint','--before','--challenge','--response','--claim'].includes(k)&&!(k in opts),help);
  if(k==='--json'){opts[k]=true;continue}
  const val=rest[++i];requireThat(val&&!val.startsWith('--'),help);opts[k]=val;
 }
 const {['--challenge']:q,['--response']:r,['--claim']:p,['--before']:before,['--checkpoint']:pin,['--root']:expected}=opts;
 requireThat(!!q===!!r&&!(p&&q),'Provide a claim or an original challenge and response pair');
 if(expected)requireThat(rootPattern.test(expected)&&expected===archive.record.pin.root,'Wrong registration root');
 let cutoff=0;
 if(before){
  cutoff=Date.parse(before)/1000;
  requireThat(pin&&Number.isSafeInteger(cutoff)&&cutoff>0&&cutoff<=Date.now()/1000&&new Date(cutoff*1000).toISOString().replace('.000Z','Z')===before,'Use a past UTC cutoff in whole seconds and a separate checkpoint');
 }
 const challenge=q?read(q):null,claim=p?read(p):null;
 const result=await check(archive,pin,cutoff,claim,challenge,r?read(r):null);
 const unresolved=!pin||!!(before&&result.asset==='SOL');
 const report={...result,publication:archive.mirror?'batch':'direct',proof:q?'challenge response':p?'public claim':'none',
  expectedRoot:!!expected,checkpoint:pin?'matches supplied reference':'missing',cutoff:!before?'not tested':result.asset==='SOL'?'requires independent time evidence':'recorded time precedes cutoff',
  history:unresolved?'unresolved':'conditional on supplied checkpoint',finality:'independent review required'};
 if(opts['--json'])console.log(JSON.stringify(report));
 else console.log([result.asset+' / '+report.publication,...result.lines,'Recovery proof: '+report.proof,'Registration root: '+result.root,'Reference from file (not independent): '+result.key,'History: '+report.history,'Cutoff: '+report.cutoff,'Finality requires independent review.'].join('\n'));
 if(unresolved)process.exitCode=2;
}
const args=process.argv.slice(2);
main(args).catch(e=>{
 const error=String(e.message).replace(/[\x00-\x1f\x7f]/g,' ').slice(0,550);
 console.error(args.includes('--json')?JSON.stringify({error}):'Check failed: '+error);
 process.exitCode=1;
});
