import {build} from 'esbuild';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
fs.mkdirSync('dist',{recursive:true});
const names=[];
for(const [key,entry] of Object.entries({nice:'index.js',browser:'browser.js',worker:'../app/worker.js'})){
 const output=await build({absWorkingDir:process.cwd(),entryPoints:[entry],bundle:true,platform:'browser',format:'esm',target:'es2022',legalComments:'eof',write:false,define:{__NICE_LOG__:JSON.stringify('grtpc-iyaaa-aaaaa-qh5aq-cai')},metafile:true});
 const inputs=Object.keys(output.metafile.inputs);
 if(inputs.some(x=>/private|\.pem|settings\.json|\.icp\//.test(x)))throw Error('Unapproved input');
 const name=key+'.mjs';names.push(name);
 fs.writeFileSync('dist/'+name,output.outputFiles[0].contents);
}
for(const name of ['index.html','example.mjs','README.md','SECURITY.md']){
 fs.copyFileSync(name,'dist/'+name);names.push(name);
}
const licenses=['../../LICENSE',...['@dfinity/cbor','@noble/curves','@noble/post-quantum','@noble/hashes','@scure/base'].map(x=>'../node_modules/'+x+'/LICENSE')];
fs.writeFileSync('dist/LICENSE',['@icp-sdk/core 6.1.4 (Apache-2.0, license text included below with @dfinity/cbor)',...licenses.map(x=>x+'\n'+fs.readFileSync(x,'utf8'))].join('\n'));
fs.writeFileSync('dist/package.json',JSON.stringify({name:'nice-commitment-sdk',version:'0.1.0',type:'module',private:true,exports:{'.':'./nice.mjs','./browser':'./browser.mjs'}},null,2));
names.push('LICENSE','package.json');
if(fs.readdirSync('dist').some(x=>!names.includes(x)&&x!=='SHA256SUMS'))throw Error('Unexpected file in dist');
fs.writeFileSync('dist/SHA256SUMS',names.sort().map(x=>createHash('sha256').update(fs.readFileSync('dist/'+x)).digest('hex')+'  '+x).join('\n')+'\n');
console.log('Built portable SDK');
