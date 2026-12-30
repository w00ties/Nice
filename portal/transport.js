// Local replicas only. No production key selection or arbitrary RPC URLs.
import {hexOf,text,requireOk} from './codec.js';
export function transport(I,call,self){
 const vec=I.Vec(I.Nat8),o=I.Opt,r=I.Record,v=I.Variant;
 const path=I.Vec(vec),nil=I.Null;
 const schnorr=r({algorithm:v({bip340secp256k1:nil,ed25519:nil}),name:I.Text});
 const ecdsa=r({curve:v({secp256k1:nil}),name:I.Text});
 const key=(family)=>family==='eth'?{name:'dfx_test_key',curve:{secp256k1:null}}:
  {name:'dfx_test_key',algorithm:{[family==='sol'?'ed25519':'bip340secp256k1']:null}};
 const target='aaaaa-aa';
 const invoke=(name,type,ret,arg,cycles=0n)=>call(target,name,{paramIdlTypes:[type],...(ret?{returnIdlType:ret}:{}),args:[arg],cycles});
 const network=v({regtest:nil,testnet:nil,mainnet:nil});
 const btc={regtest:null};
 const headers=I.Vec(r({name:I.Text,value:I.Text}));
 const response=r({status:I.Nat,headers,body:vec}),transformArg=r({response,context:vec});
 return {
  response,transformArg,
  async publicKey(family,derivation_path){
   const eth=family==='eth';
   const a=r({key_id:eth?ecdsa:schnorr,derivation_path:path});
   const ret=r({public_key:vec,chain_code:vec});
   const res=await invoke(eth?'ecdsa_public_key':'schnorr_public_key',a,ret,{key_id:key(family),derivation_path});
   return Uint8Array.from(res.public_key);
  },
  async sign(family,derivation_path,message){
   const eth=family==='eth';
   const a=eth?r({key_id:ecdsa,derivation_path:path,message_hash:vec}):
    r({key_id:schnorr,derivation_path:path,message:vec});
   const arg={key_id:key(family),derivation_path,...(eth?{message_hash:message}:{message})};
   const res=await invoke(eth?'sign_with_ecdsa':'sign_with_schnorr',a,r({signature:vec}),arg,30000000000n);
   return Uint8Array.from(res.signature);
  },
  async coins(address){
   const a=r({address:I.Text,network,filter:v({min_confirmations:I.Nat32,page:vec})});
   const ret=r({utxos:I.Vec(r({outpoint:r({txid:vec,vout:I.Nat32}),value:I.Nat64,height:I.Nat32})),tip_block_hash:vec,tip_height:I.Nat32,next_page:o(vec)});
   const res=await invoke('bitcoin_get_utxos',a,ret,{address,network:btc,filter:{min_confirmations:2}},15000000000n);
   requireOk(!res.next_page?.length,'Too many outputs on this invoice');
   return res.utxos.map(u=>({value:Number(u.value),txid:hexOf(Uint8Array.from(u.outpoint.txid)),vout:u.outpoint.vout}));
  },
  async send(transaction){
   await invoke('bitcoin_send_transaction',r({transaction:vec,network}),null,{transaction,network:btc},30000000000n);
  },
  async rpc(chain,method,params){
   const url=chain==='eth'?'https://ethereum-sepolia-rpc.publicnode.com':'https://api.devnet.solana.com';
   const a=r({url:I.Text,max_response_bytes:I.Nat64,headers,body:vec,method:v({get:nil,post:nil,head:nil}),
    transform:r({function:I.Func([transformArg],[response],['query']),context:vec})});
   const res=await invoke('http_request',a,response,{url,max_response_bytes:8192n,headers:[{name:'Content-Type',value:'application/json'}],
    body:text(JSON.stringify({jsonrpc:'2.0',id:1,method,params})),method:{post:null},
    transform:{function:[self(),'clean'],context:new Uint8Array()}},40000000000n);
   const obj=JSON.parse(new TextDecoder().decode(Uint8Array.from(res.body)));
   requireOk(res.status===200n&&!obj.error&&obj.result!==undefined,'Test RPC rejected request');return obj.result;
  }
 };
}
