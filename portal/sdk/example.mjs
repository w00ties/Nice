import {batch,request} from './nice.mjs';
const el=id=>document.getElementById(id);
let data;
function clear(){
 data=null;el('save').hidden=true;el('result').textContent='';
 el('payerRow').hidden=!['SOL','ETH'].includes(el('chain').value);
}
el('form').oninput=clear;
el('form').onsubmit=e=>{
 e.preventDefault();clear();
 try{
  const roots=el('roots').value.trim().split(/\r?\n/).map(x=>x.trim());
  const b=batch(roots);
  const plan=request(el('chain').value,b.root,el('payer').value.trim());
  data={...b,plan};
  el('result').textContent=JSON.stringify({participants:roots.length,root:b.root,plan},null,2);
  el('save').hidden=false;
 }catch(err){el('result').textContent=err.message}
};
el('save').onclick=()=>{
 if(!data)return;
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 a.download='nice-batch-paths.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
};
clear();
