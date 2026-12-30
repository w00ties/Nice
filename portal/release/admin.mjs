import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {inventory,change,remote} from './operations.mjs';
export function panel(handlers={inventory,change,remote}){
 const token=randomBytes(32).toString('hex');
 const assets=new Map([['/', ['admin.html','text/html']],['/admin.js',['admin.js','text/javascript']],['/admin.css',['admin.css','text/css']]]);
 let origin,checking=false;
 const server=createServer(async(req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  const fail=n=>{res.writeHead(n);res.end('Request rejected')};
  if('http://'+req.headers.host!==origin)return fail(403);
  if(req.method==='GET'&&assets.has(req.url)){
   const [file,type]=assets.get(req.url);
   res.setHeader('Content-Type',type+'; charset=utf-8');
   return res.end(readFileSync(new URL(file,import.meta.url)));
  }
  if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-qr-session']!==token||req.headers['content-type']!=='application/json')return fail(403);
  try{
   let body='';req.setEncoding('utf8');
   for await(const part of req){body+=part;if(body.length>16384)return fail(413)}
   const input=JSON.parse(body);
   let result;
   if(req.url==='/summary')result=handlers.inventory();
   else if(req.url==='/save')result=handlers.change(input);
   else if(req.url==='/sync'){
    if(checking)return fail(409);
    checking=true;try{result=await handlers.remote()}finally{checking=false}
   }else return fail(404);
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
  }catch{fail(400)}
 });
 return new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(0,'127.0.0.1',()=>{
   origin='http://127.0.0.1:'+server.address().port;
   resolve({server,origin,token});
  });
 });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 inventory();
 const {origin,token,server}=await panel();
 const link=origin+'/#'+token;
 console.log('Private local console. Do not share this link. Press Ctrl+C to stop.\n'+link);
 if(process.argv.includes('--open')&&process.platform==='win32'){
  const {spawn}=await import('node:child_process');
  spawn('rundll32.exe',['url.dll,FileProtocolHandler',link],{windowsHide:true,stdio:'ignore'}).on('error',()=>console.log('Open the link above.'));
 }
 setTimeout(()=>server.close(),3600000).unref();
}
