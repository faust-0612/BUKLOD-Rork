#!/usr/bin/env bash
# Called inside authenticated EAS preview environment. Never deploys production or DB.
set -Eeuo pipefail
umask 077
trap 'echo "STAGING_BLOCKED_LINE=$LINENO" >&2' ERR
cd "$(git rev-parse --show-toplevel)"
export RC="${1:?Exact committed candidate required}"
test "$(git rev-parse HEAD)" = "$RC"
git diff --quiet && git diff --cached --quiet || exit 2
git merge-base --is-ancestor 35ec264015e36b108027655663b9e335af56089d "$RC"
python3 scripts/genesis-living-world-promote.py --verify && node scripts/verify-genesis-arena-village-assets.mjs
source scripts/genesis-206-modern-staging-env.sh
export ROOT="$HOME/buklod-release/genesis-206"
mkdir -p "$ROOT"
exec 9>"$ROOT/modern-publish.lock"
flock -n 9 || { echo 'BLOCKED: another local staging publish active'; exit 2; }
export RECEIPTS="$ROOT/modern-receipts-$RC"
mkdir -p "$RECEIPTS"
node <<'NODE'
const a=require('node:assert/strict'),e=require('./eas.json'),c=require('./app.config.js')({config:{}});
a.equal(c.runtimeVersion,process.env.RUNTIME);
a.equal(c.android.package,'org.mzbministry.buklod.staging');
a.equal(c.android.versionCode,18);
a.equal(c.extra.eas.projectId,'23dad7d0-389a-406e-8dec-08965dab85d8');
a.equal(c.extra.appEnvironment,'staging');
const profile=e.build['season2-genesis-launch-recovery-staging'].env;
for(const k of ['EXPO_PUBLIC_SUPABASE_URL','EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'])
 a.ok(profile[k]&&process.env[k]===profile[k],'Preview backend mismatch: '+k);
console.log('RUNTIME_PREFLIGHT_PASS='+c.runtimeVersion);
NODE
snapshot(){
 local suffix="$1"
 eas channel:view "$CHANNEL" --json --non-interactive > "$RECEIPTS/stage-$suffix.json"
 eas channel:view production --json --non-interactive > "$RECEIPTS/prod-$suffix.json"
 node - "$suffix" <<'NODE'
const fs=require('node:fs'),a=require('node:assert/strict'),s=process.argv[2],d=process.env.RECEIPTS;
function branch(n){
 const x=JSON.parse(fs.readFileSync(d+'/'+n+'-'+s+'.json')),c=x.currentPage??x;
 const m=typeof c.branchMapping==='string'?JSON.parse(c.branchMapping):c.branchMapping;
 a.equal(m.data.length,1);a.notEqual(c.isPaused,true);
 const b=c.updateBranches.find(b=>b.id===m.data[0].branchId);a.ok(b);return b;
}
const st=branch('stage'),p=branch('prod');
a.equal(st.name,process.env.CHANNEL);a.notEqual(st.id,p.id);a.notEqual(st.name,p.name);
fs.writeFileSync(d+'/prod-branch-'+s+'.txt',p.name);
NODE
 local prod; prod="$(cat "$RECEIPTS/prod-branch-$suffix.txt")"
 eas update:list --branch "$prod" --limit 5 --json --non-interactive > "$RECEIPTS/prod-updates-$suffix.json"
 eas update:list --branch "$CHANNEL" --limit 20 --json --non-interactive > "$RECEIPTS/stage-updates-$suffix.json"
}
head_guard(){
 node - "$1" <<'NODE'
const fs=require('node:fs'),a=require('node:assert/strict'),d=process.env.RECEIPTS;
const x=JSON.parse(fs.readFileSync(d+'/stage-updates-'+process.argv[2]+'.json'));
const u=(x.currentPage??x).find(r=>r.runtimeVersion===process.env.RUNTIME);
a.ok(u,'Missing compatible baseline');
if(String(u.message).includes(process.env.RC)){
 fs.writeFileSync(d+'/group.txt',u.group);
}else{
 a.ok(u.group,'Missing compatible baseline group');
 a.ok(String(u.message).includes('94c16ff6a19750ea3a9cf12bd713ecbb27b93bc1'),'Unexpected compatible staging source; no overwrite');
 fs.writeFileSync(d+'/baseline-group-'+process.argv[2]+'.txt',u.group);
 fs.writeFileSync(d+'/group.txt','');
}
NODE
 # Independently confirm the known exact previous staging commit and pin its group
 # across export. Never adopt an arbitrary newer OTA or alter channel mappings.
 if [ ! -s "$RECEIPTS/group.txt" ]; then
  local baseline
  baseline="$(cat "$RECEIPTS/baseline-group-$1.txt")"
  eas update:view "$baseline" --json > "$RECEIPTS/baseline-view-$1.json"
  node - "$1" <<'NODE'
const fs=require('node:fs'),a=require('node:assert/strict'),d=process.env.RECEIPTS,s=process.argv[2];
const rows=JSON.parse(fs.readFileSync(d+'/baseline-view-'+s+'.json'));
const group=fs.readFileSync(d+'/baseline-group-'+s+'.txt','utf8').trim();
a.ok(Array.isArray(rows)&&rows.some(u=>u.platform==='android'&&u.runtimeVersion===process.env.RUNTIME&&u.branch===process.env.CHANNEL&&u.group===group&&u.gitCommitHash==='94c16ff6a19750ea3a9cf12bd713ecbb27b93bc1'),'Prior Android server readback mismatch');
if(s==='prepublish')a.equal(group,fs.readFileSync(d+'/baseline-group-before.txt','utf8').trim(),'Staging advanced during export');
NODE
 fi
}
echo '=== CHECK LIVE STAGING BASELINE (READ ONLY) ==='
snapshot before
head_guard before
if [ ! -s "$RECEIPTS/group.txt" ]; then
  # Resume an exact previously completed export rather than rerun successful QA.
  OUT="$(node <<'NODE'
