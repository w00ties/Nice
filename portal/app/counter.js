import {Actor,HttpAgent} from '@icp-sdk/core/agent';
import {IDL} from '@icp-sdk/core/candid';
import {connect,parse} from '../sponsor/client.js';

export function progress(text){
 const jobs=Array.from(text.matchAll(/Job \{ done: (\d+),/g),m=>Number(m[1]));
 if(!text.startsWith('ICP SOL ETH BTC; State {')||jobs.length!==4||jobs.some(n=>n>65536))throw Error('Unknown worker status');
 return jobs;
}
export async function totals(jobs,read){
 const seen=new Set(),prefix=[0];
 for(let n=1;n<=Math.max(...jobs);n++){
  for(const leaf of await read(n))seen.add(leaf);
  prefix.push(seen.size);
 }
 return {all:prefix[Math.min(...jobs)],chains:jobs.map(n=>prefix[n])};
}
const batches=new Map();
export async function live(){
 const agent=await HttpAgent.create({host:'https://icp-api.io',retryTimes:1});
 const worker=Actor.createActor(()=>IDL.Service({status:IDL.Func([],[IDL.Text],['query'])}),{agent,canisterId:'4iqnt-ayaaa-aaaag-azmza-cai'});
 const jobs=progress(await worker.status());
 // Batch 1 contains the single public launch test. Avoid an update call for it.
 let fetched=0;
 let sponsor;
 return totals(jobs,async n=>{
  if(n===1)return ['c4b94e848fbae2d58e9b89415d154d53ad1d257fee3e903d836c69a9182a3fab44d067dbc051bef81644aa824cf685ac02ca9a9990ed51d4410c28471e7b508e'];
  if(batches.has(n))return batches.get(n);
  if(++fetched>32)throw Error('continue');
  sponsor??=await connect('f3sms-niaaa-aaaad-qmseq-cai');
  const line=await sponsor.batch(String(n));
  parse(line);
  const leaves=line.split('|').slice(1);batches.set(n,leaves);return leaves;
 });
}
export function mount(){
 const box=document.getElementById('publicationStats');
 if(!box)return;
 const output=box.querySelector('output'),button=box.querySelector('button'),total=box.querySelector('strong');
 let loading=false,last=0;
 async function update(){
  if(loading||Date.now()-last<60000)return;
  loading=true;button.disabled=true;output.textContent='Checking ICP…';
  try{
   const {all,chains}=await live();
   total.textContent=all.toLocaleString();
   last=Date.now();
   output.textContent=['ICP','SOL','ETH','BTC'].map((name,i)=>name+' '+chains[i]).join(' · ')+' — Checked '+new Date().toLocaleString();
   setTimeout(()=>button.disabled=false,60000);
  }catch(e){total.textContent='—';output.textContent=e.message==='continue'?'More batches remain. Refresh to continue.':'Count unavailable. Try again later.';button.disabled=false}
  finally{loading=false}
 }
 if(box.open)update();
 box.addEventListener('toggle',()=>{if(box.open)update()});
 button.onclick=update;
}
