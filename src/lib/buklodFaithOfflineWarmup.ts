/**
 * BUKLOD reading content is available after a successful authorized online visit.
 * Prefetch runs with bounded concurrency; offline reads never grant points or
 * bypass the server's authoritative publication/access checks.
 */
import { supabase } from '@/lib/supabase';
import { canAccessFormationLesson, canAccessFormationTrackLesson, loadFormationTrackLesson } from '@/lib/buklodFormationProgress';
import { mergeLessonAccessWithLegacySequentialLock } from '@/lib/formationPacing';
import { getOfflineCache, removeOfflineCache, setOfflineCache } from '@/lib/offlineCache';
import { wordPublicationDateKey } from '@/lib/buklodWordSchedule';
import { bibleAssignmentChapterTargets, nextBibleChapterTargets, type BibleBookForPrefetch } from '@/lib/buklodBiblePrefetchTargets';

const DAY = 24 * 60 * 60 * 1000;
const FRESH = 6 * 60 * 60 * 1000;
const activeWarmups = new Set<string>();

export async function isSameSignedInAccount(userId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    // getSession reads locally persisted authentication; never retain content
    // under a previous account after a sign-out or mid-download account switch.
    const { data, error } = await supabase.auth.getSession();
    return !error && data.session?.user?.id === userId;
  } catch {
    return false;
  }
}

export type OfflineBibleDay = {
  readingDate: string;
  fallback: { bookNo: number; chapterNo: number } | null;
};

