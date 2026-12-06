import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const arena = readFileSync(new URL('../src/app/games/empire-arena.tsx', import.meta.url), 'utf8');
const shell = readFileSync(new URL('../src/components/BuklodNavSafeShell.tsx', import.meta.url), 'utf8');

test('landscape arena menu scrolls and no longer centers unbounded content', () => {
  assert.match(arena, /<ScrollView style={styles\.menuScroll}/);
  assert.match(arena, /compactLandscape && styles\.menuCompact/);
  assert.doesNotMatch(arena, /menu: \{[^\n]*flex: 1[^\n]*justifyContent: 'center'/);
});
test('arena supports bounded pinch, zoom in, zoom out and reset', () => {
  assert.match(arena, /onTouchMove=\{event =>/);
  assert.match(arena, /onPinchZoom\(factor\)/);
  assert.match(arena, /clamp\(z \* factor, 0\.65, 2\.6\)/);
  for (const label of ['Zoom in battlefield', 'Zoom out battlefield', 'Reset battlefield zoom'])
    assert.ok(arena.includes(label), label);
  assert.match(arena, /\) \/ zoom\);/);
});
test('game controls and actors respect short landscape height', () => {
  for (const token of ['styles.topCompact','<ArenaCombatHud', 'hudArea.height',
    'styles.tacticsCompact','styles.minimapCompact','area.height * 0.36'])
    assert.ok(arena.includes(token), token);
});
test('global nav and ads stay outside the immersive Arena on native and web', () => {
  assert.match(shell, /immersiveArena = normalizeBuklodPathname\(pathname\) === '\/games\/empire-arena'/);
  assert.match(shell, /!immersiveIgpat && !immersiveArena \? <BuklodFocusAppAdStrip/);
  assert.match(shell, /const contentBottomInset =\s*immersiveIgpat \|\| immersiveArena \|\| immersiveConversation\s*\? 0\s*:\s*keyboardVisible\s*\? 0/);
  assert.match(shell, /!immersiveIgpat && !immersiveConversation && rawNavOccupied > 0 && !immersiveArena/);
  const webShell = readFileSync(new URL('../src/components/BuklodNavSafeShell.web.tsx', import.meta.url), 'utf8');
  assert.match(webShell, /const pathname = normalizeBuklodPathname\(usePathname\(\)\);\s*if \(pathname === '\/games\/empire-arena'\) \{\s*return <View style=\{styles\.routedContent\}>\{children\}<\/View>;\s*\}/);
  assert.match(webShell, /const content = \([\s\S]*?<BuklodFocusAppAdStrip \/>/);
});
test('Arena exit returns to Kingdom when entered without navigation history', () => {
  assert.match(arena, /function leaveArena\(\) \{\s*if \(router\.canGoBack\(\)\) \{\s*router\.back\(\);\s*return;\s*\}\s*router\.replace\('\/games'\);\s*\}/);
  assert.equal((arena.match(/accessibilityLabel="Back to BUKLOD Kingdom"\s+onPress=\{leaveArena\}/g) ?? []).length, 2);
});
test('practice remains isolated from reward balances and ranked stays gated', () => {
  assert.match(arena, /diamonds: 0, verifiedItems: \[\]/);
  assert.match(arena, /isArenaRankedConfigured\(\)/);
  assert.match(arena, /!isGenesisPreviewBuild\(\)/);
});
