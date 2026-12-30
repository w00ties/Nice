import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {site,verifierId} from './check.mjs';
export const read=p=>fs.readFileSync(p,'utf8');
export const hash=s=>createHash('sha256').update(s).digest('hex');
export const baseline='23b7f93f4e75995319f36b9eaf3a110e31be65500e6f08a5c9bc25428dde9fc1';
export const write=(p,v)=>fs.writeFileSync(p,v);
export function page(checker){
 const dir='../app/design/',base=read(dir+'dist/index.html'),headers=read(dir+'dist/.ic-assets.json5');
 assert.equal(hash(base),baseline);
 assert.equal(hash(headers),'c81c49860605fe942e4345bcad3902768e73b5bcb0c25bd646638836ce4ad97b');
 const link='<span><a href="https://'+verifierId(checker)+'.icp.net/" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Check release 01 on ICP ↗</a></span>';
 const html=base.replace('<footer>','<footer>'+link);
 assert(html.includes(link)&&html.replace(link,'')===base&&html.split('<script>')[1]===base.split('<script>')[1]);
 return {html,headers};
}
export function prepare(checker){
 const {html,headers}=page(checker);
 const map='.icp/data/mappings/ic.ids.json',config=read('../app/design/icp.yaml');
 assert.equal(hash(config),'76f1e390a69567b7ad874c313c9bcf17691916e2d6c41905018da1c6317cf87b');
 fs.mkdirSync('website/dist',{recursive:true});fs.mkdirSync('website/.icp/data/mappings',{recursive:true});
 write('website/icp.yaml',config);
 write('website/'+map,JSON.stringify({nice_app:site})+'\n');
 write('website/dist/index.html',html);write('website/dist/.ic-assets.json5',headers);
 assert.deepEqual(fs.readdirSync('website/dist').sort(),['.ic-assets.json5','index.html']);
 return {html:hash(html),headers:hash(headers)};
}
export async function bundle(){
 const result=await build({absWorkingDir:import.meta.dirname,entryPoints:['browser.mjs'],platform:'browser',format:'iife',target:'es2022',bundle:true,write:false,minify:true,legalComments:'eof'});
 const js=result.outputFiles[0].text;
 assert(!/sourceMappingURL|[a-z]:[\\/]+users|\/home\/|\/mnt\/|file:\/\/|appdata|documents[\\/]/i.test(js));
 return js;
}
export async function render(record){
 const js=await bundle();
 const html=read('index.template').replace('RECORD_JSON',()=>JSON.stringify(record).replaceAll('<','\\u003c'));
 const style=html.split('<style>')[1].split('</style>')[0];
 const sha=createHash('sha256').update(style).digest('base64');
 const headers={'Content-Security-Policy':"default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; script-src 'self'; style-src 'sha256-"+sha+"'; connect-src https://icp-api.io",'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
 return {'index.html':html,'check.js':js,'.ic-assets.json5':JSON.stringify([{match:'**/*',headers}],null,2)};
}
