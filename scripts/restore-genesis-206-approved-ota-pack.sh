#!/usr/bin/env bash
# Reproduce the exact previously approved bytes. No new pack approval,
# CDN authorization workaround, credential disclosure or backend mutations.
set -Eeuo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
root="$PWD"
base=4fc59d467716bb78bdc6f95950bfebcd1cc01f58
sha=77059dc8169a078c857356f7b706aa22a3b488a6693ffbce64855b080ef42065
bytes=44115662
target="$root/assets/season2/genesis/ota/empire-arena.zip"
manifest="$root/src/features/season2/genesis/godotPackManifest.generated.ts"
git merge-base --is-ancestor "$base" HEAD
cmp -s "$manifest" <(git show "$base:src/features/season2/genesis/godotPackManifest.generated.ts")
grep -Fq "$sha" "$manifest"
grep -Fq "bytes: $bytes," "$manifest"
verify() {
  test "$(stat -c %s "$1")" = "$bytes" || { echo 'Approved pack size mismatch' >&2; return 1; }
  printf '%s  %s\n' "$sha" "$1" | sha256sum -c -
}
if [ -f "$target" ]; then
  verify "$target"
  echo 'GENESIS_APPROVED_PACK_PRESENT'
  exit 0
fi
test ! -e "$target" && test ! -L "$target"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/buklod-approved-pack.XXXXXXXX")"
# Only clean our own temporary worktree; never touch the main checkout.
cleanup() {
  git -C "$root" worktree remove --force "$tmp/source" >/dev/null 2>&1 || true
  rm -rf -- "$tmp"
}
trap cleanup EXIT
echo "Restoring from immutable source $base using $(node --version)"
git worktree add --detach "$tmp/source" "$base"
(
  cd "$tmp/source"
  export BUKLOD_GENESIS_PREMIUM_3D=true
  export BUKLOD_GENESIS_PRIVATE_ASSETS=false BUKLOD_GENESIS_PRIVATE_FX=false
  export LC_ALL=C.UTF-8 TZ=UTC
  # Original reviewed importer checks Git blob SHA, byte size, format, rigs
  # and provenance for all 22 CC0 models. No arbitrary asset URLs.
  timeout 4m node scripts/genesis-import-verified-3d.mjs
  timeout 2m node scripts/build-empire-godot-pack.mjs --out="$tmp/approved.zip"
)
verify "$tmp/approved.zip" || { echo 'GENESIS_APPROVED_PACK_RECOVERY_BLOCKED: reconstructed bytes differ; manifest will not be changed' >&2; exit 2; }
mkdir -p "$(dirname "$target")"
# Stage and verify in destination filesystem before atomic installation.
pending="$(mktemp "$(dirname "$target")/.approved-pack.XXXXXXXX")"
trap 'rm -f -- "$pending"; cleanup' EXIT
cp -- "$tmp/approved.zip" "$pending"
verify "$pending"
test ! -e "$target" && test ! -L "$target"
mv -n -- "$pending" "$target"
verify "$target"
git diff --quiet && git diff --cached --quiet
echo "GENESIS_APPROVED_PACK_RESTORED bytes=$bytes sha256=$sha"