function positiveInteger(value: unknown): number {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

async function runBounded<T>(
  items: T[],
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  await Promise.all([0, 1].map(async () => {
    while (next < items.length) {
      const item = items[next++];
      try {
        await worker(item);
      } catch {
        // A single missing or restricted reading must not block the rest.
      }
    }
  }));
}

export async function warmPublishedWordsOffline(
  userId: string,
  publishedIds: string[],
): Promise<void> {
  if (!userId || !await isSameSignedInAccount(userId)) return;
  const key = 'words:' + userId;
  if (activeWarmups.has(key)) return;
  activeWarmups.add(key);
  try {
    await runBounded([...new Set(publishedIds.filter(Boolean))].slice(0, 13), async id => {
      const cacheKey = 'word-full:' + id;
      const cached = await getOfflineCache<any>(cacheKey, {
        userId, allowStale: true,
      });
      if (cached?.data?.id === id && Date.now() - cached.storedAt < FRESH) return;
      const { data, error } = await supabase.from('devotionals')
        .select('*').eq('id', id).eq('is_published', true)
        .lte('publish_date', wordPublicationDateKey(new Date())).single();
      if (error || !data || !await isSameSignedInAccount(userId)) return;
      await setOfflineCache(cacheKey, data, { userId, ttlMs: 30 * DAY });
    });
  } finally {
    activeWarmups.delete(key);
  }
}

export async function warmBibleWeekOffline(
  userId: string,
  days: OfflineBibleDay[],
  chapterLimit = 12,
  current: () => boolean = () => true,
): Promise<void> {
  if (!userId || !days.length || !await isSameSignedInAccount(userId)) return;
  const key = 'bible:' + userId + ':' + days[0]?.readingDate;
  if (activeWarmups.has(key)) return;
  activeWarmups.add(key);
  try {
    const existing = await getOfflineCache<any>('bible-bootstrap-v1', {
      userId, allowStale: true,
    });
    // Bootstrap metadata so an offline entry does not require first opening My Bible.
    const bootstrapFresh = Array.isArray(existing?.data?.translations) &&
      existing.data.translations.length > 0 &&
      Date.now() - existing.storedAt < FRESH;
    let preferred = String(existing?.data?.preferred ?? 'ASD').toUpperCase();
    let recent = existing?.data?.recent ?? null;
    if (!bootstrapFresh) {
      const [translationsResult, preferenceResult, recentResult] = await Promise.allSettled([
        (supabase as any).rpc('get_available_bible_translations'),
        (supabase as any).rpc('get_my_preferred_bible_version'),
        (supabase as any).rpc('get_my_recent_bible_reading', { p_limit: 1 }),
      ]);
      const settledData = (result: PromiseSettledResult<any>) =>
        result.status === 'fulfilled' && !result.value?.error
          ? result.value?.data : null;
      const translations = settledData(translationsResult);
      preferred = String(settledData(preferenceResult) ?? preferred).toUpperCase();
      const recentRows = settledData(recentResult);
      recent = Array.isArray(recentRows) ? recentRows[0] ?? null : recent;
      if (!await isSameSignedInAccount(userId)) return;
      if (Array.isArray(translations) && translations.length &&
          settledData(preferenceResult) != null && Array.isArray(recentRows)) {
        await setOfflineCache('bible-bootstrap-v1', {
          translations, preferred, recent,
        }, { userId, ttlMs: 60 * DAY });
      }
    }
    if (!await isSameSignedInAccount(userId)) return;
    // Match the Bible Reader's translation preference order.
    const recentTranslation = String(recent?.translation_code ?? '').toUpperCase();
    const translation = recentTranslation || preferred || 'ASD';
    const booksKey = 'bible-books-v1:' + translation;
    const cachedBooks = await getOfflineCache<any[]>(booksKey, {
      userId, allowStale: true,
    });
    let availableBooks: BibleBookForPrefetch[] = cachedBooks?.data ?? [];
    if (!current()) return;
    if (!cachedBooks?.data?.length || Date.now() - cachedBooks.storedAt > 7 * DAY) {
      try {
        const { data, error } = await (supabase as any).rpc(
          'get_bible_books', { p_translation_code: translation });
        if (!error && Array.isArray(data) && data.length &&
            await isSameSignedInAccount(userId)) {
          availableBooks = data as BibleBookForPrefetch[];
          await setOfflineCache(booksKey, data, { userId, ttlMs: 60 * DAY });
        }
      } catch {
        // Previously saved chapters remain readable without book refresh.
      }
    }

    let remaining = Math.min(12, Math.max(0, chapterLimit));
    await runBounded(days.slice(0, 7), async day => {
      if (!current()) return;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day.readingDate) ||
          !await isSameSignedInAccount(userId)) return;
      const planKey = 'bible-daily-plan:' + day.readingDate;
      const savedPlan = await getOfflineCache<any>(planKey, {
        userId, allowStale: true,
      });
      let plan: any = null;
      if (savedPlan?.data?.endBookNo &&
          Date.now() - savedPlan.storedAt < FRESH) {
        plan = {
          start_book_no: savedPlan.data.bookNo,
          start_chapter: savedPlan.data.chapterNo,
          end_book_no: savedPlan.data.endBookNo,
          end_chapter: savedPlan.data.endChapterNo,
        };
      } else {
        try {
          const { data, error } = await (supabase as any).rpc(
            'get_automatic_bible_reading_for_cluster',
            { p_reading_date: day.readingDate },
          );
          if (!error) plan = Array.isArray(data) ? data[0] ?? null : data;
        } catch {
          // Fall back only to the server-provided assignment reference.
        }
      }

      const start = {
        bookNo: positiveInteger(plan?.start_book_no) || day.fallback?.bookNo || 0,
        chapterNo: positiveInteger(plan?.start_chapter) || day.fallback?.chapterNo || 0,
      };
      if (!start.bookNo || !start.chapterNo ||
          !await isSameSignedInAccount(userId)) return;
      const end = {
        bookNo: positiveInteger(plan?.end_book_no) || start.bookNo,
        chapterNo: positiveInteger(plan?.end_chapter) || start.chapterNo,
      };
      await setOfflineCache(planKey, {
        bookNo: start.bookNo, chapterNo: start.chapterNo,
        endBookNo: end.bookNo, endChapterNo: end.chapterNo,
      }, { userId, ttlMs: 35 * DAY });

      const targets = bibleAssignmentChapterTargets(availableBooks, start, end);
      for (const target of targets) {
        if (!current() || !remaining || !await isSameSignedInAccount(userId)) return;
        const chapterKey = 'bible-chapter-v1:' + translation + ':' +
          target.bookNo + ':' + target.chapterNo;
        const old = await getOfflineCache<any[]>(chapterKey, {
          userId, allowStale: true,
        });
        if (old?.data?.length && Date.now() - old.storedAt < 18 * 60 * 60 * 1000) {
          continue;
        }
        if (!current() || remaining <= 0) break;
        remaining--;
        const { data, error } = await (supabase as any).rpc('get_bible_chapter', {
          p_translation_code: translation,
          p_book_no: target.bookNo,
          p_chapter_no: target.chapterNo,
        });
        if (!error && Array.isArray(data) && data.length &&
            await isSameSignedInAccount(userId)) {
          await setOfflineCache(chapterKey, data, { userId, ttlMs: 90 * DAY });
        }
      }
    });
  } finally {
    activeWarmups.delete(key);
  }
}

/**
 * Prefetch the next two chapters when a user opens My Bible online.
 * Never opens a reading session or awards points for background downloads.
 */
