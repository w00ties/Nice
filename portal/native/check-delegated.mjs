// Standalone verifier subprocess. Read the pinned registry from deployment
// metadata, never from an incoming challenge or the claimant's receipt.
import {readFileSync} from 'node:fs';
import {validateAuthorization} from '../app/delegated.js';
try{
 const {nice_anchor}=JSON.parse(readFileSync(new URL('../ic-anchor/.icp/data/mappings/ic.ids.json',import.meta.url)));
 const {wallet,msg,sig}=JSON.parse(readFileSync(0,'utf8'));
 await validateAuthorization(nice_anchor,wallet,msg,sig);
 process.stdout.write('verified');
}catch{process.exitCode=1}
