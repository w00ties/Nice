import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

export function preview(relay){
 const read=name=>readFileSync(new URL(name,import.meta.url));
 const html=read('Nice.html');
 const hash=createHash('sha256').update(html).digest('hex');
 assert.equal(read('Nice.sha256').toString().trim(),hash+'  Nice.html','Build checksum mismatch');
 const headers=JSON.parse(read('dist/.ic-assets.json5'))[0].headers;
 const server=createServer((req,res)=>{
  const host='127.0.0.1:'+server.address().port;
  if(relay&&req.url.startsWith('/sol-read/'))return relay(req,res,host);
  if(req.headers.host!==host||req.method!=='GET'||req.url!=='/'){
   res.writeHead(404);res.end();return;
  }
  res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  res.end(html);
 });
 return server;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const server=preview();
 server.on('error',e=>{console.error('Cannot open local preview.',e.code);process.exitCode=1});
 server.listen(8754,'127.0.0.1',()=>console.log('Nice pilot opens at http://127.0.0.1:8754/\nOpen that address in your browser. Press Ctrl+C here to stop.\nWallet approvals can spend real network fees. No approval is needed to explore.'));
}
