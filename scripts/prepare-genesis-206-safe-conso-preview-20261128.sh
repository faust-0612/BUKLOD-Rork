#!/usr/bin/env bash
# Android staging OTA preparation only. No EAS update, native build, or database mutation.
# Manual physical device verification deferred at owner's request; no release-gate waiver.
# Run from a clean checkout with matching installed dependencies and preview EAS credentials.
set -euo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
SOURCE=9b5b71e07caef7150c2385094f31ef5b22927859
RECOVERY=4fc59d467716bb78bdc6f95950bfebcd1cc01f58
APK=f1bca8319113402caffe99bd78c7ed0e963f963f
SELF=scripts/prepare-genesis-206-safe-conso-preview-20261128.sh
HEAD_SHA="$(git rev-parse HEAD)"
git diff --quiet && git diff --cached --quiet
git merge-base --is-ancestor "$SOURCE" "$HEAD_SHA"
test "$(git diff --name-only "$SOURCE" "$HEAD_SHA")" = "$SELF"
git merge-base --is-ancestor "$APK" "$SOURCE"
test -z "$(git diff --name-only "$APK" "$SOURCE" -- modules plugins android ios native-genesis app.config.js eas.json package.json package-lock.json)"
test -z "$(git diff --name-only "$RECOVERY" "$SOURCE" -- godot assets/season2/genesis/ota src/features/season2/genesis/godotPackManifest.generated.ts scripts/build-empire-godot-pack.mjs scripts/genesis-prepare-godot-ota-pack.mjs)"
if [ ! -x node_modules/.bin/tsc ]; then
  deps="${BUKLOD_QA_DEPS_ROOT:-$HOME/projects/BUKLOD-staging-QA}"
  test -x "$deps/node_modules/.bin/tsc"
  cmp -s package.json "$deps/package.json"
  cmp -s package-lock.json "$deps/package-lock.json"
  test ! -e node_modules && test ! -L node_modules
  ln -s "$(realpath "$deps/node_modules")" node_modules
fi
export CI=1 EXPO_NO_TELEMETRY=1 NODE_OPTIONS=--max-old-space-size=4096 EXPO_MAX_WORKERS=2
export APP_VARIANT=staging EXPO_PUBLIC_APP_ENV=staging BUKLOD_APP_TARGET=main
export EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW=true EXPO_PUBLIC_BUKLOD_SOS_NATIVE_R3=true
export EXPO_PUBLIC_BUKLOD_ARENA_GODOT_ENABLED=true EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_WORLDS=true
export EXPO_PUBLIC_BUKLOD_ARENA_LIBRARY_BUNDLE=true EXPO_PUBLIC_BUKLOD_ARENA_EXPERIMENTAL=true
export EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_V205=true EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_V206=true
export EXPO_PUBLIC_BUKLOD_GENESIS_SHARED_BACKEND_REVIEW=true EXPO_PUBLIC_STREAM_ANDROID_PUSH_PROVIDER_NAME=firebase-video-staging
export EXPO_PUBLIC_BUKLOD_ARENA_RANKED_ENABLED=false EXPO_PUBLIC_POINTS_REWARDED_BONUS_ENABLED=false
export EXPO_PUBLIC_BUKLOD_ACADEMY_ENABLED=false EXPO_PUBLIC_SALIKSIK_ENABLED=false EXPO_PUBLIC_CHILDREN_TEACHING_ENABLED=false
export EXPO_PUBLIC_BUKLOD_WALL_STYLES_ENABLED=false EXPO_PUBLIC_BUKLOD_WALL_AUDIO_MIX_ENABLED=false
export BUKLOD_GENESIS_PRIVATE_ASSETS=false BUKLOD_GENESIS_PRIVATE_FX=false BUKLOD_GENESIS_PREMIUM_3D=true
export CHANNEL=season2-genesis-library-206-preview RUNTIME=2.0.6-genesis-godot-ota
# Do not silently substitute other backend configuration or print credential values.
node <<'NODE'
const a=require('node:assert/strict'),e=require('./eas.json'),c=require('./app.config.js')({config:{}});
const original=e.build['season2-genesis-launch-recovery-staging'].env;
for(const k of ['EXPO_PUBLIC_SUPABASE_URL','EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY']){
 a.ok(original[k]&&process.env[k]===original[k],'Load matching authenticated Preview environment: '+k);
}
a.equal(c.android.package,'org.mzbministry.buklod.staging');
a.equal(c.android.versionCode,18);
a.equal(c.runtimeVersion,process.env.RUNTIME);
a.equal(c.version,'2.0.6');
a.equal(c.extra.eas.projectId,'23dad7d0-389a-406e-8dec-08965dab85d8');
a.equal(c.extra.appEnvironment,'staging');a.equal(c.extra.appTarget,'main');
a.equal(e.build['season2-genesis-godot-ota-native-staging'].channel,process.env.CHANNEL);
a.equal(e.build.production.channel,'production');
NODE
# The previous publisher's exact-source CI and signed APK proof cannot be waived by this script.
# These are necessary source gates, not a substitute for the complete release authorization.
node --experimental-strip-types --test \
 tests/genesis-main-home-no-empire-20261124.test.mjs \
 tests/genesis-navigation-auth-kingdom-retirement-20261124.test.mjs \
 tests/buklod-ads-appwide-permanent-lock-20261111.test.mjs \
 tests/ad-dashboard-focus-performance-20261116.test.mjs \
 tests/dashboard-ad-navigation-prewarm-20261116.test.mjs \
 tests/buklod-native-ad-navigation-scroll.test.mjs \
 tests/genesis-206-staging-points-readonly-20261124.test.mjs \
 tests/wall-audio-independent-contract-20261127.test.cjs \
 tests/faith-accomplishment-report-v2.test.mjs
