import {Actor,HttpAgent} from '@icp-sdk/core/agent';
import {service,ticketHash} from './service.js';
import {hexOf,sha256,text,base64,base58,keccak_256,unhex,j,requireOk} from './codec.js';
import {secp256k1,schnorr} from '@noble/curves/secp256k1.js';
import {ed25519} from '@noble/curves/ed25519.js';
import {MODE,FORMAT,readJournal} from './journal.js';

export async function bridge(id){
  requireOk(/^(localhost|[a-z0-9-]+\.localhost|127\.0\.0\.1)$/.test(location.hostname),'Regtest pilot supports only a local replica');
  const agent=await HttpAgent.create({host:location.origin,shouldFetchRootKey:true});
  const actor=Actor.createActor(({IDL:I})=>I.Service({
    reserve:I.Func([I.Text,I.Text],[I.Text],[]),confirm:I.Func([I.Text],[I.Text],[]),
    status:I.Func([I.Text],[I.Text],[]),read:I.Func([I.Nat32],[I.Text],[])
  }),{agent,canisterId:id});
  return {reserve:async(c,o)=>JSON.parse(await actor.reserve(c,JSON.stringify(o))),
    confirm:async c=>JSON.parse(await actor.confirm(c)),status:async x=>JSON.parse(await actor.status(x)),
    read:async n=>JSON.parse(await actor.read(n))};
}
export async function history(api,id){
  const h=await api.read(0);
  requireOk(h.number>0&&h.number<=128&&h.registry===id&&h.mode===MODE&&h.format===FORMAT,'No matching checkpoints yet');
  const archive={format:h.format,mode:h.mode,registry:id,blocks:[]};
  for(let i=1;i<=h.number;i++)archive.blocks.push((await api.read(i)).block);
  const pin={registry:id,number:h.number,mode:h.mode,root:h.root};
  // Display inclusion only. The offline verifier checks update signatures separately.
  readJournal(archive,pin,j,()=>{});
  return {archive,pin};
}
export function simulator(){
  const seed=sha256(text('Test-only simulated signing keys'));
  const net={
    publicKey:async k=>k==='sol'?ed25519.getPublicKey(seed):secp256k1.getPublicKey(seed),
    coins:async()=>[{txid:'ab'.repeat(32),vout:1,value:20000}],
    sign:async(k,_,m)=>k==='eth'?secp256k1.sign(m,seed,{prehash:false}):k==='btc'?schnorr.sign(m,seed):ed25519.sign(m,seed),
    send:async()=>{},
    rpc:async(c,m,a)=>m==='eth_getTransactionCount'?'0x0':m==='eth_gasPrice'?'0x3b9aca00':
      m==='getLatestBlockhash'?{value:{blockhash:base58.encode(seed)}}:
      c==='eth'?'0x'+hexOf(keccak_256(unhex(a[0].slice(2)))):base58.encode(base64.decode(a[0]).slice(1,65))
  };
  const code='55'.repeat(32),id='demo-local';
  const api=service(new Map(),net,id,()=>1700000000);
  api.setup('0014'+'ab'.repeat(20),true);api.issue(ticketHash(code));
  const secret=crypto.getRandomValues(new Uint8Array(32));
  return {api,code,id,wallet:{network:'solana:devnet',wallet:base58.encode(ed25519.getPublicKey(secret))},
   sign:m=>base64.encode(ed25519.sign(text(m),secret))};
}
