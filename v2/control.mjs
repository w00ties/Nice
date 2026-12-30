import { generateKeyPairSync,createPublicKey,createPrivateKey,sign,verify,randomBytes,
  createCipheriv,createDecipheriv,scryptSync } from 'node:crypto';
import { check,bytes,H,verifyPath } from './batch.mjs';
import { verifyAnchor,checkBitcoin,base64 } from './bitcoin.mjs';
import { checkEthereum } from './ethereum.mjs';

const SLH='slh-dsa-shake-256s';
const context=Buffer.from('qrecovery-v2-control');
const spki=key=>key.export({format:'der',type:'spki'}).toString('base64');
const random=n=>randomBytes(n).toString('hex');
function publicKey(pk){
  const key=createPublicKey({key:base64(pk,256),format:'der',type:'spki'});
  check(key.asymmetricKeyType===SLH && spki(key)===pk,'Wrong recovery key'); return key;
}
export function validateWallet(network,wallet){
  check(typeof network==='string' && typeof wallet==='string');
  if(['bitcoin:regtest','bitcoin:mainnet','bitcoin:testnet4'].includes(network))
    check(/^0014[0-9a-f]{40}$/.test(wallet),'Expected P2WPKH scriptPubKey');
  else if(['solana:devnet','solana:mainnet-beta'].includes(network)){
    const y=bytes(wallet,32);
    y[31]&=127;
    const coord=BigInt('0x'+Buffer.from(y).reverse().toString('hex'));
    check(coord>1n && coord<(1n<<255n)-20n && ![
      '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
      'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a'
    ].includes(y.toString('hex')),'Invalid Ed25519 key');
  } else {
    check(/^eip155:[1-9][0-9]{0,19}$/.test(network) && /^0x[0-9a-f]{40}$/.test(wallet)
      && !/^0x0+$/.test(wallet),'Expected supported network and wallet');
  }
}
export function statement({network,wallet,pk}){
  validateWallet(network,wallet); publicKey(pk);
  return ['QRecovery v2 | Historical control only. No transfers or spending permission.',
    'Network: '+network,'Wallet: '+wallet,'Recovery (SLH-DSA-SHAKE-256s SPKI): '+pk].join('\n');
}
export function create(network,wallet) {
  validateWallet(network,wallet);
  const pair=generateKeyPairSync(SLH);
  return {network,wallet,pk:spki(pair.publicKey),salt:random(64),
    secret:pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64')};
}
function privateKey(note){
  const key=createPrivateKey({key:base64(note.secret,512),format:'der',type:'pkcs8'});
  check(spki(createPublicKey(key))===note.pk,'Private note mismatch');return key;
}
export function protect(note,password){
  const salt=randomBytes(32),iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',derive(password,salt),iv);
  const ct=Buffer.concat([cipher.update(JSON.stringify(note)),cipher.final()]);
  return {format:'QR2-scrypt17-aes256gcm',salt:salt.toString('hex'),iv:iv.toString('hex'),
    data:ct.toString('base64'),tag:cipher.getAuthTag().toString('hex')};
}
function derive(password,salt){
  check(Buffer.isBuffer(password) && password.length>=16 && password.length<=1024,'Use a separate strong passphrase file (16–1024 bytes)');
  return scryptSync(password,salt,32,{N:131072,r:8,p:1,maxmem:192*1024*1024});
}
export function unlock(box,password){
  check(box.format==='QR2-scrypt17-aes256gcm');
  const d=createDecipheriv('aes-256-gcm',derive(password,bytes(box.salt,32)),bytes(box.iv,12));
  d.setAuthTag(bytes(box.tag,16));
  const note=JSON.parse(Buffer.concat([d.update(base64(box.data,4096)),d.final()]));
  privateKey(note); statement(note); bytes(note.salt,64);
  return note;
}
export async function enrollment(opening,walletSignature){
  const {network,wallet,pk,salt}=opening;
  const msg=statement(opening);
  checkWalletSignature(network,wallet,msg,walletSignature);
  const record=Buffer.from(JSON.stringify([network,wallet,pk,walletSignature]));
  const commitment=H(3,bytes(salt,64),record).toString('hex');
  return {commitment,opening:{network,wallet,pk,salt,walletSignature}};
}
export function checkWalletSignature(network,wallet,msg,walletSignature){
  validateWallet(network,wallet);
  check(typeof walletSignature==='string' && walletSignature.length<=512);
  if(network.startsWith('bitcoin:'))checkBitcoin(msg,wallet,walletSignature);
  else if(network.startsWith('solana:')){
    const key=createPublicKey({key:Buffer.from('302a300506032b6570032100'+wallet,'hex'),format:'der',type:'spki'});
    check(verify(null,Buffer.from(msg),key,base64(walletSignature,64)),'Invalid Solana signature');
  } else {
    checkEthereum(msg,wallet,walletSignature);
  }
}
export function challenge(network,wallet,blockHash){
  validateWallet(network,wallet);bytes(blockHash,32);
  return {network,wallet,blockHash,nonce:random(32)};
}
function digest(c,commitment,root){
  return H(4,bytes(c.blockHash,32),bytes(c.nonce,32),bytes(commitment,64),bytes(root,64));
}
async function evidence(opening,signature,receipt,c) {
  check(c.wallet===opening.wallet && c.network===opening.network,'Different wallet requested');
  const e=await enrollment(opening,signature);
  check(e.commitment===receipt.commitment,'Wrong wallet commitment');
  const root=verifyPath(e.commitment,receipt.path);
  const txid=verifyAnchor(root,receipt.anchor,c.blockHash);
  return {...e,txid,digest:digest(c,e.commitment,root)};
}
export async function prove(note,walletSignature,receipt,c){
  const e=await evidence(note,walletSignature,receipt,c);
  const signature=sign(null,e.digest,{key:privateKey(note),context}).toString('base64');
  return {format:'QR2-proof',opening:e.opening,receipt,signature};
}
export async function verifyProof(proof,expected){
  check(proof.format==='QR2-proof');
  const e=await evidence(proof.opening,proof.opening.walletSignature,proof.receipt,expected);
  const sig=base64(proof.signature,29792);
  check(sig.length===29792 && verify(null,e.digest,{key:publicKey(e.opening.pk),context},sig),'Invalid recovery signature or challenge');
  return {validAgainstPinnedBlock:true,network:e.opening.network,wallet:e.opening.wallet,txid:e.txid,
    blockHash:expected.blockHash,nonceConsumptionChecked:false,ownershipOrBalanceProven:false,fundsRecovered:false};
}