npm run release:gate
npm run genesis:theme:gate
node_modules/.bin/tsc --noEmit
# Reuse only the existing public pack, bound to the committed manifest. No new Godot build.
test -s assets/season2/genesis/ota/empire-arena.zip
node <<'NODE'
const fs=require('node:fs'),a=require('node:assert/strict'),crypto=require('node:crypto');
const p='assets/season2/genesis/ota/empire-arena.zip';
const hash=crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
a.ok(fs.readFileSync('src/features/season2/genesis/godotPackManifest.generated.ts','utf8').includes(hash),'Existing public pack missing or not exact');
NODE
# Require a fresh, empty output directory outside the working tree; never erase user data.
OUT="$(mktemp -d "${TMPDIR:-/tmp}/buklod-genesis-206-conso-prepared.XXXXXXXX")"
export EXPORT="$OUT/android" SOURCE HEAD_SHA
# No auto-install and no publish. The signed APK is reused.
node_modules/.bin/expo export --platform android --output-dir "$EXPORT"
test -s "$EXPORT/metadata.json"
node <<'NODE'
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict'),crypto=require('node:crypto');
const p='assets/season2/genesis/ota/empire-arena.zip',size=fs.statSync(p).size;
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'),expected=hash(p);
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?files(path.join(dir,x.name)):[path.join(dir,x.name)])}
a.ok(files(process.env.EXPORT).some(f=>fs.statSync(f).size===size&&hash(f)===expected),'Exact public pack absent from export');
fs.writeFileSync(path.join(path.dirname(process.env.EXPORT),'preparation.json'),JSON.stringify({
 status:'STAGING_EXPORT_PREPARED_NOT_PUBLISHED',sourceSha:process.env.SOURCE,headSha:process.env.HEAD_SHA,
 channel:process.env.CHANNEL,runtime:process.env.RUNTIME,platform:'android',packSha256:expected,
 physicalDeviceVerification:'DEFERRED',publicationApproved:false,productionMutation:false,backendMutation:false,
 remaining:['exact-source CI and original signed APK proof','current EAS staging head/channel mapping and production baseline readback','mandatory ad/navigation runtime release evidence','single guarded staging publish and server readback']
},null,2));
NODE
git diff --quiet && git diff --cached --quiet
echo "STAGING_EXPORT_PREPARED_NOT_PUBLISHED=$OUT"
