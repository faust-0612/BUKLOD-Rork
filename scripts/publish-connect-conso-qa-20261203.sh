#!/usr/bin/env bash
set -euo pipefail
export CI=1 EXPO_NO_TELEMETRY=1
export BUKLOD_APP_TARGET=connect EXPO_PUBLIC_BUKLOD_APP_TARGET=connect
export APP_VARIANT=staging EXPO_PUBLIC_APP_ENV=staging
export EXPO_PUBLIC_STREAM_ANDROID_PUSH_PROVIDER_NAME=firebase-video-production
export CONNECT_EAS_PROJECT_ID=fbc71093-6abb-43e6-9493-14b2c8117df8
export EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW=false
export EXPO_PUBLIC_BUKLOD_ARENA_GODOT_ENABLED=false
export EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_WORLDS=false
export EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_V206=false
export EXPO_PUBLIC_SUPABASE_URL=$(node -p "require('./eas.json').build['connect-qa-apk'].env.EXPO_PUBLIC_SUPABASE_URL")
export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$(node -p "require('./eas.json').build['connect-qa-apk'].env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY")
test -n "${EXPO_TOKEN:-}" || { echo 'Expo publishing authentication unavailable'; exit 1; }
node scripts/connect-official-branding.cjs --check
node --test tests/buklod-connect-standalone.test.mjs tests/connect-direct-latest-apple-green-20261203.test.mjs tests/connect-alerts-cluster-navigation-20261203.test.mjs tests/connect-suggested-avatar-rail-20261203.test.mjs tests/connect-hamburger-menu-20261203.test.mjs tests/connect-four-primary-tabs-20261203.test.mjs tests/connect-all-location-rooms-20261203.test.mjs tests/connect-project-push-isolation-20261203.test.mjs tests/connect-cluster-open-latest-20261123.test.mjs tests/buklod-incoming-call-push-20261201.test.cjs tests/buklod-ptt-call-isolation.test.cjs
npx tsc --noEmit
npx --yes eas-cli@21.0.0 whoami
mkdir -p /tmp/connect-ota
# Export and validate both runtimes before any publish. Do not touch MAIN or store channels.
for variant in original optimized; do
  if [ "$variant" = original ]; then
    export BUKLOD_CONNECT_OPTIMIZED=0
    channel=connect-qa
    runtime=connect-1.0.1
  else
    export BUKLOD_CONNECT_OPTIMIZED=1
    channel=connect-optimized-qa
    runtime=connect-1.0.2
  fi
  npx expo config --json > "/tmp/connect-ota/$variant-config.json"
  node - "$variant" "$runtime" <<'NODE'
const assert=require('node:assert/strict');
const fs=require('node:fs');
const c=JSON.parse(fs.readFileSync('/tmp/connect-ota/'+process.argv[2]+'-config.json','utf8'));
assert.equal(c.android.package,'org.mzbministry.buklod.connect');
assert.equal(c.extra.appTarget,'connect');
assert.equal(c.extra.eas.projectId,'fbc71093-6abb-43e6-9493-14b2c8117df8');
assert.equal(c.updates.url,'https://u.expo.dev/fbc71093-6abb-43e6-9493-14b2c8117df8');
assert.equal(c.runtimeVersion,process.argv[3]);
NODE
  npx --yes eas-cli@21.0.0 channel:view "$channel" --json --non-interactive > "/tmp/connect-ota/$variant-channel.json"
  npx expo export --platform android --output-dir "/tmp/connect-ota/$variant-dist"
done
# No native build, no main channel, no production promotion.
for variant in original optimized; do
  if [ "$variant" = original ]; then
    export BUKLOD_CONNECT_OPTIMIZED=0
    channel=connect-qa
    runtime=connect-1.0.1
  else
    export BUKLOD_CONNECT_OPTIMIZED=1
    channel=connect-optimized-qa
    runtime=connect-1.0.2
  fi
  npx --yes eas-cli@21.0.0 update --channel "$channel" --environment preview --platform android --skip-bundler --input-dir "/tmp/connect-ota/$variant-dist" --non-interactive --json --message "CONNECT_CONSO_20261203_$(git rev-parse --short HEAD)_$runtime" > "/tmp/connect-ota/$variant-publish.json"
  node - "$variant" "$runtime" <<'NODE'
const assert=require('node:assert/strict');
const fs=require('node:fs');
const obj=JSON.parse(fs.readFileSync('/tmp/connect-ota/'+process.argv[2]+'-publish.json','utf8'));
const rows=Array.isArray(obj)?obj:(obj.updates||[]);
const r=rows.find(x=>x.runtimeVersion===process.argv[3]&&x.platform==='android');
assert.ok(r?.id && (r.group||r.groupId),'Missing exact update group receipt');
console.log(JSON.stringify({runtime:r.runtimeVersion,platform:r.platform,id:r.id,group:r.group||r.groupId}));
NODE
done
echo CONNECT_QA_OTA_PUBLISHED_NOT_PRODUCTION
