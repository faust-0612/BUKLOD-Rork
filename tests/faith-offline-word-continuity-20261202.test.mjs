import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wordPublicationDateKey, wordPublicationWeekStart, nextWordPublicationBoundary, visibleWordOfflineIds } from '../src/lib/buklodWordSchedule.ts';
import { bibleAssignmentChapterTargets, nextBibleChapterTargets } from '../src/lib/buklodBiblePrefetchTargets.ts';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Philippine midnight and month rollover work even in another device timezone', () => {
  const before = new Date('2026-11-30T15:59:59Z');
  const after = new Date('2026-11-30T16:00:00Z');
  assert.equal(wordPublicationDateKey(before), '2026-11-30');
  assert.equal(wordPublicationDateKey(after), '2026-12-01');
  assert.equal(wordPublicationWeekStart(after), '2026-11-30');
  assert.equal(nextWordPublicationBoundary(before), Date.parse('2026-11-30T16:00:02Z'));
  assert.equal(wordPublicationWeekStart(new Date('2026-12-06T15:59:59Z')), '2026-11-30');
  assert.equal(wordPublicationWeekStart(new Date('2026-12-06T16:00:00Z')), '2026-12-07');
});

test('offline Word includes all 13 displayed readings, excludes duplicates and future content', () => {
  const items = Array.from({ length: 20 }, (_, i) => ({
    id: 'nov-' + (i + 11), title: 'Word', bible_passage: null,
    publish_date: '2026-11-' + (i + 11), sort_order: 1,
  }));
  items.push({ id: 'today', title: 'Word', bible_passage: null, publish_date: '2026-12-02', sort_order: 1 });
  items.push({ id: 'duplicate', title: 'Word', bible_passage: null, publish_date: '2026-12-02', sort_order: 2 });
  items.push({ id: 'future', title: 'Word', bible_passage: null, publish_date: '2026-12-03', sort_order: 1 });
  const ids = visibleWordOfflineIds(items, new Date('2026-12-02T00:00:00Z'));
  assert.equal(ids.length, 13);
  assert.equal(ids[0], 'today');
  assert.ok(ids.includes('nov-19'));
  assert.ok(!ids.includes('duplicate') && !ids.includes('future'));
});

test('daily Bible caches every intermediate chapter including a book boundary', () => {
  const books = [{ book_no: 1, chapter_count: 5 }, { book_no: 2, chapter_count: 4 }];
  assert.deepEqual(bibleAssignmentChapterTargets(books, { bookNo: 1, chapterNo: 4 }, { bookNo: 2, chapterNo: 3 }),
    [{ bookNo: 1, chapterNo: 4 }, { bookNo: 1, chapterNo: 5 }, { bookNo: 2, chapterNo: 1 }, { bookNo: 2, chapterNo: 2 }, { bookNo: 2, chapterNo: 3 }]);
  assert.deepEqual(bibleAssignmentChapterTargets([], { bookNo: 1, chapterNo: 4 }, { bookNo: 2, chapterNo: 3 }),
    [{ bookNo: 1, chapterNo: 4 }, { bookNo: 2, chapterNo: 3 }]);
  const long = bibleAssignmentChapterTargets([{ book_no: 19, chapter_count: 150 }], { bookNo: 19, chapterNo: 1 }, { bookNo: 19, chapterNo: 150 });
  assert.equal(long.length, 30);
  assert.deepEqual(long.at(-1), { bookNo: 19, chapterNo: 150 });
  assert.deepEqual(nextBibleChapterTargets(books, 1, 5), [{ bookNo: 2, chapterNo: 1 }, { bookNo: 2, chapterNo: 2 }]);
});

test('December source has unique complete manuscripts and non-destructive seed', () => {
  const entries = JSON.parse(read('content/word/2026-12/december-01-31.json'));
  assert.equal(entries.length, 31);
  assert.equal(new Set(entries.map(x => x.title)).size, 31);
  assert.equal(new Set(entries.map(x => x.reflection_text)).size, 31);
  for (const [i, row] of entries.entries()) {
    assert.equal(row.day, i + 1);
    assert.ok(row.reflection_text.length >= 200);
    for (const field of ['title','bible_passage','key_verse','scripture_text','think_about_it','application_text','prayer_text']) assert.ok(row[field]?.trim());
  }
  const sql = read('content/word/2026-12/seed-december.sql');
  for (const row of entries) assert.ok(sql.includes(JSON.stringify(row)));
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /WHERE NOT EXISTS/);
  assert.doesNotMatch(sql, /(?:DROP TABLE|DELETE FROM|ALTER POLICY|UPDATE public\.devotionals)/i);
});

test('advanced and weekly warmers use server authorization and account-scoped caches only', () => {
  const warm = read('src/lib/buklodFaithOfflineWarmup.ts');
  const parent = read('src/app/(tabs)/learn.tsx');
  const advanced = read('src/components/formation/FormationAdvancedStageCatalog.tsx');
  const weekly = read('src/components/formation/FormationWeeklySection.tsx');
  assert.match(warm, /await canAccessFormationTrackLesson\(id\)/);
  assert.match(warm, /await canAccessFormationLesson\(id\)/);
  assert.match(warm, /mergeLessonAccessWithLegacySequentialLock\(access/);
  assert.match(warm, /isSameSignedInAccount\(userId\)/);
  assert.match(warm, /resolved\?\.allowed !== true/);
  assert.match(parent, /AccountLearningContent key=\{user\?\.id/);
  assert.match(parent, /request !== advancedRequest\.current/);
  assert.match(parent, /if \(!online\) \{ setAdvancedCatalogLoading\(false\); return; \}/);
  assert.match(advanced, /if \(!online\) \{\s*apply\(savedMap\)/);
  assert.match(weekly, /lesson\.access_allowed && \(lesson\.calendar_released \|\| lesson\.approved\)/);
  assert.doesNotMatch(warm, /\.rpc\(\s*['"](?:award_|submit_|complete_)/);
});

test('January extends the original manuscript bank and seed without repeating December', () => {
  const dec = JSON.parse(read('content/word/2026-12/december-01-31.json'));
  const jan = JSON.parse(read('content/word/2027-01/january-01-31.json'));
  assert.equal(jan.length, 31);
  assert.equal(new Set([...dec, ...jan].map(row => row.reflection_text)).size, 62);
  assert.equal(new Set([...dec, ...jan].map(row => row.title)).size, 62);
  const sql = read('content/word/2027-01/seed-january.sql');
  for (const [i, row] of jan.entries()) {
    assert.equal(row.day, i + 1);
    assert.ok(row.reflection_text.length >= 200);
    assert.ok(sql.includes(JSON.stringify(row)));
  }
  assert.match(sql, /make_date\(2027,1,/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.doesNotMatch(sql, /(?:DROP TABLE|DELETE FROM|ALTER POLICY|UPDATE public\.devotionals)/i);
});
