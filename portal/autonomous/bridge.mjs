// Rebuild the same sponsor with one explicit, paused-only operator handoff.
// Use the old compiler inputs and storage layout. Keep the v1 artifact intact.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
fs.mkdirSync('target/bridge',{recursive:true});
for (const file of ['Cargo.toml','Cargo.lock','wire.rs'])fs.copyFileSync('../sponsor/'+file,'target/bridge/'+file);
const original=fs.readFileSync('../sponsor/sponsor.rs','utf8');
const at='    if let Some(id) = a.strip_prefix("enroll|") {';
assert.equal(original.split(at).length,2);
const src=original.replace('../native/ic.rs','../../../native/ic.rs').replace(at,`    if let Some(id) = a.strip_prefix("handoff|") {
        // Only a mainnet canister principal. No changes to bound payment keys.
        assert_eq!(num(16), 0);
        assert_eq!(num(20), 1);
        let p = decode(id, 10);
        assert_eq!(&p[8..], &[1, 1]);
        assert_eq!(hex(&p), id);
        save(32, id);
        return reply("enrolled");
    }
    if let Some(id) = a.strip_prefix("activate|") {
        assert_eq!(num(16), 0);
        assert_eq!(num(20), 1);
        assert_eq!(get(32), id);
        assert_eq!(id.len(), 20);
        put(16, 1);
        return reply("active");
    }
`+at);
fs.writeFileSync('target/bridge/sponsor.rs',src);
