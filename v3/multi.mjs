import { randomBytes,sign,verify } from 'node:crypto';
import { check,bytes,u32,H,pathFor,verifyPath } from '../v2/batch.mjs';
import { verifyAnchor,base64 } from '../v2/bitcoin.mjs';
import { validateWallet,checkWalletSignature } from '../v2/control.mjs';
import { derive,decodePublic } from './keys.mjs';
import { canonical } from './address.mjs';

const INNER=0x51523349; // QR3I, independent of the public batch number
const context=Buffer.from('qrecovery-v3-selective-control');
export const MAX=128;
const hex=b=>b.toString('hex');

function validateList(entries){
  check(Array.isArray(entries) && entries.length>=1 && entries.length<=MAX,'Use 1–128 wallet entries');
  const seen=new Set();
  for(const {network,wallet} of entries){
    validateWallet(network,wallet);
    const id=JSON.stringify([network,wallet]);
    check(!seen.has(id),'Duplicate wallet on same network'); seen.add(id);
  }
}
export function declaration({network,wallet,pk}){
  validateWallet(network,wallet);decodePublic(pk);
  return ['QRecovery v3 | Historical control only. No transfers or spending permission.',
    'I designate this recovery key to present future evidence for this address.',
    'Sign only if I control this recovery key.',
    'Network: '+network,'Wallet: '+wallet,'Recovery (SLH-DSA-SHAKE-256s SPKI): '+pk].join('\n');
}
export function prepare(wallets){
  check(Array.isArray(wallets) && wallets.length<=MAX);
  wallets=wallets.map(canonical);
  validateList(wallets);
  const seed=hex(randomBytes(64));
  const entries=wallets.map(({network,wallet},index)=>{
    const {pk,salt}=derive(seed,index,{network,wallet});
    return {network,wallet,pk,salt};
  });
  return {stage:'draft',seed,entries};
}
export function requests(draft){
  check(draft.stage==='draft');
  return draft.entries.map((e,index)=>({index,network:e.network,wallet:e.wallet,message:declaration(e)}));
}
function openingOf({network,wallet,pk,salt,walletSignature}){
  return {network,wallet,pk,salt,walletSignature};
}
function leaf(e,i){
  const msg=declaration(e);
  checkWalletSignature(e.network,e.wallet,msg,e.walletSignature);
  return hex(H(30,u32(i),bytes(e.salt,64),Buffer.from(JSON.stringify([msg,e.walletSignature]))));
}
// Only this count and blinded inner root go to the service. The exact count
// enters both tree verification and order hashing. An index must be < count.
export function orderCommitment({count,root}){
  check(Number.isInteger(count) && count>=1 && count<=MAX,'Invalid slot count');
  return hex(H(31,u32(count),bytes(root,64)));
}
export function enroll(draft,signatures){
  check(draft.stage==='draft'); validateList(draft.entries);
  check(Array.isArray(signatures) && signatures.length===draft.entries.length,'One signature per wallet required');
  const entries=draft.entries.map((e,i)=>{
    let walletSignature=signatures[i];
    if(e.network.startsWith('bitcoin:') && typeof walletSignature==='string' && walletSignature.startsWith('Ak'))
      walletSignature='smp'+walletSignature;
    return openingOf({...e,walletSignature});
  });
  const leaves=entries.map(leaf);
  const {root,count}=pathFor(INNER,leaves,0);
  return {stage:'signed',seed:draft.seed,entries,leaves,order:{count,root}};
}
function cleanPath({id,index,count,siblings,root}){
  return {id,index,count,siblings:[...siblings],root};
}
function cleanReceipt({commitment,path,anchor}){
  const {stripped,header,index,branch}=anchor;
  return {commitment,path:cleanPath(path),anchor:{stripped,header,index,branch:[...branch]}};
}
function checkReceipt(order,r,hash){
  check(orderCommitment(order)===r.commitment,'Wrong order');
  const root=verifyPath(r.commitment,r.path);
  return verifyAnchor(root,r.anchor,hash);
}
export function finalize(signed,receipt,blockHash){
  check(signed.stage==='signed');
  validateList(signed.entries);
  const leaves=signed.entries.map(leaf);
  const {count,root}=pathFor(INNER,leaves,0);
  check(root===signed.order.root && count===signed.order.count,'Inconsistent order');
  checkReceipt({count,root},receipt,blockHash);
  return {stage:'final',seed:signed.seed,entries:signed.entries.map(openingOf),leaves,
    receipt:cleanReceipt(receipt),blockHash};
}
function evidence(p,c){
  check(p.format==='QR3-proof' && p.inner.id===INNER,'Wrong proof version');
  const {opening:e,inner:t,receipt:r}=p;
  check(c.network===e.network && c.wallet===e.wallet,'Different wallet requested');
  const item=leaf(e,t.index);
  verifyPath(item,t);
  const txid=checkReceipt(t,r,c.blockHash);
  const digest=H(32,bytes(c.blockHash,32),bytes(c.nonce,32),bytes(item,64),
    bytes(r.commitment,64),bytes(r.path.root,64),bytes(txid,32));
  return {txid,digest};
}
export function prove(backup,c){
  check(backup.stage==='final' && backup.blockHash===c.blockHash,'Expected finalized backup for pinned block');
  const i=backup.entries.findIndex(x=>x.network===c.network && x.wallet===c.wallet);
  check(i>=0,'Wallet is outside this registration');
  const opening=openingOf(backup.entries[i]);
  const proof={format:'QR3-proof',opening,inner:pathFor(INNER,backup.leaves,i),
    receipt:cleanReceipt(backup.receipt)};
  const {digest}=evidence(proof,c);
  const child=derive(backup.seed,i,opening);
  check(child.pk===opening.pk && child.salt===opening.salt,'Backup does not match recovery key');
  const signature=sign(null,digest,{key:child.key,context});
  check(verify(null,digest,{key:decodePublic(opening.pk),context},signature),'Signature self-check failed');
  return {...proof,signature:signature.toString('base64')};
}
export function verifyOne(proof,expected){
  const {txid,digest}=evidence(proof,expected);
  const sig=base64(proof.signature,29792);
  check(sig.length===29792 && verify(null,digest,{key:decodePublic(proof.opening.pk),context},sig),
    'Invalid recovery signature or challenge');
  return {validForRequestedAddressAtPinnedBlock:true,network:expected.network,wallet:expected.wallet,
    blockHash:expected.blockHash,txid,otherAddressesVerified:false,ownershipOrBalanceProven:false,
    nonceConsumptionChecked:false,feePaymentVerified:false,fundsRecovered:false};
}
