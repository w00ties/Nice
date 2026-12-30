export function requireOk(ok,msg='Invalid pilot record'){if(!ok)throw Error(msg)}
export const MODE='fusion-regtest';
export const FORMAT='QR5-history';
// The mode is part of the hash domain and the recovery challenge.
// Never change these constants to upgrade an existing journal.
export const LIVE='qr6-mainnet-sha3-512-slh-shake-256s';
export const LIVE_FORMAT='QR6-history';
const idPattern=/^[a-f0-9]{128}$/;
const pkPattern=/^MFAwCwYJYIZIAWUDBAMeA0EA[A-Za-z0-9+/]{85}[AQgw]==$/;
const exact=(v,names)=>requireOk(v && Object.keys(v).sort().join(' ')===names);
export function fields(e){
  requireOk(idPattern.test(e?.id)&&typeof e.id==='string');
  if(e.op==='register'){
    exact(e,'id op pk seal stop');
    requireOk(pkPattern.test(e.pk)&&pkPattern.test(e.stop)&&e.pk!==e.stop&&idPattern.test(e.seal));
    return [e.op,e.id,e.pk,e.stop,e.seal];
  }
  requireOk(typeof e.auth==='string'&&e.auth.length===39724&&/^[A-Za-z0-9+/]+=$/.test(e.auth));
  if(e.op==='rotate'){
    exact(e,'auth id op pk prior seal');
    requireOk(pkPattern.test(e.pk)&&idPattern.test(e.prior)&&idPattern.test(e.seal));
    return [e.op,e.id,e.pk,e.prior,e.seal,e.auth];
  }
  exact(e,'auth by id op');
  requireOk(e.op==='revoke'&&['active','emergency'].includes(e.by));
  return [e.op,e.id,e.by,e.auth];
}
export function journal(hash,mode=MODE){
  requireOk(mode===MODE||mode===LIVE,'Unknown journal suite');
  const H=(...x)=>hash(JSON.stringify([mode===LIVE?'QR6':'QR5',...x]));
  function order(events){
    requireOk(Array.isArray(events)&&events.length>=1&&events.length<=8);
    const arr=events.map(fields);
    requireOk(arr.every(a=>a.every(x=>typeof x==='string'))&&new Set(events.map(e=>e.id)).size===events.length);
    requireOk(arr.length===1||arr.every(x=>x[0]==='register'));
    for(const e of events)if(e.op==='register')
      requireOk(hash(JSON.stringify(['QR4','id',e.pk,e.stop]))===e.id,'Wrong public key binding');
    return H('order',arr);
  }
  function batch(registry,number,previous,orders){
    requireOk(typeof registry==='string'&&/^[a-z0-9-]{5,64}$/.test(registry));
    requireOk(Number.isInteger(number)&&number>=1&&number<=128&&idPattern.test(previous));
    requireOk(Array.isArray(orders)&&orders.length>=1&&orders.length<=8);
    let row=orders.map(es=>H('leaf',order(es)));
    while(row.length>1){
      const next=[];
      for(let i=0;i<row.length;i+=2)next.push(H('pair',row[i],row[i+1]??row[i]));
      row=next;
    }
    return H('checkpoint',mode,registry,number,previous,orders.length,row[0]);
  }
  return {mode,order,batch,genesis:registry=>H('genesis',mode,registry)};
}
export function pinParts(p){
  exact(p,'mode number registry root');
  requireOk([MODE,LIVE].includes(p.mode)&&Number.isInteger(p.number)&&p.number>0&&p.number<=128&&typeof p.registry==='string'&&/^[a-z0-9-]{5,64}$/.test(p.registry)&&typeof p.root==='string'&&idPattern.test(p.root));
  return [p.mode,p.number,p.registry,p.root];
}
// A journal authenticates ordered public submissions. Validate credentials separately.
export function readJournal(a,expected,j,apply){
  exact(a,'blocks format mode registry');
  requireOk(a.format===(j.mode===LIVE?LIVE_FORMAT:FORMAT)&&a.mode===j.mode&&Array.isArray(a.blocks)&&a.blocks.length<=128);
  const end=expected?pinParts(expected)[1]:a.blocks.length;
  requireOk(end>0&&end<=a.blocks.length,'Incomplete archive');
  const map=new Map(),ignored=[],seen=new Set();
  let root=j.genesis(a.registry);
  for(let i=0;i<end;i++){
    const b=a.blocks[i];exact(b,'orders root');
    root=j.batch(a.registry,i+1,root,b.orders);
    requireOk(root===b.root,'Archive root mismatch');
    for(const es of b.orders){
      const key=j.order(es);requireOk(!seen.has(key),'Repeated order');seen.add(key);
      for(const e of es){
        try{apply(map,e)}catch{ignored.push({number:i+1,id:e.id})}
      }
    }
  }
  const pin={mode:a.mode,registry:a.registry,number:end,root};
  if(expected)requireOk(JSON.stringify(pinParts(pin))===JSON.stringify(pinParts(expected)),'Independent checkpoint does not match history');
  return {pin,map,ignored,txid:null,state:null};
}
