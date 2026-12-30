import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {connect} from '../sponsor/client.js';
import {Actor,HttpAgent,CanisterStatus} from '@icp-sdk/core/agent';
import {Principal} from '@icp-sdk/core/principal';
import {IDL} from '@icp-sdk/core/candid';
const file=p=>readFileSync(new URL(p,import.meta.url));
const digest=b=>createHash('sha256').update(b).digest('hex');
export function nextStep({site,version,enabled,active,busy}){
 if(!['bridge','community'].includes(version)||![0,1].includes(enabled)||typeof active!=='boolean'||typeof busy!=='boolean')throw Error('Unexpected release or status');
 if(!site)return 'site';
 if(version==='community'&&enabled&&active)return 'done';
 if(busy)throw Error('Worker busy. Wait for the current operation to finish.');
 if(version==='bridge')return 'upgrade';
 if(active)throw Error('Worker active with paused sponsor. Inspect status before restarting.');
 return 'start';
}

// Pre-seal maintenance is permitted only while there is no publication to interrupt.
export function pendingGuard(status,summary,found,now=BigInt(Date.now())*1000000n){
 const fields=status.split('|');
 if(fields.length!==4||fields[0]!=='0'||fields[3]!=='1'||found!=='1'||
    !/^(?:[1-9]|[1-5][0-9]|6[0-4])$/.test(fields[1])||!/^\d{19}$/.test(fields[2]))
  throw Error('Expected the original pending batch only. Use finish after live verification.');
 const jobs=summary.match(/Job \{ done: 0, id: "", sent: 0, attempts: 0, next: 0, reason: "" \}/g);
 if(!summary.includes('State { active: true, busy: false,')||jobs?.length!==4)
  throw Error('Worker has activity or is paused. No in-place upgrade.');
 const remaining=BigInt(fields[2])-now;
 if(remaining<=1800000000000n||remaining>86460000000000n)
  throw Error('Outside the pre-seal maintenance window. Check the clock or use finish after verification.');
 return fields[2];
}
async function inspect(){
 const s='f3sms-niaaa-aaaad-qmseq-cai',w='4iqnt-ayaaa-aaaag-azmza-cai',a='hy6rz-3qaaa-aaaae-qkxeq-cai';
 for(const [dir,key,id] of [['app','nice_app',a],['autonomous','nice_worker',w],['sponsor','nice_sponsor',s]]){
  if(JSON.parse(file('../'+dir+'/.icp/data/mappings/ic.ids.json'))[key]!==id)throw Error('Wrong mapping for '+key);
 }
 const agent=await HttpAgent.create({host:'https://icp-api.io',retryTimes:0});
 const moduleHash=async id=>(await CanisterStatus.request({agent,canisterId:Principal.fromText(id),paths:['module_hash']})).get('module_hash');
 const [wh,sh,web]=await Promise.all([moduleHash(w),moduleHash(s),fetch('https://'+a+'.icp.net/',{redirect:'error',signal:AbortSignal.timeout(30000),cache:'no-store'})]);
 if(!web.ok)throw Error('Cannot check current website HTTP '+web.status);
 if(wh!=='ac275b66c6dbc55eebfe8b9b96f30b334464edb24aca7bf687813ec795e223f4'&&wh!==digest(file('../autonomous/worker.wasm')))throw Error('Worker changed');
 const version=sh==='c78f9e941e67ef3864cfdfb201062a014a3d5cd4e678207b03682d536d78d0c8'||sh===digest(file('community.wasm'))?'community':sh===digest(file('../autonomous/bridge.wasm'))?'bridge':'unknown';
 const site=digest(new Uint8Array(await web.arrayBuffer()))===digest(file('../app/dist/index.html'));
 const board=await connect(s);
 const worker=Actor.createActor(()=>IDL.Service({status:IDL.Func([],[IDL.Text],['query'])}),{agent,canisterId:Principal.fromText(w)});
 const [status,summary]=await Promise.all([board.status(),worker.status()]);
 const flags=summary.match(/State \{ active: (true|false), busy: (true|false),/);
 if(!flags)throw Error('Unknown worker status');
 const mode=process.argv[2];
 if(['window','before','after'].includes(mode)){
  const expected=mode==='after'?'community':'bridge';
  if(version!==expected||(mode!=='window'&&!site))throw Error('Unexpected site or sponsor version.');
  const id=await board.find(file('mainnet-test.txt').toString().trim());
  const deadline=pendingGuard(status,summary,id);
  if(mode==='after'){
   if(deadline!==process.argv[3]||!board.suggest)throw Error('Check the sponsor deadline and installed module.');
   return 'Verified community module, site, worker and original queued test with unchanged deadline.';
  }
  return deadline;
 }
 return nextStep({site,version,enabled:Number(status.split('|')[3]),active:flags[1]==='true',busy:flags[2]==='true'});
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(await inspect());
