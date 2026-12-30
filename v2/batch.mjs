import { createHash } from 'node:crypto';

export function check(ok, why='Malformed input') { if (!ok) throw new Error(why); }
export function bytes(x, n) {
  check(typeof x==='string' && x.length===2*n && /^[0-9a-f]+$/.test(x),'Invalid hex');
  return Buffer.from(x,'hex');
}
export function u32(n) {
  check(Number.isInteger(n) && n>=0 && n<=0xffffffff,'Bad integer');
  const b=Buffer.alloc(4); b.writeUInt32BE(n); return b;
}
export function H(tag,...parts) {
  return createHash('sha3-512').update('QR2').update(Buffer.of(tag)).update(Buffer.concat(parts)).digest();
}
function finish(id,count,top) {return H(2,u32(id),u32(count),top).toString('hex');}

export function pathFor(id,items,index) {
  check(Array.isArray(items) && items.length>=1 && items.length<=128);
  check(Number.isInteger(index) && index>=0 && index<items.length);
  let row=items.map(x=>H(0,bytes(x,64))), pos=index;
  const siblings=[];
  while (row.length>1) {
    siblings.push((row[pos^1]??row[pos]).toString('hex'));
    const next=[];
    for(let i=0;i<row.length;i+=2) next.push(H(1,row[i],row[i+1]??row[i]));
    row=next; pos>>=1;
  }
  return {id,index,count:items.length,siblings,root:finish(id,items.length,row[0])};
}
export function verifyPath(leaf,p) {
  let {id,index,count,siblings,root}=p;
  check(Number.isInteger(count) && count>0 && count<=128 && Number.isInteger(index) && index>=0 && index<count);
  check(Array.isArray(siblings) && siblings.length===Math.ceil(Math.log2(count)),'Bad path length');
  let node=H(0,bytes(leaf,64)), width=count;
  for(const s of siblings){
    const other=bytes(s,64);
    if ((index^1)>=width) check(node.equals(other),'Bad odd node');
    node=index%2 ? H(1,other,node) : H(1,node,other);
    index>>=1; width=Math.ceil(width/2);
  }
  check(finish(id,count,node)===root,'Merkle proof mismatch');
  return root;
}
export function payload(root) {
  return Buffer.concat([Buffer.from('QR02'),bytes(root,64)]);
}
export function targets(root) {
  const data=payload(root).toString('hex');
  return {bitcoinScript:'6a44'+data,evmCalldata:'0x'+data,solanaMemo:'QR02:'+root};
}
