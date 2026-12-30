// Canonicalize only absolute Cargo source prefixes in active Wasm data.
// Keep all string lengths, data offsets, imports, code and stable layouts identical.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
function clean(bytes){
 const out=Buffer.from(bytes),ranges=[];
 assert(WebAssembly.validate(bytes));
 let i=8;
 const byte=()=>{assert(i<bytes.length);return bytes[i++]};
 const leb=()=>{let n=0;for(let j=0;j<5;j++){const b=byte();n+=(b&127)*2**(j*7);if(b<128)return n}throw Error('Invalid LEB')};
 while(i<bytes.length){
  const type=byte(),len=leb(),end=i+len;assert(end<=bytes.length);
  if(type!==11){i=end;continue}
  const n=leb();
  for(let j=0;j<n;j++){
   const flag=leb();assert(flag<=2);
   if(flag===2)leb();
   if(flag!==1){assert.equal(byte(),65);leb();assert.equal(byte(),11)}
   const size=leb(),start=i;i+=size;assert(i<=end);
   const text=bytes.subarray(start,i).toString('latin1');
   for(const hit of text.matchAll(/(?:[A-Za-z]:[\\/]Users[\\/]|\/(?:home|Users)\/)[\x20-\x7e]{1,450}?(?=[\\/]registry[\\/]src[\\/]index\.crates\.io-)/g)){
    const a=start+hit.index,b=a+hit[0].length;
    assert(b-a>=12);
    out.write('/nice/'.padEnd(b-a-5,'_')+'cargo',a,b-a,'ascii');
    ranges.push([a,b]);
   }
  }
  assert.equal(i,end);
 }
 assert(WebAssembly.validate(out));
 for(let j=0;j<bytes.length;j++)if(out[j]!==bytes[j])assert(ranges.some(([a,b])=>a<=j&&j<b));
 assert(!/(?:[a-z]:[\\/]Users[\\/]|\/home\/|\/Users\/|[\\/]Documents[\\/]Codex[\\/])/i.test(out.toString('latin1')),'Unrecognized personal path, refusing to release');
 return {out,count:ranges.length};
}
export {clean};
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2),apply=args[0]==='--clean';
 if(apply)args.shift();
 assert(args.length);
 for(const p of args){
  assert(p.endsWith('.wasm'));
  const {out,count}=clean(fs.readFileSync(p));
  if(count){assert(apply,'Unclean build path detected');fs.writeFileSync(p,out)}
  console.log(p,count,'path prefixes changed');
 }
}
