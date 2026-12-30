import {existsSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
export function encode(name){
 if(!existsSync(name))return 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
 const b=readFileSync(name),parts=[];
 if(name.endsWith('.png')){
  parts.push(b.subarray(0,8));
  for(let i=8;i<b.length;){
   const end=i+12+b.readUInt32BE(i),type=b.toString('ascii',i+4,i+8);
   assert(end<=b.length);
   if(!['iTXt','tEXt','zTXt','eXIf','tIME'].includes(type))parts.push(b.subarray(i,end));
   i=end;
  }
 }else{
  assert.equal(b.toString('ascii',0,3),'GIF');
  const palette=n=>n&128?3*(2<<(n&7)):0;
  let i=13+palette(b[10]);
  parts.push(b.subarray(0,i));
  while(i<b.length){
   const start=i,type=b[i++];let keep=true;
   if(type===59){parts.push(b.subarray(start,i));break}
   if(type===33){
    const label=b[i++];
    keep=label===249||(label===255&&['NETSCAPE2.0','ANIMEXTS1.0'].includes(b.toString('ascii',i+1,i+12)));
   }else{
    assert.equal(type,44);i+=10+palette(b[i+8]);
   }
   while(b[i])i+=1+b[i];
   assert(i<b.length);i++;
   if(keep)parts.push(b.subarray(start,i));
  }
 }
 return Buffer.concat(parts).toString('base64');
}
