import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('learning directory remounts by account and fences stale requests', () => {
  const page = read('src/app/(tabs)/learn.tsx');
  assert.match(page, /AccountLearningContent key=\{user\?\.id/);
  assert.match(page, /request !== catalogRequest\.current/);
  assert.match(page, /request !== advancedRequest\.current/);
  assert.match(page, /isSameSignedInAccount\(user\.id\)/);
  assert.match(page, /formation-advanced-catalog-v1/);
});

test('advanced role access is scoped to the signed-in account and cannot warm from a saved grant alone', () => {
  const catalog = read('src/components/formation/FormationAdvancedStageCatalog.tsx');
  const warm = read('src/lib/buklodFaithOfflineWarmup.ts');
  assert.match(catalog, /accessOwner === accountId/);
  assert.match(catalog, /userId: accountId/);
  assert.match(catalog, /await isSameSignedInAccount\(accountId\)/);
  assert.match(warm, /const access = await canAccessFormationTrackLesson\(id\)/);
  assert.match(warm, /access\.allowed !== true/);
  assert.match(warm, /const grant = await canAccessFormationTrackLesson\(row\.track_lesson_id\)/);
  assert.match(warm, /const access = await canAccessFormationLesson\(id\)/);
  assert.match(warm, /resolved\?\.allowed !== true/);
  assert.match(warm, /removeOfflineCache\(cacheKey, userId\)/);
});
