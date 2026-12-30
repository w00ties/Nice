import { readFileSync } from 'node:fs';
import { bytes,check } from './batch.mjs';

// EIP-191 personal_sign. The standalone Wasm has no file access or network imports.
export function checkEthereum(message,wallet,signature){
  check(/^0x[0-9a-f]{130}$/.test(signature) && /^0x[0-9a-f]{40}$/.test(wallet),'Expected EVM signature and address');
  const mod=new WebAssembly.Module(readFileSync(new URL('../evm/verify.wasm',import.meta.url)));
  const wasm=new WebAssembly.Instance(mod,{}).exports;
  const data=Buffer.from('\x19Ethereum Signed Message:\n'+Buffer.byteLength(message)+message);
  check(data.length<=1963);
  const view=new Uint8Array(wasm.memory.buffer,wasm.buffer(),2048);
  view.set(bytes(signature.slice(2),65));
  view.set(bytes(wallet.slice(2),20),65);
  view.set(data,85);
  check(wasm.check(data.length)===1,'Invalid EVM signature');
}
