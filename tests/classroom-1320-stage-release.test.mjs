import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
const source=readFileSync('.github/workflows/genesis-conso-exact-staging-20261212.yml','utf8');
const required=[
  'a6142f951c9753d6e9a651f12b8870e01f7bf19b','49120881333','16679041613',
  '21e61e7fcc3a9fd49e1d538937d67827aa1f2058643d86f4f654b858c53b7919',
  "5a98dd67c5a90c44999e8c7dd46f72084bf7a0ed",
  "60354234fc408b0f5f9f538215dade6e4948a3fa63175241c6574cbf3c019071",
  "42f5d8c770a6276aa6db04cfb5f1a26f5ef4e6e94f20dc452971f8be0d0609f9",
  "49120370171",
  "16679135715",
  "--skip-bundler",
  "verifyBytes(live,ota.bundleSha256)",
  "assert.deepEqual(await snapshot(),prior)",
  "assert.equal(updates[0].id,live.id)",
  "genesis-conso-206-rc-staging-1320-42f5d8c770a6"
];
test('exact Classroom artifact pins and release protections',()=>{
 for(const marker of required) assert.ok(source.includes(marker),marker);
 assert.doesNotMatch(source,/channel:edit|channel:rollout|eas build|expo export|--branch.production/);
});
