import {check} from './format.js';
const $=id=>document.getElementById(id);
async function read(id){
 const f=$(id).files[0];if(!f)return null;
 if(f.size>4194304)throw Error('File exceeds 4 MB.');
 return JSON.parse(await f.text());
}
const out=$('result');
document.querySelector('form').oninput=()=>out.replaceChildren();
document.querySelector('form').onsubmit=async event=>{
 event.preventDefault();
 const field=document.querySelector('fieldset');
 field.disabled=true;out.textContent='Checking on this device…';
 try{
  const bundle=await read('bundle');
  if(bundle?.format!=='Nice-archive-1')throw Error('Choose the Nice archive, not a backup or a plain receipt.');
  const time=$('time').value;
  const result=await check(bundle,$('pin').value.trim(),time?Date.parse(time+'Z')/1000:0,await read('claim'),await read('challenge'),await read('response'));
  out.replaceChildren();
  for(const line of [result.asset+' · Evidence report',...result.lines,'Registration root',result.root,'Checkpoint reference · do not trust this copy alone',result.key]){
   const item=document.createElement(line.length>=64&&/^([0-9a-f]|x)+$/.test(line)?'code':'p');
   item.textContent=line;out.append(item);
  }
 }catch(err){out.textContent='Check incomplete · '+err.message}
 finally{field.disabled=false}
};
document.querySelector('form').onreset=()=>out.replaceChildren();
