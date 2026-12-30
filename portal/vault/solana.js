import {cat,bytes,base58,base64,hexOf,text,requireOk as ok} from '../codec.js';
import {ed25519} from '@noble/curves/ed25519.js';
// Supported Nice transactions have one static signer, legacy or v0, no lookup tables.
export function verifyMemo(root,publisher,id,encoded){
 const b=base64.decode(encoded);let p=0;
 function take(n){ok(p+n<=b.length);p+=n;return b.slice(p-n,p)}
 function byte(){return take(1)[0]}
 function len(){let n=byte();if(n<128)return n;const high=byte();ok(high>0&&high<128);return (n&127)+128*high}
 ok(b.length<=1232&&len()===1);
 const sig=take(64),msg=b.slice(p),v=b[p]===128;if(v)byte();
 ok(byte()===1&&byte()===0);
 const ro=byte(),n=len();ok(n>1&&n<=64&&ro<n);
 const keys=Array.from({length:n},()=>base58.encode(take(32)));
 ok(keys[0]===publisher&&base58.encode(sig)===id&&ed25519.verify(sig,msg,base58.decode(publisher),{zip215:false}),'Invalid Solana publisher signature');
 take(32);
 let count=0;
 for(let i=len();i>0;i--){
  const program=byte(),accounts=take(len()),data=take(len());
  ok(program>0&&program<n&&accounts.every(a=>a<n));
  if(keys[program]==='MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'){
   ok(hexOf(data)===hexOf(text('QR06:'+root)),'Wrong signed memo');count++;
  }
 }
 if(v)ok(len()===0,'Lookup tables unsupported');
 ok(p===b.length&&count===1,'Expected one Nice memo');
}

export function fromParsed(e,row){
 ok(row.slot===e.observation.height&&row.meta?.err===null);
 const {accountKeys:keys,instructions,recentBlockhash}=row.transaction.message;
 ok(keys.length<=64&&instructions.length<=20&&keys.every((k,i)=>k.signer===(i===0)&&k.source!=='lookupTable'));
 const size=n=>n<128?bytes(n):bytes(128|(n&127),n>>7);
 const list=b=>cat(size(b.length),b);
 const head=cat(bytes(1,0,keys.filter(k=>!k.writable).length,keys.length),...keys.map(k=>base58.decode(k.pubkey)),base58.decode(recentBlockhash),size(instructions.length));
 const index=key=>{const n=keys.findIndex(k=>k.pubkey===key);ok(n>=0);return n};
 const id=e.observation.id;
 for(const accounts of [bytes(0),bytes()]){
  const ix=instructions.map(i=>{
   const memo=i.programId==='MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
   return cat(bytes(index(i.programId)),list(memo?accounts:bytes(...i.accounts.map(index))),list(memo?text(i.parsed):base58.decode(i.data)));
  });
  for(const version of [false,true]){
   const msg=cat(version?bytes(128):bytes(),head,...ix,version?bytes(0):bytes());
   if(ed25519.verify(base58.decode(id),msg,base58.decode(e.spec.signer),{zip215:false})){
    const transaction=base64.encode(cat(bytes(1),base58.decode(id),msg));
    verifyMemo(e.root,e.spec.signer,id,transaction);return {transaction};
   }
  }
 }
 throw Error('Cannot reconstruct signed Solana message');
}
