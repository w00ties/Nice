import {net,makeChallenge,inspect,statement,prove,publicClaim} from '../app/core.js';
import {check} from '../vault/format.js';
export async function generate({mode,file,password,archive,challenge,chain,address,replacement='',cutoff,pin},approve){
 if(mode==='reply'){
  const {network,wallet,nonce}=challenge;
  const root=inspect(file).pin.root;
  if(challenge.format!=='QR4-challenge'||challenge.pin.root!==root||!Object.values(net).includes(network)||typeof wallet!=='string'||!/^[a-f0-9]{64}$/.test(nonce))throw Error('Challenge does not match this backup.');
  if(!approve(['Share a private response only with your intended verifier.',network,wallet,'Registration',root,'Challenge',nonce]))throw Error('Cancelled');
  return await prove(file,challenge,password);
 }
 if(!['ask','claim'].includes(mode)||!Object.hasOwn(net,chain))throw Error('Choose a wallet network.');
 if(mode==='ask'){
  await check(archive);
  return makeChallenge(archive.record.pin,net[chain],address);
 }
 if(!pin)throw Error('An independently authenticated checkpoint is required.');
 const s=statement(net[chain],address,replacement,cutoff);
 const report=await check(archive,pin,cutoff);
 if(report.root!==inspect(file).pin.root)throw Error('Archive does not match this backup.');
 if(!approve(['Only proceed if the network has requested a migration claim. This file reveals your address and links it to the registration.',s.network,s.wallet,'Replacement (control unverified)',s.replacement||'None','Exclusive cutoff',new Date(cutoff*1000).toISOString(),'Registration',report.root,...report.lines]))throw Error('Cancelled');
 const evidence=archive.mirror?{record:archive.mirror,evidence:archive.evidence}:archive.evidence;
 const claim=await publicClaim(file,password,s,evidence);
 await check(archive,pin,cutoff,claim);
 return claim;
}
