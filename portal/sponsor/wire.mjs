import {IDL as I} from '@icp-sdk/core/candid';
import {pubArgs,signArgs} from '../deployer/interface.mjs';
import {writeFileSync} from 'node:fs';
import {base58} from '../codec.js';
import {PROGRAM} from '../readers.js';
const blob=I.Vec(I.Nat8),common={key_id:I.Record({name:I.Text,algorithm:I.Variant({ed25519:I.Null})}),derivation_path:I.Vec(blob)};
let code='';
const add=(name,b)=>code+='const '+name+':&[u8]=&['+[...b]+'];\n';
for(const chain of ['ETH','BTC','SOL']){
 const sol=chain==='SOL';
 const params={key_id:{name:'key_1',...sol?{algorithm:{ed25519:null}}:{curve:{secp256k1:null}}},derivation_path:[Buffer.from('Nice/Sponsor/1/'+chain)]};
 add(chain+'_KEY',I.encode([sol?I.Record({...common,canister_id:I.Opt(I.Principal)}):pubArgs],[{...params,canister_id:[]}]));
 const marker=Buffer.alloc(sol?238:32,187);
 const wire=Buffer.from(I.encode([sol?I.Record({...common,message:blob}):signArgs],[{...params,[sol?'message':'message_hash']:marker}]));
 const i=wire.indexOf(marker);if(i<0||i!==wire.lastIndexOf(marker))throw Error();
 add(chain+'_SIGN',wire);code+='const '+chain+'_AT:usize='+i+';\n';
}
add('MEMO',base58.decode(PROGRAM));
writeFileSync(new URL('wire.rs',import.meta.url),code);
