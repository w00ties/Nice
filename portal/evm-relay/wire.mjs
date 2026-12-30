import {IDL as I} from '@icp-sdk/core/candid';
import {Principal} from '@icp-sdk/core/principal';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const rpc=Principal.fromText('7hfb6-caaaa-aaaar-qadga-cai');
export const providers=['Alchemy','Ankr'];
export const types=[I.Variant({EthMainnet:I.Variant({Alchemy:I.Null,Ankr:I.Null})}),I.Text,I.Nat64];
// Pre-encode the fixed Candid type table and service. Rust adds the text and nat64.
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const prefixes=providers.map(key=>'&['+I.encode(types,[{EthMainnet:{[key]:null}},'',0n]).slice(0,-9)+']');
 writeFileSync(new URL('wire.rs',import.meta.url),'const RPC:&[u8]=&['+rpc.toUint8Array()+'];\nconst PREFIX:[&[u8];2]=['+prefixes+'];\n');
}
