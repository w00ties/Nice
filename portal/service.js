import {j,sha,text,base58,base64,hexOf,unhex,keccak_256,requireOk} from './codec.js';
import {btcAddress,bitcoinPlan,ethAddress,ethereumPlan,solanaPlan} from './chains.js';
import {MODE,FORMAT} from './journal.js';
const path=(family,ref='')=>[text('QRecovery/5/regtest/'+family),text(ref||'system')];
export const ticketHash=token=>{requireOk(/^[a-f0-9]{64}$/.test(token),'Expected a private pilot code');return sha('QR5/invite/'+token)};
export const price=events=>events[0].op==='revoke'?0:20000+3000*(events.length-1);
export function service(db,net,registry,now){
  const get=k=>db.get(k),put=(k,v)=>db.set(k,v);
  const pending=()=>get('queue')??[];
  const head=()=>get('head')??{number:0,root:j.genesis(registry),time:0};
  function setup(treasury,mirrors=false){
    requireOk(!get('config')&&/^0014[0-9a-f]{40}$/.test(treasury)&&typeof mirrors==='boolean');
    put('config',{treasury,mirrors});
  }
  function issue(digest){
    requireOk(get('config')&&/^[0-9a-f]{128}$/.test(digest)&&!get('t'+digest));
    put('t'+digest,{id:null});
  }
  function lookup(id){
    requireOk(typeof id==='string'&&/^[0-9a-f]{128}$/.test(id));
    const row=get('i'+id);requireOk(row,'Unknown order');return row;
  }
  function status(id){
    const {sats,address,number,accepted}=lookup(id);
    return {id,sats,address,number,accepted,network:'bitcoin:regtest'};
  }
  // A durable per-operation lease covers every inter-canister await.
  async function exclusive(key,work){
    const k='lock'+key,old=get(k),n=now();
    requireOk(!old||n>=old.until,'Operation in progress');
    const lease={start:n,until:n+1800};put(k,lease);
    const current=()=>requireOk(get(k)?.start===n,'Superseded operation');
    try{return await work(current)}finally{if(get(k)?.start===n)put(k,null)}
  }
  async function reserve(code,events){
    const digest=ticketHash(code),t=get('t'+digest);
    requireOk(t&&head().number<128,'Invalid code or full pilot');
    const id=j.order(events);
    requireOk(!t.id||t.id===id,'Code already bound');
    if(get('i'+id)){requireOk(t.id===id,'Use the original code for this order');return status(id)}
    return exclusive('reserve'+id,async current=>{
      const state=get('t'+digest);
      requireOk((!state.id||state.id===id)&&(!state.next||now()>=state.next),'Retry later');
      put('t'+digest,{id,next:now()+60});
      const sats=price(events);
      const key=sats?await net.publicKey('btc',path('btc',id)):null;
      current();
      put('i'+id,{id,events,key:key?hexOf(key):null,address:key?btcAddress(key):null,sats,accepted:false,number:null,next:0});
      if(!sats)enqueue(id,null);
      return status(id);
    });
  }
  function enqueue(id,utxo){
    const row=lookup(id),q=pending();
    requireOk(head().number+Math.ceil((q.length+1)/8)<=128&&q.length<64,'Queue full');
    requireOk(!row.accepted);
    put('i'+id,{...row,accepted:true,utxo,time:now()});put('queue',[...q,id]);
  }
  async function confirm(code){
    const id=get('t'+ticketHash(code))?.id;
    const row=lookup(id);if(row.accepted)return status(id);
    return exclusive('payment'+id,async current=>{
      requireOk(now()>=row.next,'Wait one minute between checks');
      put('i'+id,{...row,next:now()+60});
      const us=await net.coins(row.address);
      current();
      const u=us.find(u=>u.value===row.sats&&/^[a-f0-9]{64}$/.test(u.txid)&&Number.isSafeInteger(u.vout)&&u.vout>=0&&u.vout<=4294967295);
      if(u){requireOk(!get('spent'+u.txid+':'+u.vout),'Duplicate payment');enqueue(id,u);put('spent'+u.txid+':'+u.vout,id)}
      return status(id);
    });
  }
  function close(force=false){
    const ids=pending().slice(0,8),h=head();
    if(!ids.length||(!force&&ids.length<8&&now()<lookup(ids[0]).time+86400))return null;
    const rows=ids.map(lookup),orders=rows.map(r=>r.events);
    const n=h.number+1,root=j.batch(registry,n,h.root,orders);
    const inputs=rows.filter(r=>r.sats).map(r=>({...r.utxo,address:r.address,id:r.id,key:r.key}));
    const task={root,inputs,btc:inputs.length?'pending':'needs sponsor',eth:'disabled',sol:'disabled'};
    if(get('config').mirrors){task.eth='pending';task.sol='pending'}
    put('job'+n,task);
    put('b'+n,{orders,root});
    put('head',{number:n,root,time:now()});
    put('queue',pending().slice(ids.length));
    for(const r of rows)put('i'+r.id,{...r,events:undefined,number:n});
    return {number:n,root};
  }
  const job=n=>{requireOk(Number.isInteger(n)&&n>=1&&n<=head().number);return get('job'+n)};
  const patch=(n,p)=>put('job'+n,{...job(n),...p});
  async function sponsor(n){
    return exclusive('btc'+n,async current=>{
      requireOk(job(n).btc==='needs sponsor');
      const id='sponsor-'+n,key=await net.publicKey('btc',path('btc',id)),address=btcAddress(key);
      const us=await net.coins(address);current();
      const coin=us.find(u=>u.value===20000);
      if(coin)patch(n,{inputs:[{id,key:hexOf(key),address,...coin}],btc:'pending'});
      return {address,sats:20000,ready:!!coin};
    });
  }
  async function publish(n,chain,retry=false){
    requireOk(['btc','eth','sol'].includes(chain));
    return exclusive(chain+n,async current=>{
      let a=job(n);
      requireOk(['pending','signed'].includes(a[chain])||(retry&&a[chain]==='submitted'),'No pending job');
      const name=chain+'Raw';
      let raw=a[name],id=a[chain+'Id'];
      if(!raw){
        if(chain==='btc'){
          const p=bitcoinPlan(a.inputs,a.root,get('config').treasury),sigs=[];
          for(let i=0;i<a.inputs.length;i++)sigs.push(await net.sign('btc',path('btc',a.inputs[i].id),p.digests[i]));
          raw=hexOf(p.finish(sigs));id=p.txid;
        }else if(chain==='eth'){
          const k=await net.publicKey('eth',path('eth'));
          const from=ethAddress(k);
          const nonce=Number(await net.rpc('eth','eth_getTransactionCount',[from,'pending']));
          const gas=Number(await net.rpc('eth','eth_gasPrice',[]));
          const plan=ethereumPlan(a.root,k,nonce,gas);
          const signed=plan.finish(await net.sign('eth',path('eth'),plan.digest));
          raw='0x'+hexOf(signed);id='0x'+hexOf(keccak_256(signed));
        }else{
          const key=await net.publicKey('sol',path('sol'));
          const recent=await net.rpc('sol','getLatestBlockhash',[{commitment:'finalized'}]);
          const p=solanaPlan(a.root,key,recent.value.blockhash),sig=await net.sign('sol',path('sol'),p.message);
          raw=base64.encode(p.finish(sig));id=base58.encode(sig);
        }
        current();patch(n,{[name]:raw,[chain+'Id']:id,[chain]:'signed'});
      }
      if(chain==='btc')await net.send(unhex(raw));
      else {
        const got=chain==='eth'?await net.rpc(chain,'eth_sendRawTransaction',[raw]):
          await net.rpc(chain,'sendTransaction',[raw,{encoding:'base64',preflightCommitment:'confirmed'}]);
        requireOk(got===id,'Unexpected network receipt');
      }
      current();patch(n,{[chain]:'submitted'});return id;
    });
  }
  async function tick(){
    close();
    for(const chain of ['btc','eth','sol']){
      for(let i=1;i<=head().number;i++){
        const task=job(i);
        if(!['pending','signed'].includes(task[chain]))continue;
        const count=task[chain+'Tries']??0;
        if(count<3){
          patch(i,{[chain+'Tries']:count+1});
          try{await publish(i,chain)}catch{/* retry same bytes on the next hourly tick */}
        }
        break;
      }
    }
  }
  function read(n){
    const h=head();
    if(n===0)return {format:FORMAT,mode:MODE,registry,...h,waiting:pending().length};
    const {btc,eth,sol,btcId,ethId,solId}=job(n);
    return {block:get('b'+n),delivery:{btc,eth,sol,btcId,ethId,solId}};
  }
  async function accounts(){
    return {eth:ethAddress(await net.publicKey('eth',path('eth'))),sol:base58.encode(await net.publicKey('sol',path('sol')))};
  }
  return {setup,issue,reserve,confirm,status,read,close,tick,publish,sponsor,accounts};
}
