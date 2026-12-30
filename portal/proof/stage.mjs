import fs from 'node:fs';
import assert from 'node:assert/strict';
import {site,owner,log,verifierId,agent,identity,state,root,compare,digest,inspect} from './check.mjs';
import {anchorICP,receiptICP,verifyICP} from '../app/ic.js';
import {prepare,read,write,render,hash} from './prepare.mjs';
const cmd=process.argv[2],map='.icp/data/mappings/ic.ids.json';
const json=p=>JSON.parse(read(p));
const save=(p,o)=>fs.writeFileSync(p,JSON.stringify(o,null,2)+'\n',{flag:'wx'});
const file='nice-release-1.json';
if(cmd==='bootstrap'){
 assert(!fs.existsSync(map)&&!fs.existsSync(file));
 fs.mkdirSync('dist',{recursive:true});
 assert(fs.readdirSync('dist').every(f=>f==='index.html'));
 write('dist/index.html','<!doctype html><title>Nice</title>Release proof pending. No release verified.');
 process.exit(0);
}
const checker=verifierId(json(map).nice_proof);
assert.deepEqual(json(map),{nice_proof:checker});
if(cmd==='id'){console.log(checker);process.exit(0)}
const local=prepare(checker);
if(cmd==='prepare'){console.log(local);process.exit(0)}
const a=await agent();
const info=await identity(a,site);
const manifest={format:'Nice.Web.1',release:1,previous:null,site,log,owner,checker,module:info.module,state:digest(process.argv[3]),...local};
compare(manifest,info);
const h=root(manifest);
console.log('First release',manifest,'\nFingerprint',h);
const current=await state(a,site);
const checkId=await identity(a,checker);
assert.deepEqual(checkId.controllers,[owner]);
const plan={manifest,root:h,checkerModule:checkId.module};
if(!fs.existsSync('plan.json')){
 assert.equal(cmd,'plan');
 save('plan.json',{...plan,prior:current});
}
const {prior,...saved}=json('plan.json');
assert.deepEqual(saved,plan,'Release inputs changed. Stop and review.');
assert(current===prior||current===manifest.state,'Unexpected existing site. Stop and review.');
if(cmd==='plan')process.exit(0);
if(!fs.existsSync(file)){
 if(!fs.existsSync('receipt-id.json')){
  assert.equal(cmd,'anchor');
  save('submission.started',{root:h});
  const id=await anchorICP(log,h);
  console.log('Receipt ID',id);
  save('receipt-id.json',{id});
 }
 const receipt=await receiptICP(log,h,json('receipt-id.json').id);
 await verifyICP(log,h,receipt,true);
 save(file,{manifest,root:h,receipt});
}
const record=json(file);
assert.deepEqual(record.manifest,manifest);assert.equal(record.root,h);
await verifyICP(log,h,record.receipt,false);
const files=await render(record);
if(cmd==='anchor'){
 for(const [key,value] of Object.entries(files))write('dist/'+key,value);
}
assert.deepEqual(fs.readdirSync('dist').sort(),Object.keys(files).sort());
for(const [name,value] of Object.entries(files))assert.equal(hash(read('dist/'+name)),hash(value));
if(cmd==='anchor')process.exit(0);
assert.equal(await state(a,checker),digest(process.argv[4]),'Checker deployment differs');
if(cmd==='finish'){
 await inspect(record,h,console.log);
 console.log('Release verified. Archive the JSON and publish this pin independently:',h);
}else assert.equal(cmd,'ready');
