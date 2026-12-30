import {IDL} from '@icp-sdk/core/candid';
const blob=IDL.Vec(IDL.Nat8);
const key=IDL.Record({curve:IDL.Variant({secp256k1:IDL.Null}),name:IDL.Text});
const common={derivation_path:IDL.Vec(blob),key_id:key};
export const pubArgs=IDL.Record({...common,canister_id:IDL.Opt(IDL.Principal)});
export const signArgs=IDL.Record({...common,message_hash:blob});
export const pubResult=IDL.Record({public_key:blob,chain_code:blob});
export const signResult=IDL.Record({signature:blob});
export const params={derivation_path:[new TextEncoder().encode('Nice/EthereumDeploy/1')],key_id:{curve:{secp256k1:null},name:'key_1'}};
