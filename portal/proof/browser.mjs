import {inspect,Mismatch,site,verifierId} from './check.mjs';
const record=JSON.parse(document.getElementById('record').textContent);
const m=record.manifest;
const el=id=>document.getElementById(id);
function line(id,k,v){
 const dt=document.createElement('dt'),dd=document.createElement('dd');
 dt.textContent=k;dd.textContent=v;el(id).append(dt,dd);
}
for(const [name,value] of Object.entries({
 'First release · no predecessor':record.root,'Website':site,'Verifier':m.checker,
 'ICP evidence log':m.log,'Receipt ID':record.receipt.id,'Expected controller':m.owner,
 'Expected website module':m.module,'Expected asset state':m.state,
 'HTML SHA-256':m.html,'Header configuration SHA-256':m.headers
}))line('pins',name,value);
let generation=0;
async function run(){
 const seq=++generation;
 el('live').replaceChildren();el('run').disabled=true;
 const status=el('status');status.className='';status.textContent='Checking ICP…';
 try{
  if(location.protocol!=='file:'&&location.origin!=='https://'+verifierId(m.checker)+'.icp.net')throw Error('Use the canonical checker URL or a saved copy.');
  await Promise.race([inspect(record,record.root,(k,v)=>{if(seq===generation)line('live',k,v)}),new Promise((_,reject)=>setTimeout(()=>reject(Error('ICP timed out')),60000))]);
  status.textContent='Live site matches release 1';status.className='match';
  line('live','Checked at',new Date().toISOString());
 }catch(e){
  status.className='warn';
  status.textContent=e instanceof Mismatch?e.message:'Unable to verify. Try again before using Nice.';
 }finally{generation++;el('run').disabled=false}
}
addEventListener('pageshow',event=>{if(event.persisted&&!el('run').disabled)run()});
el('run').onclick=run;
el('save').onclick=()=>{
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
 a.download='nice-release-1.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
};
run();
