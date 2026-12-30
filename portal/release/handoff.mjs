import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {base58} from '../codec.js';
import {solWire} from './transactions.mjs';
const main='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';

async function recent(){
 async function call(method,params){
  const res=await fetch('https://api.mainnet-beta.solana.com',{method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),
   headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  assert(res.ok);const x=await res.json();assert(!x.error&&x.id===1);return x.result;
 }
 assert.equal(await call('getGenesisHash',[]),main);
 return (await call('getLatestBlockhash',[{commitment:'finalized'}])).value.blockhash;
}
export function handoff(job){
 assert(['ETH','SOL'].includes(job.asset));
 const path='/'+randomBytes(24).toString('hex')+'/';
 const page=readFileSync(new URL('review.html',import.meta.url));
 const script=readFileSync(new URL('review.js',import.meta.url));
 let origin;
 const server=createServer(async(req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  const send=(type,body)=>{res.setHeader('Content-Type',type);res.end(body)};
  try{
   assert('http://'+req.headers.host===origin&&req.url.startsWith(path));
   assert(!job.expires||Date.now()<job.expires*1000);
   const item=req.url.slice(path.length);
   if(req.method==='GET'&&item==='')return send('text/html; charset=utf-8',page);
   if(req.method==='GET'&&item==='review.js')return send('text/javascript',script);
   assert(req.method==='POST'&&req.headers.origin===origin&&req.headers['x-qr']==='1');
   if(item==='job')return send('application/json',JSON.stringify(job));
   if(item.startsWith('wire/')&&job.asset==='SOL'){
    const payer=item.slice(5);assert(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(payer));
    return send('application/json',JSON.stringify(solWire(job.spec,payer,await recent())));
   }
   if(item.startsWith('done/')){
    const id=item.slice(5);
    assert(job.asset==='ETH'?/^0x[0-9a-f]{64}$/.test(id):id.length<=90&&base58.decode(id).length===64);
    console.log('Wallet reported submission. Pending chain verification.',id);
    send('application/json','true');server.close();return;
   }
   throw Error();
  }catch{res.writeHead(400);res.end('Request rejected');}
 });
 server.listen(0,'127.0.0.1',()=>{
  origin='http://127.0.0.1:'+server.address().port;
  console.log('Open this private local link in your wallet browser. It closes after 10 minutes.');
  console.log(origin+path);
 });
 setTimeout(()=>server.close(),600000).unref();
 return server;
}