export async function warmNextBibleChaptersOffline(input: {
  userId: string;
  translation: string;
  bookNo: number;
  chapterNo: number;
  books: BibleBookForPrefetch[];
}): Promise<void> {
  const { userId, translation, bookNo, chapterNo, books } = input;
  if (!userId || !translation || !await isSameSignedInAccount(userId)) return;
  const targets = nextBibleChapterTargets(books, bookNo, chapterNo, 2);
  if (!targets.length) return;
  const key = 'ahead:' + userId + ':' + translation + ':' + bookNo + ':' + chapterNo;
  if (activeWarmups.has(key)) return;
  activeWarmups.add(key);
  try {
    // Sequential download keeps the manual reader responsive on weak networks.
    for (const target of targets) {
      if (!await isSameSignedInAccount(userId)) return;
      const cacheKey = 'bible-chapter-v1:' + translation + ':' +
        target.bookNo + ':' + target.chapterNo;
      const saved = await getOfflineCache<any[]>(cacheKey, { userId, allowStale: true });
      if (saved?.data?.length && Date.now() - saved.storedAt < 18 * 60 * 60 * 1000) continue;
      try {
        const { data, error } = await (supabase as any).rpc('get_bible_chapter', {
          p_translation_code: translation,
          p_book_no: target.bookNo,
          p_chapter_no: target.chapterNo,
        });
        if (error || !Array.isArray(data) || !data.length ||
            !await isSameSignedInAccount(userId)) continue;
        await setOfflineCache(cacheKey, data, { userId, ttlMs: 90 * DAY });
      } catch {
        // Best effort. Existing saved chapters remain available.
      }
    }
  } finally {
    activeWarmups.delete(key);
  }
}

/**
 * Download only lesson rows confirmed accessible by an authoritative online
 * access/release check. No content is fetched via unguarded catalog URLs.
 */
export async function warmAuthorizedLessonsOffline(input: {
  userId: string;
  track: { id: string } | null;
  lessons: Array<{ id: string; track_id?: string | null; [key: string]: unknown }>;
  allowedIds: string[];
  deniedIds: string[];
}): Promise<void> {
  const { userId, track, lessons, allowedIds, deniedIds } = input;
  if (!userId || !track?.id || !await isSameSignedInAccount(userId)) return;
  const key = 'lessons:' + userId + ':' + track.id;
  if (activeWarmups.has(key)) return;
  activeWarmups.add(key);
  try {
    await runBounded([...new Set(deniedIds.filter(Boolean))], async id => {
      if (!await isSameSignedInAccount(userId)) return;
      await removeOfflineCache('lesson-reading-v1:' + id, userId);
    });
    const granted = new Set(allowedIds);
    const selected = lessons.filter(row =>
      granted.has(row.id) && row.track_id === track.id);
    await runBounded(selected, async lesson => {
      if (!await isSameSignedInAccount(userId)) return;
      const cacheKey = 'lesson-reading-v1:' + lesson.id;
      const saved = await getOfflineCache<any>(cacheKey, {
        userId, allowStale: true,
      });
      if (saved?.data?.lesson?.id === lesson.id &&
          Date.now() - saved.storedAt < FRESH) return;
      if (!await isSameSignedInAccount(userId)) return;
      await setOfflineCache(cacheKey, {
        lesson,
        track,
        questions: saved?.data?.questions ?? [],
        formationStatus: saved?.data?.formationStatus ?? null,
        formationLesson: null,
      }, { userId, ttlMs: 30 * DAY });
    });
  } finally {
    activeWarmups.delete(key);
  }
}

/** Warm role/mission-only lesson routes, using the same server authorization
 * and account-scoped reading envelope as the existing lesson detail. */
