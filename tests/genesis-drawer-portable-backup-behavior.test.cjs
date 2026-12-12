const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const ts = require('typescript');

const account = 'synthetic-account';
const key = 'a'.repeat(64);
const format = 'buklod.drawer.portable.v1';
const raw = JSON.stringify({format: 'buklod.drawer.encrypted.v1', content: 'AAAA'});
const sha = value => createHash('sha256').update(value).digest('hex');
const item = id => ({note:{id,title:'Synthetic item',type:'QUICK_NOTE',status:'ACTIVE',listItems:[]},assets:[]});

const js = ts.transpileModule(readFileSync('src/lib/smartDrawer/portableBackup.ts','utf8'), {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS},
}).outputText;

function fixture({owner = account, rows = [], checksum, switchDuringShare = false} = {}) {
  const payload = {format,createdAt:'2026-12-08',sourceAccountId:owner,items:rows};
  const envelope = {format, payload, sha256: checksum ?? sha(JSON.stringify(payload))};
  const commits = [], shares = [], removed = [], records = new Set();
  let active = account;
  const modules = {
    'expo-crypto': {
      AESEncryptionKey:{import: async () => ({})}, AESSealedData:{fromCombined: () => ({})},
      aesEncryptAsync: async () => ({combined: async () => 'AAAA'}),
      aesDecryptAsync: async () => new TextEncoder().encode(JSON.stringify(envelope)),
      CryptoDigestAlgorithm:{SHA256:'SHA256'}, digestStringAsync:async (_algorithm,s) => sha(s),
    },
    'expo-file-system/legacy': {
      cacheDirectory:'test-cache/', EncodingType:{UTF8:'utf8'},
      writeAsStringAsync:async () => {}, deleteAsync:async uri => { removed.push(uri); },
    },
    'expo-document-picker': {},
    'expo-sharing': {
      isAvailableAsync: async () => {if(switchDuringShare) active='next-account';return true;},
      shareAsync: async uri => { shares.push(uri); },
    },
    'react-native': {Platform:{OS:'android'}},
    './assets': {},
    './localStore': {
      assertSmartDrawerBackupAccount:async ownerId => {
        if(ownerId !== active) throw new Error('Current Drawer account changed');
      },
      getSmartDrawerBackupSnapshot:async () => [],
      hasSmartDrawerRecord:async (ownerId,id) => {
        assert.equal(ownerId,account);return records.has(id);
      },
    },
    './service': {commitSmartDrawerItem:async (ownerId,row) => {
      assert.equal(ownerId,account);commits.push(row.id);records.add(row.id);
    }},
  };
  const exports = {};
  new Function('require','exports',js)(name => {
    assert.ok(Object.hasOwn(modules,name),name);
    return modules[name];
  },exports);
  return {exports,commits,shares,removed,records};
}

test('manual Drawer sharing does not present the former account’s archive after asynchronous share setup', async () => {
  const unchanged = fixture();
  await unchanged.exports.shareSmartDrawerBackup(account,key);
  assert.equal(unchanged.shares.length,1);
  assert.deepEqual(unchanged.removed,[]);
  const changed = fixture({switchDuringShare:true});
  await assert.rejects(changed.exports.shareSmartDrawerBackup(account,key),/account changed/);
  assert.deepEqual(changed.shares,[]);
  assert.equal(changed.removed.length,1);
});

test('Drawer restore rejects mismatch and bad integrity before writing any notes', async () => {
  const other = fixture({owner:'other-synthetic-account',rows:[item('sample')]});
  const bad = fixture({rows:[item('sample')],checksum:'different'});
  await assert.rejects(other.exports.restoreSmartDrawerBackupFromEncryptedText(account,key,raw),/different BUKLOD account/);
  await assert.rejects(bad.exports.restoreSmartDrawerBackupFromEncryptedText(account,key,raw),/integrity check failed/);
  assert.deepEqual([...other.commits,...bad.commits],[]);
});

test('Drawer restore preserves original identity and recognizes historical restore duplicates', async () => {
  const f = fixture({rows:[item('new-item'),item('historical-item')]});
  f.records.add(sha('buklod-drawer-restore-v1|'+account+'|historical-item'));
  const first = await f.exports.restoreSmartDrawerBackupFromEncryptedText(account,key,raw);
  const replay = await f.exports.restoreSmartDrawerBackupFromEncryptedText(account,key,raw);
  assert.deepEqual(f.commits,['new-item']);
  assert.deepEqual([first.restored,first.skipped,replay.restored,replay.skipped],[1,1,0,2]);
});

test('Drawer restore bounds the decoded archive before writing any notes', async () => {
  const row = item('synthetic-large');
  row.note.body = 'a'.repeat(20*1024*1024);
  const f = fixture({rows:[row]});
  await assert.rejects(f.exports.restoreSmartDrawerBackupFromEncryptedText(account,key,raw),/20 MB portable archive limit/);
  assert.deepEqual(f.commits,[]);
});
