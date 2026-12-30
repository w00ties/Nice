import fs from 'node:fs';
import assert from 'node:assert/strict';
import '../autonomous/bridge.mjs';
const p='target/bridge/sponsor.rs';
const s=fs.readFileSync(p,'utf8');
const loc='    if len == 0 {\n        unsafe {';
assert.equal(s.split(loc).length,2);
fs.writeFileSync(p,s.replace(loc,'    let sid=session();if !accept_root(at,len,&sid) {return reply("limited") }\n'+loc).replace('    write(at + 256 + 128 * len', '    write(at+27000+32*len as u64,&sid);\n    write(at + 256 + 128 * len')+'\n'+fs.readFileSync('../community/guard.rs','utf8'));
