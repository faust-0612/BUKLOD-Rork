import { supabase } from '@/lib/supabase';
import { getOfflineCache, offlineReadOnce, removeOfflineCache, setOfflineCache, accessRevoked } from '@/lib/offlineCache';
import { warmCommunityWall } from '@/lib/communityWallWarmup';
import { classifyNetworkQuality } from '@/lib/buklodNetworkQuality';
import { isSameSignedInAccount, warmBibleWeekOffline, warmPublishedWordsOffline } from '@/lib/buklodFaithOfflineWarmup';
import { wordPublicationDateKey } from '@/lib/buklodWordSchedule';
import { warmMentoringOffline } from '@/lib/mentoringOffline';
import { saliksikDetail } from '@/lib/saliksikClient';
import { isBuklodClassroomApp } from '@/lib/buklodAppTarget';
import { prepareOfflineContent, type OfflinePreparation, type OfflineCheckpoint } from '@/lib/genesisOfflineBudget';

const HOUR = 3600000;
const delay = () => new Promise<void>(resolve => setTimeout(resolve, 400));
const recent = async (userId: string, key: string) => {
  const hit = await getOfflineCache<any>(key, { userId });
  return hit != null && hit.data != null && (!Array.isArray(hit.data) || hit.data.length > 0);
};

export async function prepareGenesisOffline(owner: string, cluster: string | null, faith: boolean, valid: () => boolean) {
  const current = () => valid() && classifyNetworkQuality() === 'normal';
  if (!owner || !current() || !await isSameSignedInAccount(owner)) return;
  const day = wordPublicationDateKey(new Date());
  const checkpoint = 'prepare-v1:' + (cluster ?? 'personal') + ':' + day;
  const jobs: OfflinePreparation[] = [];
  const task = (name: string, key: string, requests: number, prepare: () => Promise<boolean>) => {
    jobs.push({ name, requests, ready: () => recent(owner, key), prepare });
  };
  async function fetchModel(key: string, fetcher: () => Promise<any>, ttlMs = 6 * HOUR) {
    return offlineReadOnce(owner, key, async () => {
      const saved = await getOfflineCache<any>(key, { userId: owner });
      if (saved && Date.now() - saved.storedAt < Math.min(ttlMs, HOUR)) return saved.data;
      if (!current() || !await isSameSignedInAccount(owner)) return null;
      try {
        const data = await fetcher();
        if (!current() || !await isSameSignedInAccount(owner) || data == null) return null;
        const fresh = await getOfflineCache<any>(key, { userId: owner });
        if (fresh && fresh.storedAt > (saved?.storedAt ?? 0)) return fresh.data;
        await setOfflineCache(key, data, { userId: owner, ttlMs });
        return data;
      } catch (error) {
        if (accessRevoked(error)) await removeOfflineCache(key, owner);
        throw error;
      }
    });
  }
  const rpc = async (name: string, args: Record<string,unknown> = {}, limit = 20) => {
    const { data, error } = await (supabase as any).rpc(name, args).limit(limit);
    if (error) throw error;
    return data;
  };
  if (isBuklodClassroomApp()) {
    task('Classroom', 'classroom-student-list:v1', 1, async () => {
      const rows = await fetchModel('classroom-student-list:v1', async () =>
        (await rpc('buklod_classroom_my_classes_v1', {}, 40)).filter((r: any) => r.role_key === 'STUDENT'), HOUR);
      return !!rows?.length;
    });
  } else {
    task('Wall', 'wall-public-pages:v2', 1, () => warmCommunityWall(owner));
    task('Connect', 'connect-hub:public', 3, async () => {
      const model = await fetchModel('connect-hub:public', async () => {
        const personal = await rpc('buklod_connect_personal_threads');
        if (!current()) return null;
        const rooms = await rpc('buklod_connect_community_rooms');
        if (!current()) return null;
        const requests = await rpc('buklod_connect_message_requests_v1');
        if (![personal,rooms,requests].every(Array.isArray)) return null;
        return { personal, rooms, requestThreadIds: requests.map((r:any) => r.thread_id).filter(Boolean) };
      }, HOUR);
      return !!(model?.personal?.length || model?.rooms?.length);
    });
    if (cluster && faith) {
      task('Mentoring', 'mentoring-context-v1:' + cluster, 3, () => warmMentoringOffline(owner, cluster));
      if (process.env.EXPO_PUBLIC_SALIKSIK_ENABLED === 'true') {
        const list = 'saliksik-catalog:' + cluster;
        task('SALIKSIK', list, 2, async () => {
          const catalog = await fetchModel(list, () => rpc('saliksik_offline_catalog_v1', { p_scope_id: cluster }, 18), HOUR);
          const first = catalog?.find((row: any) => row.id && row.tier !== 'master' && !row.completed);
          if (first && current()) await fetchModel('saliksik-study:' + cluster + ':' + first.id,
            () => saliksikDetail(cluster, first.id), HOUR);
          return !!catalog?.length;
        });
      }
    }
    if (faith) {
      task('Word', 'word-published-v1', 2, async () => {
        const words = await fetchModel('word-published-v1', async () => {
          const { data, error } = await supabase.from('devotionals')
            .select('id,title,bible_passage,publish_date,sort_order')
            .eq('is_published', true).lte('publish_date', day)
            .order('publish_date', { ascending: false }).order('sort_order').order('id').limit(40);
          if (error) throw error;
          return data;
        });
        if (!words?.[0]?.id || !current()) return false;
        await warmPublishedWordsOffline(owner, [words[0].id]);
        return recent(owner, 'word-full:' + words[0].id);
      });
      task('Bible', 'bible-daily-plan:' + day, 7, async () => {
        await warmBibleWeekOffline(owner, [{ readingDate: day, fallback: null }], 2, current);
        return recent(owner, 'bible-bootstrap-v1');
      });
      task('ABAKA', 'faith-abc-progress:v1', 1, async () =>
        !!await fetchModel('faith-abc-progress:v1', () => rpc('get_my_abc_growth_progress_v1', {}, 120), HOUR));
      task('Lessons', 'formation-learning-catalog-v1', 3, async () => {
        return !!await fetchModel('formation-learning-catalog-v1', async () => {
          const stages = await rpc('get_buklod_stage_progress', { p_user_id: owner }, 16);
          if (!current()) return null;
          const tracks = await supabase.from('learning_tracks')
            .select('id,title,description,formation_program,stage_code,buklod_component_code,is_required,status')
            .eq('status', 'published').order('stage_code').order('title').limit(24);
          if (tracks.error) throw tracks.error;
          if (!current()) return null;
          const enrollments = await supabase.from('track_enrollments')
            .select('id,track_id,status,completed_at').eq('user_id', owner).limit(24);
          if (enrollments.error) throw enrollments.error;
          return { stages, tracks: tracks.data, enrollments: enrollments.data };
        });
      });
    }
  }
  const prior = await getOfflineCache<OfflineCheckpoint>(checkpoint, { userId: owner });
  return prepareOfflineContent(jobs, prior?.data ?? null, current, async value => {
    if (current() && await isSameSignedInAccount(owner))
      await setOfflineCache(checkpoint, value, { userId: owner, ttlMs: 6 * HOUR });
  }, delay);
}
