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
const why=`<details class="why"><summary>Why Nice?</summary>
<div><span aria-hidden="true">${motion('brain','brain')}</span>
<p>If a future quantum computer could forge wallet signatures, how would you show you controlled an address before then?</p>
<p>Nice lets you sign today and put a timestamped fingerprint on-chain. Keep your encrypted backup and receipt. If your network asks for evidence during a post-quantum migration, you can show what you signed and when it was recorded.</p>
<p>Each network decides what it accepts. Nice can’t move or recover funds.</p></div></details>`;
const github='https://github.com/w00ties/Nice';
if(github&&!/^https:\/\/github\.com\/[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/.test(github))throw Error('Expected a GitHub repository URL');
const repoLink=github?'<a href="'+github+'" target="_blank" rel="noopener noreferrer">Source on GitHub ↗</a> · ':'';
const cssArt=read('theme.css').replace(/asset\(([a-z]+\.(gif|png))\)/g,(_,file,ext)=>'url("data:image/'+ext+';base64,'+encode(file)+'")');
const page=source.replace(/<div class="meme">[\s\S]*?<\/div>/,()=>art)
 .replace('<article class="panel">',()=>'<article class="panel" id="guide" tabindex="-1">'+peek('spy'))
 .replace('<div class="help">',tag=>tag+peek('muscle'))
 .replace('</a></div></aside>',()=>'</a>'+why+'</div></aside>')
 .replace('aria-label="Nice home">',tag=>tag+'<span class="drum" aria-hidden="true">'+motion('drum','drum')+'</span>')
 .replace(/<a href="#guide">[^<]*/,tag=>tag+'<span class="bulb" aria-hidden="true">'+motion('idea','idea')+'</span>')
 .replace('<footer><span>Nice',()=>comic+'<details id="publicationStats"><summary><strong>1+</strong> Sponsored commitments on all four chains · Check live count</summary><p>Each commitment counts once after the worker reports publication on ICP, Bitcoin, Ethereum and Solana. Includes one launch test. Direct publications are excluded.</p><output aria-live="polite"></output> <button type="button" class="tiny">Refresh</button></details><footer><span>Nice v0.5.5')
 .replace('<div id="urls"></div>',()=>`<details id="releaseInfo"><summary>Website version &amp; fingerprint</summary>
 <p>Nice v0.5.5 · <a href="release-0.5.5.txt" target="_blank" rel="noopener noreferrer">View HTML fingerprint</a> · <a href="https://dashboard.internetcomputer.org/canister/hy6rz-3qaaa-aaaae-qkxeq-cai" target="_blank" rel="noopener noreferrer">View on ICP ↗</a></p>
 <p class="sub">Compare the SHA-256 of the downloaded page with a release copy you trust. The ICP dashboard shows the hosting canister, whose module hash is different.</p></details><div id="urls"></div>`)
 .replace('</form></dialog>',()=>'</form><p class="sub" id="niceLinks">'+repoLink+'<a href="https://x.com/NiceProofs" target="_blank" rel="noopener noreferrer">Nice on X ↗</a></p></dialog>')
 .replace('</style>',()=>cssArt+'</style>');
if(!page.includes(why)||!page.includes('class="bulb"')||!page.includes(art)||page.split('<script>')[1]!==source.split('<script>')[1])throw Error('Unexpected page layout');
const css=page.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/\r\n?/g,'\n');
const hash=createHash('sha256').update(css).digest('base64');
const preview=page.replace(/style-src 'sha256-[^']+'/, "style-src 'sha256-"+hash+"'");
if(!preview.includes("style-src 'sha256-"+hash+"'"))throw Error('Style policy missing');
writeFileSync('Nice.html',preview);