const fs=require('node:fs'),path=require('node:path'),root=process.env.ROOT;
for(const dir of fs.readdirSync(root).filter(n=>n.startsWith('living-world-prepared.'))){
 const d=path.join(root,dir);
 try{
  const p=JSON.parse(fs.readFileSync(path.join(d,'preparation.json')));
  if(p.status==='STAGING_EXPORT_PREPARED_NOT_PUBLISHED'&&p.headSha===process.env.RC&&p.runtime===process.env.RUNTIME&&p.channel===process.env.CHANNEL&&fs.statSync(path.join(d,'android/metadata.json')).size>0){console.log(d);break;}
 }catch{}
}
NODE
)"
  if [ -z "$OUT" ]; then
    bash scripts/prepare-genesis-206-living-world-staging-20261129.sh "$RC" | tee "$RECEIPTS/prepare.log"
    OUT="$(sed -n 's/^STAGING_EXPORT_PREPARED_NOT_PUBLISHED=//p' "$RECEIPTS/prepare.log" | tail -1)"
  fi
  test -s "$OUT/android/metadata.json"
  test -s "$OUT/preparation.json"
  export OUT
  node <<'NODE'
const a=require('node:assert/strict'),fs=require('node:fs'),p=JSON.parse(fs.readFileSync(process.env.OUT+'/preparation.json'));
a.equal(p.headSha,process.env.RC);a.equal(p.runtime,process.env.RUNTIME);a.equal(p.channel,process.env.CHANNEL);
a.equal(p.productionMutation,false);a.equal(p.backendMutation,false);
NODE
  # Re-check after export in case another publisher changed the branch.
  snapshot prepublish
  head_guard prepublish
  if [ ! -s "$RECEIPTS/group.txt" ]; then
    eas update --branch "$CHANNEL" --platform android --environment preview --skip-bundler --input-dir "$OUT/android" --non-interactive --json --message "GENESIS_206_LIVING_WORLD_CONSO_$RC" > "$RECEIPTS/published.json"
    node <<'NODE'
const fs=require('node:fs'),a=require('node:assert/strict'),d=process.env.RECEIPTS;
const rows=JSON.parse(fs.readFileSync(d+'/published.json'));a.equal(rows.length,1);a.ok(rows[0].group);fs.writeFileSync(d+'/group.txt',rows[0].group);
NODE
  fi
fi
eas update:view "$(cat "$RECEIPTS/group.txt")" --json > "$RECEIPTS/update-view.json"
snapshot after
node <<'NODE'
const fs=require('node:fs'),a=require('node:assert/strict'),d=process.env.RECEIPTS,read=n=>JSON.parse(fs.readFileSync(d+'/'+n+'.json'));
const rows=read('update-view');a.equal(rows.length,1);const u=rows[0];
a.equal(u.runtimeVersion,process.env.RUNTIME);a.equal(u.platform,'android');a.equal(u.branch,process.env.CHANNEL);a.equal(u.gitCommitHash,process.env.RC);
a.equal(u.group,fs.readFileSync(d+'/group.txt','utf8').trim());
function mapping(n){const x=read(n),c=x.currentPage??x;return typeof c.branchMapping==='string'?JSON.parse(c.branchMapping):c.branchMapping;}
function groups(n){const x=read(n);return (x.currentPage??x).map(r=>r.group??r.id);}
a.deepEqual(mapping('stage-before'),mapping('stage-after'));a.deepEqual(mapping('prod-before'),mapping('prod-after'));a.deepEqual(groups('prod-updates-before'),groups('prod-updates-after'));
const x=read('stage-updates-after');a.equal((x.currentPage??x).find(r=>r.runtimeVersion===process.env.RUNTIME)?.group,u.group);
fs.writeFileSync(process.env.ROOT+'/verified-living-world-release.json',JSON.stringify(u,null,2));
console.log(JSON.stringify(u,null,2));
console.log('GENESIS_206_LIVING_WORLD_STAGING_OTA_SERVER_VERIFIED');console.log('PRODUCTION_UNCHANGED');
NODE
