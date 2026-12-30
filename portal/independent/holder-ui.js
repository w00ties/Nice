import {generate} from './holder.js';
const $=x=>document.getElementById(x);
const names={ask:'challenge',reply:'response',claim:'public-claim'};
const form=$('tool'),out=$('status');
const offline=location.protocol==='file:';
function render(){
 const mode=$('mode').value;
 for(const el of form.querySelectorAll('[data-for]')){
  el.hidden=!el.dataset.for.split(' ').includes(mode);
  for(const field of el.querySelectorAll('input,select'))field.disabled=el.hidden;
 }
 $('go').textContent={ask:'Save challenge',reply:'Review private response',claim:'Review public claim'}[mode];
 $('go').disabled=!offline;
 out.textContent=offline?'':'Open the extracted HTML file directly from your device.';
}
$('mode').onchange=()=>{const m=$('mode').value;form.reset();$('mode').value=m;render()};
form.oninput=()=>out.textContent='';
render();
async function read(id){
 const f=$(id).files[0];
 if(!f||f.size>4194304)throw Error('Choose a JSON file up to 4 MiB.');
 return JSON.parse(await f.text());
}
form.onsubmit=async event=>{
 event.preventDefault();if(!offline||$('fields').disabled)return;
 const mode=$('mode').value;
 const password=$('password').value;$('password').value='';
 $('fields').disabled=true;
 out.textContent='Checking locally. Signing may take a few minutes.';
 try{
  const data=await generate({mode,password,file:mode==='ask'?null:await read('backup'),
   archive:mode==='reply'?null:await read('archive'),challenge:mode==='reply'?await read('challenge'):null,
   chain:$('chain').value,address:$('address').value.trim(),replacement:$('replacement').value.trim(),
   pin:$('pin').value.trim(),cutoff:Date.parse($('time').value+'Z')/1000},lines=>confirm(lines.join('\n')+'\n\nCreate this file?'));
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  a.download='Nice-'+names[mode]+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  out.textContent='Created '+a.download+'. Check your downloads. Nothing was published.';
 }catch(e){out.textContent=e instanceof SyntaxError?'Invalid JSON. Check the selected file.':e.message}
 finally{$('fields').disabled=false}
};
