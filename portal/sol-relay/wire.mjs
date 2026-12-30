import {IDL} from '@icp-sdk/core/candid';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
export const hosts=['https://solana-rpc.publicnode.com','https://api.mainnet.solana.com'];
const header=IDL.Record({name:IDL.Text,value:IDL.Text});
export const request=IDL.Record({url:IDL.Text,method:IDL.Variant({post:IDL.Null}),headers:IDL.Vec(header),body:IDL.Opt(IDL.Vec(IDL.Nat8)),max_response_bytes:IDL.Opt(IDL.Nat64),is_replicated:IDL.Opt(IDL.Bool),pricing_version:IDL.Opt(IDL.Nat32)});
export const sizes=[8192,65536,786432];
export function generate(){
 let rs='';
 const marker=Buffer.alloc(87,170);
 for(const [i,url] of hosts.entries())for(const [j,size] of sizes.entries()){
 const raw=Buffer.from(IDL.encode([request],[{url,method:{post:null},headers:[{name:'content-type',value:'application/json'},{name:'accept',value:'application/json'}],body:[marker],max_response_bytes:[BigInt(size)],is_replicated:[false],pricing_version:[2]}]));
 const k=raw.indexOf(marker);
 assert(k>0&&raw[k-1]===marker.length);
 rs+='('+i+','+j+')=>(&['+[...raw.subarray(0,k-1)]+'],&['+[...raw.subarray(k+marker.length)]+']),\n';
 }
 writeFileSync('wire.rs','fn parts(i:u8,j:u8)->(&\'static [u8],&\'static [u8]){match (i,j){\n'+rs+'_=>unreachable!()}}\n');
}
