import {requireOk as ok} from '../codec.js';
// Nice creates a PSBT v0 with the unsigned transaction first and a one-byte length.
export function sameTransaction(unsigned,signed){
 ok(typeof signed==='string'&&signed.length<=80000&&signed.length%2===0&&/^[0-9a-f]+$/i.test(signed),'Unexpected signed PSBT');
 ok(unsigned.startsWith('70736274ff0100'));
 const length=parseInt(unsigned.slice(14,16),16);
 ok(length>0&&length<253);
 const end=16+length*2;
 ok(signed.slice(0,end).toLowerCase()===unsigned.slice(0,end)&&signed.slice(end,end+2)==='00','Wallet changed the transaction or returned an unsupported PSBT layout');
 return signed;
}
