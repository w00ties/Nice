import { check } from '../v2/batch.mjs';
import { validateWallet } from '../v2/control.mjs';
const alphabet='qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const generators=[0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3];
const base58='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

// Strict SegWit v0, 20-byte witness program only. Its 160 bits fill 32 words.
function bitcoin(network,address){
  const hrp=({'bitcoin:mainnet':'bc','bitcoin:testnet4':'tb','bitcoin:regtest':'bcrt'})[network];
  check(hrp && (address===address.toLowerCase() || address===address.toUpperCase()),'Unsupported Bitcoin address');
  address=address.toLowerCase();
  check(address.startsWith(hrp+'1q') && address.length===hrp.length+40,'Expected native P2WPKH on selected network');
  const data=Array.from(address.slice(hrp.length+1),x=>alphabet.indexOf(x));
  check(data.every(x=>x>=0),'Bad Bech32 character');
  const codes=Array.from(hrp,x=>x.charCodeAt(0));
  let sum=1;
  for(const x of [...codes.map(c=>c>>5),0,...codes.map(c=>c&31),...data]){
    const hi=sum>>>25;
    sum=((sum&0x1ffffff)<<5)^x;
    for(let bit=0;bit<5;bit++)if(hi&(1<<bit))sum^=generators[bit];
  }
  check(sum===1,'Bad Bitcoin checksum');
  const program=data.slice(1,-6).reduce((acc,x)=>(acc<<5n)+BigInt(x),0n);
  return '0014'+program.toString(16).padStart(40,'0');
}
function solana(address){
  check(address.length>=32 && address.length<=44);
  let n=0n;
  for(const char of address){
    const x=base58.indexOf(char);check(x>=0,'Bad Base58 character');
    n=n*58n+BigInt(x);
  }
  const digits=n===0n?'':n.toString(16);
  const wallet='00'.repeat(address.match(/^1*/)[0].length)+(digits.length%2?'0':'')+digits;
  check(wallet.length===64,'Expected Solana public key');return wallet;
}
export function canonical({network,wallet}){
  check(typeof network==='string' && typeof wallet==='string' && wallet.length<=90);
  if(network.startsWith('bitcoin:') && !/^0014[0-9a-f]{40}$/.test(wallet))wallet=bitcoin(network,wallet);
  if(network.startsWith('solana:') && !/^[0-9a-f]{64}$/.test(wallet))wallet=solana(wallet);
  validateWallet(network,wallet);
  return {network,wallet};
}
