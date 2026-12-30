import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {ed25519} from '@noble/curves/ed25519.js';
import {text,hexOf,unhex,base64,base58,bech32,sha256} from '../codec.js';
import {statement,work,publicClaim,net,prove} from '../app/core.js';
import {pack} from '../vault/format.js';
import {psbt} from '../app/bitcoin.js';
import {merkle} from '../native/protocol.mjs';
const dir=fs.mkdtempSync(join(tmpdir(),'nice-test-'));
const cli=fileURLToPath(new URL('nice.cjs',import.meta.url));
const save=(name,obj)=>fs.writeFileSync(join(dir,name),JSON.stringify(obj));
const read=name=>JSON.parse(fs.readFileSync(join(dir,name),'utf8'));
function run(code,...args){
 const r=spawnSync(process.execPath,['--no-addons',cli,...args],{encoding:'utf8',cwd:dir});
 assert.equal(r.status,code,args.join(' ')+' '+r.stderr+' '+r.stdout);
 return r.stdout;
}
try{
 const key=ed25519.keygen(),wallet=base58.encode(key.publicKey),network=net.SOL;
 const [msg]=await work({op:'prepare',wallets:[{network,wallet}]});
 const password='Temporary test password only';
 const file=await work({op:'seal',password,signatures:[base64.encode(ed25519.sign(text(msg),key.secretKey))]});
 const root=file.pin.root;
 const addr=bech32.encode('bc',[0,...bech32.toWords(unhex('ab'.repeat(20)))]);
 function receipt(root){
  const p=psbt(root,addr,'af'.repeat(32),0,10000,500);
  const stripped=p.hex.slice(16,16+2*parseInt(p.hex.slice(14,16),16));
  const d=x=>sha256(sha256(unhex(x)));
  const header='00'.repeat(36)+hexOf(d(stripped))+'00105e5f'+'00'.repeat(8);
  return {root,observation:{asset:'BTC',id:hexOf(d(stripped).reverse()),block:hexOf(d(header).reverse())},bitcoinProof:{stripped,header,branch:[],index:0}};
 }
 const e=receipt(root),canonical=e.observation.block;
 save('direct',pack(file,e));
 const missing=JSON.parse(run(2,'verify','direct','--json'));
 assert.equal(missing.history,'unresolved');
 run(0,'verify','direct','--checkpoint',canonical,'--root',root);
 run(1,'verify','direct','--checkpoint','ff'.repeat(32));
 run(1,'verify','direct','--root','00'.repeat(64));
 run(1,'verify','direct','--checkpoint',canonical,'--before','2020-09-13T12:26:40Z');
 run(1,'verify','direct','--before','2026-01-01T00:00:00Z');
 save('wrong',{...read('direct'),checksum:'bad'});run(1,'verify','wrong');
 save('backup',{box:{}});run(1,'verify','backup');
 const tree=merkle(['aa'.repeat(64),root,'bb'.repeat(64)]);
 const record={root:tree.root,path:tree.paths[1]},evidence=receipt(tree.root);
 save('path',record);run(0,'path',root,'path',tree.root);
 save('tamper',{...record,path:{...record.path,index:0}});run(1,'path',root,'tamper',tree.root);
 const data={record,evidence};
 save('batch',pack(file,data));
 const args=['verify','batch','--checkpoint',evidence.observation.block];
 run(0,...args);
 console.log('Direct and batch archives, missing history, altered inputs, exclusive cutoff and path passed.');
 run(0,'challenge','batch','SOL',wallet,'q');
 run(1,'challenge','batch','SOL',wallet,'q');
 const q=read('q');
 save('r',await prove(file,q,password));
 run(0,...args,'--challenge','q','--response','r');
 save('another',{...q,nonce:'ab'.repeat(32)});
 run(1,...args,'--challenge','another','--response','r');
 const s=statement(network,wallet,'',1650000000);
 save('claim',await publicClaim(file,password,s,data));
 run(0,...args,'--claim','claim','--before','2022-04-15T05:20:00Z');
 run(1,'verify','direct','--claim','claim');
 console.log('Original challenge, wrong nonce, public claim and substituted evidence passed.');
}finally{fs.rmSync(dir,{recursive:true,force:true})}
