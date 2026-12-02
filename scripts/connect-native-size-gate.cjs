'use strict';
/** Opt-in native size optimization: only disposable EAS Android build workspace.
 * Keep every messaging/calling/translation/media/PTT dependency and shared route.
 * Godot is explicitly Genesis-only and its AAR otherwise enters through autolinking.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const profiles = ['connect-optimized-qa-apk', 'connect-optimized-production'];
const excluded = ['@buklod/genesis-godot', 'buklod-genesis-godot'];
function active(env) {
  const selected = profiles.includes(env.EAS_BUILD_PROFILE);
  if (!selected) {
    assert.notEqual(env.BUKLOD_CONNECT_OPTIMIZED, '1', 'Optimized Connect flag outside approved profile');
    return false;
  }
  assert.equal(env.BUKLOD_APP_TARGET, 'connect');
  assert.equal(env.EXPO_PUBLIC_BUKLOD_APP_TARGET, 'connect');
  assert.equal(env.EAS_BUILD_PLATFORM, 'android');
  assert.equal(env.BUKLOD_CONNECT_OPTIMIZED, '1');
  for (const key of ['EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW','EXPO_PUBLIC_BUKLOD_ARENA_GODOT_ENABLED','EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_WORLDS','EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_V206']) assert.equal(env[key], 'false', key);
  return true;
}
function optimizedPackage(pkg) {
  const expo = pkg.expo || {};
  const linking = expo.autolinking || {};
  const android = linking.android || {};
  return { ...pkg, expo: { ...expo, autolinking: { ...linking, android: { ...android, exclude: [...new Set([...(linking.exclude || []), ...(android.exclude || []), ...excluded])] } } } };
}
function prepare(env) {
  if (!active(env)) return;
  const filename = path.join(root, 'package.json');
  const current = JSON.parse(fs.readFileSync(filename, 'utf8'));
  const next = optimizedPackage(current);
  assert.deepEqual(next.dependencies, current.dependencies);
  fs.writeFileSync(filename, JSON.stringify(next, null, 2) + '\n');
  console.log('CONNECT_SIZE_PREPARED: Genesis Godot Android autolinking exclusion only');
}
function verifyResolved(resolved) {
  assert.ok(Array.isArray(resolved.modules) && resolved.modules.length > 0, 'No Android autolinking evidence');
  const names = resolved.modules.map(m => m.packageName);
  assert.ok(names.includes('expo-updates'), 'OTA module missing from autolinking');
  assert.ok(names.includes('expo-notifications'), 'Notification module missing from autolinking');
  assert.ok(!resolved.modules.some(m => /(?:genesis[-_]?godot|BuklodGenesisGodot)/i.test(JSON.stringify(m))), 'Godot still linked');
  return names.length;
}
function verify(env) {
  if (!active(env)) return;
  const pkg = JSON.parse(fs.readFileSync(path.join(root,'package.json'), 'utf8'));
  for (const name of excluded) assert.ok(pkg.expo?.autolinking?.android?.exclude?.includes(name), 'Godot exclusion lost');
  const result = execFileSync('npx', ['--no-install','expo-modules-autolinking','resolve','--platform','android','--json'], {cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
  const count = verifyResolved(JSON.parse(result));
  console.log('CONNECT_NATIVE_SIZE_GATE_PASS: Godot absent; '+count+' Expo native modules retained');
}
function findArtifacts(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x => {
    const full=path.join(dir,x.name);
    return x.isDirectory()?findArtifacts(full,ext):x.isFile()&&x.name.endsWith(ext)?[full]:[];
  });
}
function report(env) {
  if (!active(env)) return;
  const aab = env.EAS_BUILD_PROFILE === 'connect-optimized-production';
  const outputs = path.join(root,'android','app','build','outputs',aab?'bundle':'apk');
  const artifacts = findArtifacts(outputs,aab?'.aab':'.apk');
  assert.equal(artifacts.length,1,'Expected exactly one optimized release artifact');
  // Python's stdlib reads ZIP central directory only; never extracts app contents.
  const audit = [
    'import json,sys,zipfile,os',
    'p=sys.argv[1]',
    'with zipfile.ZipFile(p) as z:',
    '    entries=z.infolist()',
    '    bad=[x.filename for x in entries if "godot" in x.filename.lower() and (x.filename.lower().endswith(".so") or "/godot/" in x.filename.lower())]',
    '    assert not bad, "Unexpected Godot engine or native pack: "+str(bad[:5])',
    '    groups={}',
    '    for x in entries:',
    '        parts=x.filename.split("/")',
    '        if parts[0]=="base": parts=parts[1:]',
    '        k=parts[0] if parts else "other"',
    '        groups[k]=groups.get(k,0)+x.compress_size',
    '    print(json.dumps({"bytes":os.path.getsize(p),"compressedBytesByCategory":groups,"largest":[{"path":x.filename,"compressedBytes":x.compress_size} for x in sorted(entries,key=lambda x:x.compress_size,reverse=True)[:15]]}))'
  ].join('\n');
  const summary = JSON.parse(execFileSync('python3',['-c',audit,artifacts[0]],{encoding:'utf8',maxBuffer:1024*1024}));
  fs.writeFileSync(path.join(root,'connect-size-report.json'),JSON.stringify(summary,null,2)+'\n');
  console.log('CONNECT_ARTIFACT_SIZE_REPORT '+JSON.stringify(summary));
}
module.exports={active,optimizedPackage,verifyResolved,prepare,verify,report};
if (require.main===module) {
  if (process.argv[2]==='--verify') verify(process.env);
  else if (process.argv[2]==='--report') report(process.env);
  else throw new Error('Use --verify or --report');
}
