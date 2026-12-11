#!/usr/bin/env bash
# DEV only: launch the existing Play-signed embedded baseline, entirely offline.
# This is not a rollback, release receipt, app rebuild, or network smoke test.
set -euo pipefail

if [ "$#" -ne 1 ]; then
  printf 'Usage: %s /private/path/to/verified-play-build32.apk\n' "$0" >&2
  exit 64
fi

apk="$1"
[[ "$apk" == /* ]]
test -f "$apk"
readonly pkg=org.mzbministry.buklod
readonly sha=3d80acfed9d9b545750093e4895c8f6fa896b5b0645969fe0f2deab9feff3613
readonly cert=5547b2df7ec1ae48f1fd1434a15d64dce1f2e7aa525449ee7da099c88d501a15
test "$(sha256sum <"$apk" | awk '{print $1}')" = "$sha"
test "$(unzip -p "$apk" assets/app.manifest | sha256sum | awk '{print $1}')" = 462e831e2fbe4f0c266e26b7cdda229888e064ed3149699033119e551fb30d62
test "$(unzip -p "$apk" assets/index.android.bundle | sha256sum | awk '{print $1}')" = 3db7c7aabea37f9f2efd53ad592f34f1e2e514c015a57ea3da258ee668d1c89a
sig="$( "${APKSIGNER:?absolute path to Android apksigner}" verify --print-certs --verbose "$apk" )"
grep -qFx 'Verified using v2 scheme (APK Signature Scheme v2): true' <<<"$sig"
grep -qFx 'Verified using v3 scheme (APK Signature Scheme v3): true' <<<"$sig"
grep -qFx 'Verified for SourceStamp: true' <<<"$sig"
grep -qFx 'Number of signers: 1' <<<"$sig"
grep -qFx "Signer #1 certificate SHA-256 digest: $cert" <<<"$sig"

# Deny a host bridge or physical/user device. Use only the disposable emulator
# started inside the DEV workflow's loopback-only namespace with its own ADB.
test -z "${ADB_SERVER_SOCKET:-}"
test -z "${ANDROID_ADB_SERVER_ADDRESS:-}"
test -z "${ANDROID_ADB_SERVER_PORT:-}"
links="$(ip -o link show)"
ipv4="$(ip route show default)"
ipv6="$(ip -6 route show default)"
test "$(awk -F': ' '{print $2}' <<<"$links")" = lo
test -z "$ipv4"
test -z "$ipv6"
test "${ANDROID_SERIAL:-}" = emulator-5582
adb="${ADB:?absolute path to Android adb}"
run_adb() { "$adb" -s emulator-5582 "$@"; }
test "$( "$adb" devices | awk 'NR>1 && NF {print $1, $2}' )" = 'emulator-5582 device'
test "$(run_adb shell getprop ro.kernel.qemu | tr -d '\r')" = 1
test "$(run_adb shell getprop ro.product.cpu.abi | tr -d '\r')" = x86_64
test "$(run_adb shell getprop ro.build.version.sdk | tr -d '\r')" = 35
test "$(run_adb shell getprop sys.boot_completed | tr -d '\r')" = 1
run_adb shell cmd connectivity airplane-mode enable >/dev/null
run_adb shell svc wifi disable
run_adb shell svc data disable
test "$(run_adb shell settings get global airplane_mode_on | tr -d '\r')" = 1
guest_v4="$(run_adb shell ip route show default)"
guest_v6="$(run_adb shell ip -6 route show default)"
test -z "$guest_v4"
test -z "$guest_v6"
if run_adb shell pm path "$pkg" | tr -d '\r' | grep -q '^package:'; then
  printf 'Refusing a device with a pre-existing app package.\n' >&2
  exit 65
fi

run_adb install --no-streaming "$apk" | grep -q '^Success'
installed="$(run_adb shell dumpsys package "$pkg" | tr -d '\r')"
grep -qF 'versionCode=32 ' <<<"$installed"
grep -qE '^ +versionName=2\.0\.6$' <<<"$installed"
run_adb logcat -c -b crash
start="$(run_adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$pkg/.BrowserLauncherActivity" | tr -d '\r')"
grep -qFx 'Status: ok' <<<"$start"
foreground() {
  run_adb shell dumpsys activity activities | grep -E "topResumedActivity=.* $pkg/[^ ]*MainActivity |mResumedActivity:.* $pkg/[^ ]*MainActivity " >/dev/null
}
ready=false
for ((i=0;i<45;i++)); do
  if foreground; then ready=true; break; fi
  sleep 2
done
test "$ready" = true
pid="$(run_adb shell pidof "$pkg" | tr -d '\r')"
[[ "$pid" =~ ^[0-9]+$ ]]
sleep 10
foreground
test "$(run_adb shell pidof "$pkg" | tr -d '\r')" = "$pid"
if run_adb logcat -d -b crash | grep -qF "Process: $pkg,"; then
  printf 'App crash recorded; baseline smoke failed.\n' >&2
  exit 66
fi
printf '%s\n' 'GENESIS_PLAY32_OFFLINE_BASELINE_SMOKE_PASS' 'OTA_RECOVERY_TESTED=false' 'PRODUCTION_ACCESSED=false'
