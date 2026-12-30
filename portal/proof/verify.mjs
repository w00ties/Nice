// Independent read-only check. Supply the expected root from outside the site.
import fs from 'node:fs';
import {inspect,digest} from './check.mjs';
const [, ,file,pin]=process.argv;
if(!file||!pin)throw Error('Usage: node verify.mjs nice-release-1.json EXPECTED_ROOT');
const record=JSON.parse(fs.readFileSync(file,'utf8'));
await inspect(record,pin,console.log);
if(process.argv[4]){
 const {createHash}=await import('node:crypto');
 for(const [name,k] of [['index.html','html'],['.ic-assets.json5','headers']]){
  if(createHash('sha256').update(fs.readFileSync(process.argv[4]+'/'+name)).digest('hex')!==digest(record.manifest[k]))throw Error(name+' differs');
 }
}
console.log('Current ICP state matches the pinned release.');