export async function warmFormationTrackLessonsOffline(
  userId: string, trackLessonIds: string[],
): Promise<void> {
  if (!userId || !await isSameSignedInAccount(userId)) return;
  await runBounded([...new Set(trackLessonIds.filter(Boolean))].slice(0, 4), async id => {
    const key = 'track-lesson:' + userId + ':' + id;
    if (activeWarmups.has(key)) return;
    activeWarmups.add(key);
    try {
      if (!await isSameSignedInAccount(userId)) return;
      const access = await canAccessFormationTrackLesson(id);
      if (!await isSameSignedInAccount(userId)) return;
      const cacheKey = 'lesson-reading-v1:' + id;
      if (!access || access.allowed !== true) {
        if (access?.allowed === false) await removeOfflineCache(cacheKey, userId);
        return;
      }
      const saved = await getOfflineCache<any>(cacheKey, { userId, allowStale: true });
      if (saved?.data?.lesson?.id === id && saved.data.formationLesson &&
          Date.now() - saved.storedAt < FRESH) return;
      const payload = await loadFormationTrackLesson(id);
      if (!payload || !await isSameSignedInAccount(userId)) return;
      const body = payload.lesson_content;
      const reading = body && typeof body === 'object'
        ? String((body as Record<string, unknown>).core_teaching ??
          (body as Record<string, unknown>).content ?? JSON.stringify(body, null, 2))
        : String(body ?? '');
      if (!reading.trim()) return;
      await setOfflineCache(cacheKey, {
        lesson: { id, title: payload.title ?? 'Formation Lesson', content: reading },
        track: { stage_code: payload.stage_code, title: payload.role_track_title_en ?? 'Formation' },
        formationLesson: payload, formationStatus: null, questions: [],
      }, { userId, ttlMs: 30 * DAY });
    } finally {
      activeWarmups.delete(key);
    }
  });
}

/** Legacy-linked advanced lessons use the legacy route and its exact access
 * guard; a role-track grant alone is not sufficient for that route. */
export async function warmFormationLinkedLessonsOffline(
  userId: string, candidates: Array<{ track_lesson_id: string; learning_lesson_id: string | null }>,
): Promise<void> {
  if (!userId || !await isSameSignedInAccount(userId)) return;
  const unique = [...new Map(candidates.filter(row => row.track_lesson_id && row.learning_lesson_id)
    .map(row => [row.learning_lesson_id, row])).values()];
  await runBounded(unique.slice(0, 3), async row => {
    const id = row.learning_lesson_id!;
    const key = 'linked-lesson:' + userId + ':' + id;
    if (activeWarmups.has(key)) return;
    activeWarmups.add(key);
    try {
      if (!await isSameSignedInAccount(userId)) return;
      const grant = await canAccessFormationTrackLesson(row.track_lesson_id);
      if (grant?.allowed !== true || !await isSameSignedInAccount(userId)) return;
      const access = await canAccessFormationLesson(id);
      if (!await isSameSignedInAccount(userId)) return;
      const cacheKey = 'lesson-reading-v1:' + id;
      if (access?.allowed !== true) {
        if (access?.allowed === false) await removeOfflineCache(cacheKey, userId);
        return;
      }
      const saved = await getOfflineCache<any>(cacheKey, { userId, allowStale: true });
      // Explicitly re-check authorization even if a fresh cache exists.
      const { data: lesson, error } = await supabase.from('learning_lessons').select('*').eq('id', id).single();
      if (error || !lesson?.track_id || !await isSameSignedInAccount(userId)) return;
      const { data: track, error: trackError } = await supabase.from('learning_tracks')
        .select('id,title,formation_program,stage_code,status').eq('id', lesson.track_id).single();
      if (trackError || !track || !await isSameSignedInAccount(userId)) return;
      let formationStatus: any = null;
      if (track.formation_program === 'ccp' || track.formation_program === 'discipleship') {
        const [status, order] = await Promise.all([
          supabase.rpc('get_my_formation_track_lesson_status', { p_track_id: lesson.track_id }),
          supabase.from('learning_lessons').select('id,lesson_number').eq('track_id', lesson.track_id).order('lesson_number'),
        ]);
        if (status.error || order.error || !Array.isArray(status.data) || !Array.isArray(order.data) ||
            !order.data.some(item => item.id === id) || !await isSameSignedInAccount(userId)) return;
        const statuses = status.data as any[];
        const resolved = mergeLessonAccessWithLegacySequentialLock(access, {
          engineEnabled: true, isFormation: true, lessonId: id, stageCode: track.stage_code,
          lessons: order.data.map(item => ({ id: item.id, lesson_number: Number(item.lesson_number) })),
          statusByLessonId: new Map(statuses.map(item => [item.lesson_id, item])),
        });
        if (resolved?.allowed !== true) {
          await removeOfflineCache(cacheKey, userId);
          return;
        }
        formationStatus = statuses.find(item => item.lesson_id === id) ?? null;
      }
      if (!await isSameSignedInAccount(userId)) return;
      await setOfflineCache(cacheKey, { lesson, track, formationStatus,
        questions: saved?.data?.questions ?? [], formationLesson: null,
      }, { userId, ttlMs: 30 * DAY });
    } finally {
      activeWarmups.delete(key);
    }
  });
}
