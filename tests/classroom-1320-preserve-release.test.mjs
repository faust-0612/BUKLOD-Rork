import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
const source=readFileSync('.github/workflows/genesis-exact-artifact-preservation.yml','utf8');
const required=[
  "5a98dd67c5a90c44999e8c7dd46f72084bf7a0ed",
  "60354234fc408b0f5f9f538215dade6e4948a3fa63175241c6574cbf3c019071",
  "42f5d8c770a6276aa6db04cfb5f1a26f5ef4e6e94f20dc452971f8be0d0609f9",
  "49120370171",
  "16679135715",
  "sha256sum -c",
  "verify-genesis-protected-android-archive.py",
  "retention-days: 30"
];
test('exact Classroom artifact pins and release protections',()=>{
 for(const marker of required) assert.ok(source.includes(marker),marker);
 assert.doesNotMatch(source,/channel:edit|channel:rollout|eas build|expo export|--branch.production/);
});
