import {Actor,CanisterStatus,HttpAgent} from '@icp-sdk/core/agent';
import {Principal} from '@icp-sdk/core/principal';
import {IDL} from '@icp-sdk/core/candid';
import {sha224} from '@noble/hashes/sha2.js';
export const wasm='4baa28d8f1a5911e51aeed5e32a617de12a6d8a4a00aeb93924bfaad9d1f3781';
export const owner='l5tip-gixqe-nx6bo-alygr-oxm27-uzn7k-fksej-3flmv-zs7t3-qfg4z-pqe';
export const targets=['hy6rz-3qaaa-aaaae-qkxeq-cai','grtpc-iyaaa-aaaaa-qh5aq-cai','o6mwd-taaaa-aaaah-qvhmq-cai','lnub2-xiaaa-aaaai-ra6ta-cai','vxdhn-3qaaa-aaaac-qhtxq-cai'];
const labels=['Website','ICP log','Registry','Claims','Solana reads'];
export function account(id){
 const p=Principal.fromText(id);
 if(p.toText()!==id||!id.endsWith('-cai')||targets.includes(id))throw Error('Invalid treasury ID');
 const h=sha224(new Uint8Array([...new TextEncoder().encode('\x0aaccount-id'),...p.toUint8Array(),...new Uint8Array(32)]));
 let crc=0xffffffff;
 for(const b of h){crc^=b;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
 return ((~crc)>>>0).toString(16).padStart(8,'0')+Array.from(h,x=>x.toString(16).padStart(2,'0')).join('');
}
export function validate(id,cert,x){
 if(![wasm,'47461670329e99c25561d49ce2b6919bda29b8d8401a15e6f4cd5b5de256630c'].includes(cert.get('module_hash'))||cert.get('controllers')?.map(String).join()!==owner)throw Error('Unexpected treasury module or controller');
 if(x.id!==id||x.version!==1||x.account!==account(id)||JSON.stringify(x.ids)!==JSON.stringify(targets)||x.state.targets.length!==5||typeof x.state.active!=='boolean')throw Error('Unexpected treasury response');
 return x;
}
export async function inspect(id){
 const agent=await HttpAgent.create({host:'https://icp-api.io',retryTimes:0});
 const canisterId=Principal.fromText(id);
 const actor=Actor.createActor(()=>IDL.Service({status:IDL.Func([],[IDL.Text],['query'])}),{agent,canisterId});
 const cert=await CanisterStatus.request({agent,canisterId,paths:['module_hash','controllers']});
 return validate(id,cert,JSON.parse(await actor.status()));
}
export function ready(s){
 return s.active===true&&s.last>0&&Math.abs(Date.now()/1000-s.last)<9*3600&&s.targets.every(t=>t.balance!=null);
}
export const intro='<section class="pool"><h3>Automatic infrastructure treasury</h3><p>One ICP donation helps keep five services online. Nice checks balances about every six hours and sends cycles to services running low. This pool never pays sponsored network fees.</p><button id="readTreasury" type="button" class="primary">Check treasury and show address</button><p class="sub">Contacts ICP to verify the canister and check its latest report.</p><div id="treasuryReport" aria-live="polite"></div></section><h3>Top up one service directly</h3>';
export function attach($,id,read=inspect){
 const button=$('readTreasury'),box=$('treasuryReport');
 button.onclick=async()=>{
  button.disabled=true;box.textContent='Checking treasury...';
  const add=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;box.append(el);return el};
  try{
   const x=await read(id),s=x.state;
   const units=v=>v==null?'unavailable':(Number(v)/1e12).toFixed(3)+' T cycles';
   box.replaceChildren();
   add('h3',s.active?'Treasury enabled':'Treasury paused');
   add('p','Treasury balance '+units(x.cycles)+'. '+(s.last?'Last check '+new Date(s.last*1000).toLocaleString():'Waiting for the first automatic check.'));
   if(ready(s)){
    add('strong','Native ICP only on the Internet Computer');
    add('p','Public, irreversible donation. No refunds. Verify the full account ID in your wallet. Nice can upgrade this treasury.');
    add('code',account(id));
    const copy=add('button','Copy ICP account ID');copy.type='button';
    copy.onclick=async()=>{try{await navigator.clipboard.writeText(account(id));copy.textContent='Copied'}catch{copy.textContent='Select the address above to copy'}};
   }else add('p','Donations by ICP transfer are hidden until a fresh, complete automatic check succeeds. Direct cycle top-ups remain available.');
   add('p','Treasury canister ID for direct cycle top-ups');
   add('code',id);
   add('p','T means one trillion. Each service can receive up to 1 T per day. The treasury keeps 1 T for its own operating costs. It pools ICP until it can convert at least 0.01 ICP plus the 0.0001 ICP ledger fee, up to 1 ICP per pass.');
   const ul=add('ul','');s.targets.forEach((t,i)=>{const li=document.createElement('li');li.textContent=labels[i]+' - '+units(t.balance)+' ('+t.note+')';ul.append(li)});
   add('p','Conversion status: '+(s.conversion||'waiting')+'. Total distributed: '+units(s.spent)+'.');
   const history=add('details','');const summary=document.createElement('summary');summary.textContent='Recent activity';history.append(summary);
   for(const line of s.events.slice().reverse()){const p=document.createElement('p');p.textContent=line;history.append(p)}
   if(!s.events.length)history.append('No transfers recorded yet.');
  }catch{box.textContent='Could not verify the treasury. Use a direct service top-up below or check again later.'}
  finally{button.disabled=false}
 };
}
