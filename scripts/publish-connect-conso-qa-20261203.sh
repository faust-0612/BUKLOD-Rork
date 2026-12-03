#!/usr/bin/env bash
set -Eeuo pipefail
phase=${1:-all}
case "$phase" in all|source|compile|export|publish) ;; *) echo 'Invalid QA phase'; exit 2;; esac
trap 'rc=$?; printf "CONNECT_QA_FAILURE phase=%s line=%s exit=%s\n" "$phase" "$LINENO" "$rc" >&2; exit "$rc"' ERR
# This script never performs a native build. Keep app.config's native-only Firebase gate active for actual APK/AAB builds, not OTA exports.
unset EAS_BUILD
export BUKLOD_CONNECT_OPTIMIZED=0
export CI=1 EXPO_NO_TELEMETRY=1
export BUKLOD_APP_TARGET=connect EXPO_PUBLIC_BUKLOD_APP_TARGET=connect
export APP_VARIANT=staging EXPO_PUBLIC_APP_ENV=staging
export EXPO_PUBLIC_STREAM_ANDROID_PUSH_PROVIDER_NAME=firebase-video-production
export CONNECT_EAS_PROJECT_ID=fbc71093-6abb-43e6-9493-14b2c8117df8
# This repository is linked to both MAIN and Connect. Never publish from
# another project's worker, even if app.config resolves the Connect slug.
if [[ -n "${EAS_BUILD_PROJECT_ID:-}" && "$EAS_BUILD_PROJECT_ID" != "$CONNECT_EAS_PROJECT_ID" ]]; then
  echo CONNECT_QA_SKIPPED_WRONG_WORKER_PROJECT
  exit 0
fi
if [[ -n "${EAS_BUILD_ID:-}" && -z "${EAS_BUILD_PROJECT_ID:-}" ]]; then
  echo 'Missing EAS worker project identity' >&2
  exit 1
fi
export EXPO_PUBLIC_BUKLOD_SEASON2_GENESIS_PREVIEW=false
export EXPO_PUBLIC_BUKLOD_ARENA_GODOT_ENABLED=false
export EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_WORLDS=false
export EXPO_PUBLIC_BUKLOD_GENESIS_GODOT_V206=false
export EXPO_PUBLIC_SUPABASE_URL=$(node -p "require('./eas.json').build['connect-qa-apk'].env.EXPO_PUBLIC_SUPABASE_URL")
export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$(node -p "require('./eas.json').build['connect-qa-apk'].env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY")
ensure_qa_channel() {
  local channel="$1" output="$2" err="${2}.stderr"
  case "$channel" in connect-qa|connect-optimized-qa) ;; *) return 2;; esac
  if npx --yes eas-cli@latest channel:view "$channel" --json --non-interactive > "$output" 2> "$err"; then
    echo "CONNECT_QA_CHANNEL_EXISTS $channel"
    return 0
  fi
  # Never treat auth, network, or permission errors as missing channels.
  if ! grep -Fq "Could not find channel with the name $channel" "$err" "$output"; then
    cat "$err" >&2
    return 1
  fi
  echo "CONNECT_QA_CHANNEL_CREATE $channel"
  # Concurrent creation is safe: read back the exact channel after any
  # create attempt; never repoint or edit an existing channel.
  if ! npx --yes eas-cli@latest channel:create "$channel" --json --non-interactive > "${output}.create" 2> "${err}.create"; then
    cat "${err}.create" >&2
  fi
  npx --yes eas-cli@latest channel:view "$channel" --json --non-interactive > "$output"
  test -s "$output"
  echo "CONNECT_QA_CHANNEL_READY $channel"
}

if [[ "$phase" == all || "$phase" == source ]]; then
node scripts/connect-official-branding.cjs --check
node --test tests/connect-qa-channel-recovery-20261203.test.mjs tests/buklod-connect-standalone.test.mjs tests/connect-direct-latest-apple-green-20261203.test.mjs tests/connect-alerts-cluster-navigation-20261203.test.mjs tests/connect-suggested-avatar-rail-20261203.test.mjs tests/connect-hamburger-menu-20261203.test.mjs tests/connect-four-primary-tabs-20261203.test.mjs tests/connect-all-location-rooms-20261203.test.mjs tests/connect-project-push-isolation-20261203.test.mjs tests/connect-cluster-open-latest-20261123.test.mjs tests/buklod-incoming-call-push-20261201.test.cjs tests/buklod-ptt-call-isolation.test.cjs
echo CONNECT_QA_SOURCE_PASS
fi
if [[ "$phase" == all || "$phase" == compile ]]; then
npx tsc --noEmit
echo CONNECT_QA_TYPESCRIPT_PASS
fi
if [[ "$phase" == all || "$phase" == export ]]; then
# The managed EAS job supplies authentication. Verify actual CLI access instead of requiring a separately injected token variable.
npx --yes eas-cli@latest whoami
mkdir -p /tmp/connect-ota
rm -f /tmp/connect-ota/source-sha
# Validate both channel targets before spending time on either export.
ensure_qa_channel connect-qa /tmp/connect-ota/original-channel.json
ensure_qa_channel connect-optimized-qa /tmp/connect-ota/optimized-channel.json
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
  npx expo export --platform android --output-dir "/tmp/connect-ota/$variant-dist"
  test -s "/tmp/connect-ota/$variant-dist/metadata.json"
  echo "CONNECT_QA_EXPORT_PASS $runtime $channel"
done
# Tie exports to this checkout; never publish stale or partially generated files.
git rev-parse HEAD > /tmp/connect-ota/source-sha
fi
if [[ "$phase" == all || "$phase" == publish ]]; then
test "$(cat /tmp/connect-ota/source-sha)" = "$(git rev-parse HEAD)"
for variant in original optimized; do test -s "/tmp/connect-ota/$variant-dist/metadata.json"; done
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
  npx --yes eas-cli@latest update --channel "$channel" --environment preview --platform android --skip-bundler --input-dir "/tmp/connect-ota/$variant-dist" --non-interactive --json --message "CONNECT_CONSO_20261203_$(git rev-parse --short HEAD)_$runtime" > "/tmp/connect-ota/$variant-publish.json"
  node - "$variant" "$runtime" <<'NODE'
const assert=require('node:assert/strict');
const fs=require('node:fs');
const obj=JSON.parse(fs.readFileSync('/tmp/connect-ota/'+process.argv[2]+'-publish.json','utf8'));
const rows=Array.isArray(obj)?obj:(obj.updates||[]);
const r=rows.find(x=>x.runtimeVersion===process.argv[3]&&x.platform==='android');
assert.ok(r?.id && (r.group||r.groupId),'Missing exact update group receipt');
const group=r.group||r.groupId;
fs.writeFileSync('/tmp/connect-ota/'+process.argv[2]+'-group',group);
console.log(JSON.stringify({runtime:r.runtimeVersion,platform:r.platform,id:r.id,group}));
NODE
  group=$(cat "/tmp/connect-ota/$variant-group")
  npx --yes eas-cli@latest update:view "$group" --json > "/tmp/connect-ota/$variant-server.json"
  test -s "/tmp/connect-ota/$variant-server.json"
  echo "CONNECT_QA_SERVER_READBACK $runtime $channel $group"
done
echo CONNECT_QA_OTA_PUBLISHED_NOT_PRODUCTION
fi
