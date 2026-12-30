import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {Ed25519KeyIdentity} from '@icp-sdk/core/identity';
import {connect,relay,pathFor} from './bridge.mjs';

export function listener(processReport,readPath){
 let busy=false,start=Date.now(),attempts=0;
 return createServer({requestTimeout:12000,headersTimeout:10000,maxHeaderSize:4096},async(req,res)=>{
  const stop=n=>{res.writeHead(n);res.end()};
  res.setHeader('Access-Control-Allow-Origin','*');
  if(req.method==='OPTIONS'&&req.url==='/observe'){
   res.setHeader('Access-Control-Allow-Methods','POST');
   res.setHeader('Access-Control-Allow-Headers','Content-Type');return stop(204);
  }
  const lookup=readPath&&req.method==='GET'&&/^\/path\/[a-f0-9]{128}$/.test(req.url);
  if(!lookup&&(req.method!=='POST'||req.url!=='/observe'||req.headers['content-type']!=='application/json'))return stop(404);
  if(Date.now()-start>=60000){attempts=0;start=Date.now()}
  if(busy||++attempts>12)return stop(429);
  if(!lookup&&!(Number(req.headers['content-length'])>0&&Number(req.headers['content-length'])<=768))return stop(413);
  busy=true;
  try{
   let body='';req.setEncoding('utf8');
   for await(const chunk of req){body+=chunk;if(body.length>768)return stop(413)}
   const result=lookup?await readPath(req.url.slice(6)):await processReport(JSON.parse(body));
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
   res.end(JSON.stringify(result));
  }catch{stop(422)}finally{busy=false}
 });
}
async function main(){
 const dir=fileURLToPath(new URL('private/',import.meta.url));
 const key=join(dir,'observer.seed');
 const command=process.argv[2];
 assert(['new','show','serve'].includes(command));
 if(command==='new'){
  mkdirSync(dir,{recursive:true,mode:0o700});
  writeFileSync(key,randomBytes(32),{flag:'wx',mode:0o600,flush:true});
 }
 const identity=Ed25519KeyIdentity.generate(new Uint8Array(readFileSync(key)));
 const principal=identity.getPrincipal();
 if(command!=='serve'){
  console.log('Observer principal',principal.toText());
  console.log('Controller command for this observer only (never grant it controller rights)');
  console.log("icp canister call nice_coordinator set_observer '(\""+Buffer.from(principal.toUint8Array()).toString('hex')+"\")' -e ic");return;
 }
 const cfg=JSON.parse(readFileSync(join(dir,'network.json'),'utf8').replace(/^\uFEFF/,''));
 const ic=await connect(cfg,identity);
 const server=listener(job=>relay(ic,cfg,job),root=>pathFor(ic,root));
 server.listen(9187,'127.0.0.1',()=>console.log('Nice observer listening on loopback port 9187. Keep this process running.'));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(()=>{console.error('Check command, observer seed, settings and deployed module.');process.exitCode=1});
