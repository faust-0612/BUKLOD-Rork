#!/usr/bin/env bash
# Source checks only; no EAS, cloud writes or APK. Asset completeness separately reported.
set -Eeuo pipefail
cd "$(git rev-parse --show-toplevel)"
RC="${1:?Exact candidate SHA required}"
test "$(git rev-parse HEAD)" = "$RC"
git diff --quiet && git diff --cached --quiet
python3 tests/test_genesis_living_world_atlas.py
python3 scripts/genesis-living-world-promote.py --verify
node --experimental-strip-types --test tests/genesis-living-world-20261129.test.mjs tests/genesis-main-home-no-empire-20261124.test.mjs tests/genesis-navigation-auth-kingdom-retirement-20261124.test.mjs tests/genesis-premium-visual-assets-20261129.test.mjs tests/genesis-asset-wall-navigation-faith-reward-20261129.test.mjs tests/genesis-startup-center-ota-safe-20261120.test.mjs tests/genesis-modern-dashboard-20261129.test.mjs tests/genesis-home-action-cards-20261129.test.mjs tests/protected-feature-lock.test.mjs tests/buklod-ads-appwide-permanent-lock-20261111.test.mjs tests/ad-dashboard-focus-performance-20261116.test.mjs tests/ptt-media-audio-mixing-20261111.test.mjs
npm run genesis:theme:gate
test -x node_modules/.bin/tsc
env NODE_OPTIONS=--max-old-space-size=4096 node_modules/.bin/tsc --noEmit
echo 'GENESIS_LIVING_WORLD_SOURCE_QA_PASS (NOT full asset/device/OTA approval)'
python3 scripts/genesis-living-world-promote.py --verify && node scripts/verify-genesis-arena-village-assets.mjs
echo 'GENESIS_LIVING_WORLD_AVAILABLE_ASSET_GATE_PASS (NOT OTA approval)'
