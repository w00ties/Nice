import {Principal} from '@icp-sdk/core/principal';
import {existsSync} from 'node:fs';
import {build} from 'esbuild';
import {mkdirSync,readFileSync,readdirSync,lstatSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {providers} from '../readers.js';
import {checksum} from './network.js';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const read=p=>readFileSync(p,'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
const hash=s=>createHash('sha256').update(s);
const cfg=JSON.parse(read('public.json'));
assert.deepEqual(Object.keys(cfg).sort(),['contract','endpoints','observer','solFallback']);
assert.deepEqual(Object.keys(cfg.endpoints).sort(),['BTC','ETH','SOL']);
assert(cfg.solFallback==='https://solana.api.onfinality.io/public'||cfg.solFallback==='');
if(cfg.contract)assert.equal(checksum(cfg.contract),cfg.contract);
if(cfg.observer)assert(/^https:\/\/[a-z0-9.-]+\/observe$/.test(cfg.observer));
for(const [asset,urls] of Object.entries(cfg.endpoints)){
 if(urls.length)providers(asset,urls);
 for(const url of urls)assert((asset==='ETH'&&url==='https://ethereum.public.blockpi.network/v1/rpc/public')||/^https:\/\/[a-z0-9.-]+(\/api)?\/?$/.test(url),'Never include private endpoint tokens in public assets');
}
const icMap='../ic-anchor/.icp/data/mappings/ic.ids.json';
if(existsSync(icMap)){
 const id=JSON.parse(read(icMap)).nice_anchor;
 assert(id&&Principal.fromText(id).toText()===id&&id.endsWith('-cai'));
 cfg.anchor=id;console.log('ICP log',id);
}
const mapping='../sol-relay/.icp/data/mappings/ic.ids.json';
if(existsSync(mapping)){
 const id=JSON.parse(read(mapping)).nice_sol_reads;
 assert(Principal.fromText(id).toText()===id&&id.endsWith('-cai')&&id!=='hy6rz-3qaaa-aaaae-qkxeq-cai','Invalid relay ID');
 cfg.relay=id;
 cfg.endpoints.SOL=['https://solana-rpc.publicnode.com','https://api.mainnet.solana.com'];
 cfg.solFallback='';
 console.log('Solana read canister',id);
}
const evmMap='../evm-relay/.icp/data/mappings/ic.ids.json';
if(existsSync(evmMap)){
 const id=JSON.parse(read(evmMap)).nice_eth_reads;
 assert(id&&Principal.fromText(id).toText()===id&&id.endsWith('-cai')&&!['hy6rz-3qaaa-aaaae-qkxeq-cai','7hfb6-caaaa-aaaar-qadga-cai',cfg.anchor,cfg.relay].includes(id),'Invalid Ethereum relay');
 cfg.evmRelay=id;console.log('Ethereum read canister',id);
}
const claimsMap='../claims/.icp/data/mappings/ic.ids.json';
if(existsSync(claimsMap)){
 const id=JSON.parse(read(claimsMap)).nice_claims;
 assert(id&&Principal.fromText(id).toText()===id&&id.endsWith('-cai')&&!['hy6rz-3qaaa-aaaae-qkxeq-cai',cfg.anchor,cfg.relay,cfg.evmRelay].includes(id),'Invalid claims canister ID');
 cfg.claims=id;console.log('Public claim board',id);
}
const sponsorMap='../sponsor/.icp/data/mappings/ic.ids.json';
if(existsSync(sponsorMap)){
 const id=JSON.parse(read(sponsorMap)).nice_sponsor;
 assert(id&&Principal.fromText(id).toText()===id&&id.endsWith('-cai')&&!['hy6rz-3qaaa-aaaae-qkxeq-cai',cfg.anchor,cfg.relay,cfg.evmRelay,cfg.claims].includes(id),'Invalid sponsor ID');
 cfg.sponsor=id;console.log('Nice sponsor',id);
}
if(existsSync('../treasury/public.json')){
 const {id}=JSON.parse(read('../treasury/public.json'));
 assert.equal(id,JSON.parse(read('../treasury/.icp/data/mappings/ic.ids.json')).nice_treasury);
 assert(id&&Principal.fromText(id).toText()===id&&id.endsWith('-cai'));
 cfg.treasury=id;
}
async function bundle(entry){
 const r=await build({absWorkingDir:process.cwd(),define:{__NICE_LOG__:JSON.stringify(cfg.anchor||'')},entryPoints:[entry],bundle:true,write:false,minify:true,format:'iife',platform:'browser',target:'es2022',legalComments:'eof',charset:'utf8'});
 return r.outputFiles[0].text.replaceAll('</script','<\\/script');
}
const licenses=['../../LICENSE',...['@noble/curves','@noble/post-quantum','@noble/hashes','@scure/base'].map(p=>'../node_modules/'+p+'/LICENSE')]
 .map(file=>file+'\n'+read(file)).join('\n\n').replaceAll('--','- -');
const offlineCode=await bundle('../vault/offline.js');
const standalone=read('../vault/offline.html').replace('__HASH__',hash(offlineCode).digest('base64')).replace('__JS__',()=>offlineCode)+'\n<!--\n'+licenses+'\n-->';
writeFileSync('../vault/Nice-Verifier.html',standalone);
writeFileSync('../vault/Nice-Verifier.sha256',hash(standalone).digest('hex')+'  Nice-Verifier.html\n');
const worker=await bundle('worker.js');
const js='(()=>{const OFFLINE_HTML='+JSON.stringify(Buffer.from(standalone).toString('base64'))+',PUBLIC_SETTINGS='+JSON.stringify(cfg)+',WORKER_SOURCE='+JSON.stringify(worker)+';\n'+await bundle('ui.js')+'\n})();';
const css=read('style.css');
const csp="default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; img-src data:; worker-src blob:; script-src 'sha256-"+hash(js).digest('base64')+"'; style-src 'sha256-"+hash(css).digest('base64')+"'; connect-src 'self' https:";
const html=read('index.html').replace('__BURI__','data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E').replace('__STYLE__',()=>css).replace('__CSP__',()=>csp).replace('__SCRIPT__',()=>js)+'\n<!--\n'+licenses+'\n-->\n';
mkdirSync('dist',{recursive:true});
assert(lstatSync('dist').isDirectory());
for(const entry of readdirSync('dist',{withFileTypes:true})){
 assert(entry.isFile()&&['index.html','.ic-assets.json5'].includes(entry.name),'Unexpected content in dist. Review the deployment folder.');
}
writeFileSync('dist/index.html',html);
writeFileSync('Nice.html',html);
writeFileSync('dist/.ic-assets.json5',JSON.stringify([{match:'**/*',headers:{'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Cache-Control':'no-cache','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Content-Security-Policy':csp+"; frame-ancestors 'none'"}}],null,2));
writeFileSync('Nice.sha256',hash(html).digest('hex')+'  Nice.html\n');
console.log('Nice.html SHA-256',hash(html).digest('hex'));
