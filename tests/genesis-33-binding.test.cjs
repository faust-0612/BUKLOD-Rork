const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('key transfer has no submission command, overwrite, account-wide scope or value logging',()=>{
 const s=fs.readFileSync('tools/genesis-native/bind.cjs','utf8');
 assert.match(s,/'--scope','project'/);
 assert.match(s,/'--visibility','sensitive'/);
 assert.match(s,/clientJWT\(\{GENESIS_PUBLIC_ANON_JWT:value\}\)/);
 assert.doesNotMatch(s,/--force|'submit'|'build'|console.log\(value/);
 assert.match(s,/stdio:'pipe'/);
});
