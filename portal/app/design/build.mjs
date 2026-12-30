import {encode} from './art.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const read=name=>readFileSync(name,'utf8');
const source=read('../Nice.html');
const picture=encode('mascot.png');
const peek=name=>`<span class="peek ${name}" aria-hidden="true"><img alt="" src="data:image/png;base64,${encode(name+'.png')}"></span>`;
const motion=(name,still)=>`<picture><source media="(prefers-reduced-motion: reduce)" srcset="data:image/png;base64,${encode(still+'.png')}"><img alt="" src="data:image/gif;base64,${encode(name+'.gif')}"></picture>`;
const art=`<div class="scene" aria-hidden="true"><div class="rays"></div>
<div class="sticker"><img alt="" src="data:image/png;base64,${picture}"></div>
<div class="shout">Very<br>Nice!</div><i></i><i></i><i></i></div>`;
const cameo=(name,line)=>`<div class="cameo ${name}"><b>${line}</b><img alt="" src="data:image/png;base64,${encode((name==='second'?'rival':name)+'.png')}"></div>`;
const comic=`<div class="comic" aria-hidden="true">
${cameo('boss','Get that<br>private key!')}
${cameo('rival',"I'll crack it<br>myself!")}
${cameo('second','I HATE<br>NICE!!')}
${cameo('retort','skill issue.')}
${cameo('pair','we brought<br>backup.')}
</div>`;
const cssArt=read('theme.css').replace(/asset\(([a-z]+\.(gif|png))\)/g,(_,file,ext)=>'url("data:image/'+ext+';base64,'+encode(file)+'")');
const page=source.replace(/<div class="meme">[\s\S]*?<\/div>/,()=>art)
 .replace('<article class="panel">',()=>'<article class="panel" id="guide" tabindex="-1">'+peek('spy'))
 .replace('<div class="help">',tag=>tag+peek('muscle'))
 .replace('aria-label="Nice home">',tag=>tag+'<span class="drum" aria-hidden="true">'+motion('drum','drum')+'</span>')
 .replace(/<a href="#guide">[^<]*/,tag=>tag+'<span class="bulb" aria-hidden="true">'+motion('idea','idea')+'</span>')
 .replace('<footer>',()=>comic+'<footer>')
 .replace('</style>',()=>cssArt+'</style>');
if(!page.includes('class="bulb"')||!page.includes(art)||page.split('<script>')[1]!==source.split('<script>')[1])throw Error('Unexpected page layout');
const css=page.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/\r\n?/g,'\n');
const hash=createHash('sha256').update(css).digest('base64');
const preview=page.replace(/style-src 'sha256-[^']+'/, "style-src 'sha256-"+hash+"'");
if(!preview.includes("style-src 'sha256-"+hash+"'"))throw Error('Style policy missing');
writeFileSync('Nice.html',preview);
