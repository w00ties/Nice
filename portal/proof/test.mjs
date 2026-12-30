import assert from 'node:assert/strict';
import {site,log,owner,root,inspect,verifierId,digest} from './check.mjs';
import {render,page,read} from './prepare.mjs';
import fs from 'node:fs';
import vm from 'node:vm';
process.chdir(import.meta.dirname);
const checker='54awi-mqaaa-aaaab-ahita-cai'; // synthetic fixture only, never sent
const m={format:'Nice.Web.1',release:1,previous:null,site,log,owner,checker,module:'1'.repeat(64),state:'2'.repeat(64),html:'3'.repeat(64),headers:'4'.repeat(64)};
const r={manifest:m,root:root(m),receipt:{id:'0'.repeat(24)}};
const io={agent:async()=>({}),identity:async()=>({module:m.module,controllers:[owner]}),state:async()=>m.state,
 verifyICP:async(_log,_root,x,fresh)=>{assert.equal(!!x.fresh,fresh);return 'ok'},receiptICP:async()=>({fresh:true})};
assert.equal(await inspect(r,r.root,()=>{},io),'ok');
for(const k of ['html','headers','module','state'])await assert.rejects(inspect({...r,manifest:{...m,[k]:'5'.repeat(64)}},r.root,()=>{},io));
await assert.rejects(inspect(r,'0'.repeat(128),()=>{},io));
for(const replace of [
 {state:async()=>'6'.repeat(64)},
 {identity:async()=>({module:m.module,controllers:[]})},
 {identity:async()=>({module:m.html,controllers:[owner]})},
 {receiptICP:async()=>{throw Error('offline')}},
 {verifyICP:async()=>{throw Error('bad certificate')}},
 {identity:async()=>({module:m.module,controllers:[owner,owner]})}
])await assert.rejects(inspect(r,r.root,()=>{},{...io,...replace}));
let count=0;
await assert.rejects(inspect(r,r.root,()=>{},{...io,identity:async()=>({module:++count===1?m.module:m.html,controllers:[owner]})}));
assert.throws(()=>digest('0'.repeat(64)));
assert.throws(()=>verifierId(site));
const files=await render(r);
if(fs.existsSync('../app/design/publish.sh')){
 const {html}=page(checker);
 assert.equal(html.match(/Check release 01 on ICP/g)?.length,1);
 assert(html.includes('href="https://'+checker+'.icp.net/"'));
 assert(html.includes('Why Nice?')&&html.includes('href="#support"')&&html.includes('--paw:url('));
 assert(html.includes('id="guide"')&&html.includes('#readTreasury'));
 assert.equal(html.split('<script>')[1],read('../app/design/dist/index.html').split('<script>')[1]);
}
assert(files['check.js'].length>10000);
assert(files['index.html'].includes(r.root));
assert(!files['index.html'].includes('RECORD_JSON'));
// Exercise the actual browser bundle with a forged record, without network access.
const nodes={};
const element=()=>({append(){},replaceChildren(){}});
const document={createElement:element,getElementById:id=>nodes[id]??=element()};
document.getElementById('record').textContent=JSON.stringify({...r,root:'0'.repeat(128)});
vm.runInNewContext(files['check.js'],{document,location:{protocol:'file:'},addEventListener(){},
 TextEncoder,TextDecoder,URL,crypto,Uint8Array,ArrayBuffer,DataView,console,setTimeout(){},clearTimeout(){}});
await new Promise(resolve=>setImmediate(resolve));
assert.equal(nodes.status.className,'warn');
assert.match(nodes.status.textContent,/fingerprint differs/);
console.log('Offline release checks passed. No ICP calls.');
