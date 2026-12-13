import { originalAbakaEvidence, originalAbakaAnswerKey } from '@/lib/buklodAbakaEvidence';
import React, {
  useCallback,
  useEffect,
  useRef,
} from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { SCALE_LIMITS } from '@/lib/performanceScale';
import { useBuklodOfflineSync } from '@/providers/BuklodOfflineSyncProvider';
import { useNetwork } from '@/providers/NetworkProvider';
import { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';
import { removeOfflineCache } from '@/lib/offlineCache';
import { WORD_OUTBOX_KIND, readWordOutboxAnswers } from '@/lib/wordReflectionOutbox';
import { CLASSWORK_OUTBOX_KIND,loadClassworkDraft } from '@/lib/classworkTextOutbox';
import {
  AUTO_SYNC_ACTIONS_PER_QUEUE,
  buklodReconnectDelayMs,
} from '@/lib/buklodReconnectPacing';
import {
  OfflineQueueDeferredError,
  OfflineQueuePermanentError,
  registerOfflineQueueHandler,
  subscribeOfflineQueue,
} from '@/lib/offlineSyncQueue';

const MIN_SYNC_GAP_MS = 5_000;

/*
 * BUKLOD_OFFLINE_RUNTIME_R1
 *
 * This is the single normal auto-sync entry point. NetworkProvider owns
 * connectivity + the generic queue; BuklodOfflineSyncProvider owns feature
 * pending actions. The coordinator wakes both sequentially only after usable
 * internet is confirmed, avoiding reconnect request bursts.
 */
export default function BuklodSyncCoordinator() {
  const { user } = useAuth();
  const {
    online,
    refreshNetwork,
    syncNow,
  } = useNetwork();
  const {
    flushNow,
  } = useBuklodOfflineSync();

  const onlineRef = useRef(online);
  const runningRef = useRef(false);
  const lastRunRef = useRef(0);
  const scheduledSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  onlineRef.current = online;

  useEffect(() => {
    // ABAKA completion is replayed with the original account. The
    // database uniquely constrains (user_id, lesson_id/source_key), so a
    // lost acknowledgement or interrupted retry cannot grant points twice.
    return registerOfflineQueueHandler('faith_abc_completion_v1', async item => {
      if (!user?.id || item.userId !== user.id) {
        throw new OfflineQueueDeferredError();
      }
      const lessonId = String(
        (item.payload as { lessonId?: unknown } | null)?.lessonId ?? ''
      ).trim();
      if (!/^(prelim-0[12]|lesson-(0[1-9]|1[0-9]|2[0-6]))$/.test(lessonId)) {
        throw new OfflineQueuePermanentError('Invalid ABC lesson.');
      }

      const { data: { user: verified }, error: authError } =
        await supabase.auth.getUser();
      if (authError || verified?.id !== item.userId) {
        throw new OfflineQueueDeferredError();
      }
      let draft: unknown = {};
      try {
        const raw=await AsyncStorage.getItem(originalAbakaAnswerKey(lessonId,item.userId!));
        if(raw)draft=JSON.parse(raw);
      } catch { /* Preserve queue; a missing draft requires member input. */ }
      const { data,error } = await (supabase as any).rpc(
        'complete_my_abc_growth_lesson_v2',
        { p_expected_user:item.userId,p_lesson_id:lessonId,p_answers:originalAbakaEvidence(lessonId,draft) }
      );
      if(error){
        if(['PGRST202','42883','42501','22023'].includes(error.code))throw new OfflineQueueDeferredError('Open ABAKA and complete the saved answers; waiting for server verification.');
        throw error;
      }
      if(data?.completed!==true)throw new OfflineQueueDeferredError('Waiting for confirmed ABAKA completion.');

      // Only a server-confirmed completion advances local state.
      const key = `buklod.faith.abc.completed.v1.${item.userId}`;
      let completed: Record<string, boolean> = {};
      try {
        const raw = await AsyncStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            completed = parsed;
          }
        }
      } catch {
        // A malformed cache must not lose a confirmed completion.
      }
      completed[lessonId] = true;
      await AsyncStorage.setItem(key, JSON.stringify(completed));
      await removeOfflineCache('faith-abc-progress:v1', item.userId)
        .catch(() => undefined);
      return { serverAcknowledged: true as const };
    });
  }, [user?.id]);

  useEffect(() => {
    return registerOfflineQueueHandler('children_story_completion_v1',async item=>{
      if(!user?.id||item.userId!==user.id)throw new OfflineQueueDeferredError();
      const p=item.payload as {storyId?:unknown;version?:unknown;source?:unknown;answers?:unknown}|null;
      if(typeof p?.storyId!=='string'||!/^[a-z0-9-]{3,70}$/.test(p.storyId)||
        typeof p.version!=='number'||!Number.isSafeInteger(p.version)||p.version<1||
        (p.source!=='bundled'&&p.source!=='published')||!Array.isArray(p.answers)||
        p.answers.length<1||p.answers.length>20||p.answers.some((v:unknown)=>v!==0&&v!==1&&v!==2)){
        throw new OfflineQueuePermanentError('Invalid story assessment.');
      }
      const {data:{user:verified},error:authError}=await supabase.auth.getUser();
      if(authError||verified?.id!==item.userId)throw new OfflineQueueDeferredError();
      const {data,error}=await (supabase as any).rpc('complete_my_children_story_v1',{
        p_expected_user:item.userId,p_story_id:p.storyId,p_version:p.version,p_source:p.source,p_answers:p.answers
      });
      if(error){
        if(error.code==='PGRST202'||error.code==='42883'||error.code==='42501')throw new OfflineQueueDeferredError();
        if(error.code==='22023')throw new OfflineQueuePermanentError(String(error.message));
        throw error;
      }
      if(data?.recorded!==true)throw new Error('Story completion was not confirmed.');
      return { serverAcknowledged: true as const };
    });
  },[user?.id]);

  useEffect(()=>registerOfflineQueueHandler(WORD_OUTBOX_KIND,async item=>{
    if(!user?.id||item.userId!==user.id)throw new OfflineQueueDeferredError();
    const id=(item.payload as {devotionalId?:unknown}|null)?.devotionalId;
    if(typeof id!=='string'||id!==item.dedupeKey)throw new OfflineQueuePermanentError('Invalid Word reference.');
    const answers=await readWordOutboxAnswers(user.id,id);
    if(!answers)throw new OfflineQueueDeferredError('Secure Word answers unavailable.');
    const {data,error}=await (supabase as any).rpc('complete_my_offline_word_v1',{
      p_expected_user:user.id,p_devotional_id:id,p_reflection:answers.reflection,
      p_application:answers.application,p_privacy:answers.privacy
    });
    if(error){
      if(['PGRST202','42883','42501'].includes(error.code))throw new OfflineQueueDeferredError('Waiting for authorized Word sync.');
      throw new Error('Word verification unavailable; saved answers retained.');
    }
    if(data?.conflict===true)throw new OfflineQueuePermanentError('Existing Word record requires online review.');
    if(data?.ok!==true||!data.submission_id)throw new OfflineQueueDeferredError('Waiting for server confirmation.');
    // Do not erase encrypted evidence before the durable queue removal succeeds.
    return {serverAcknowledged:true as const};
  }),[user?.id]);

  useEffect(()=>registerOfflineQueueHandler(CLASSWORK_OUTBOX_KIND,async item=>{
    if(!user?.id||item.userId!==user.id)throw new OfflineQueueDeferredError();
    const p=item.payload as {classroomId?:string;assignmentId?:string;requestId?:string}|null;
    if(!p?.assignmentId||p.assignmentId!==item.dedupeKey)throw new OfflineQueuePermanentError('Invalid activity reference.');
    const draft=await loadClassworkDraft(user.id,p.assignmentId);
    if(!draft||draft.requestId!==p.requestId||draft.classroomId!==p.classroomId)throw new OfflineQueueDeferredError('Secure activity draft unavailable.');
    const {data,error}=await (supabase as any).rpc('buklod_submit_offline_classwork_v1',{
      p_expected_user:user.id,p_classroom_id:draft.classroomId,p_assignment_id:draft.assignmentId,
      p_request_id:draft.requestId,p_text:draft.text,p_link:draft.link
    });
    if(error){
      if(['PGRST202','42883'].includes(error.code))throw new OfflineQueueDeferredError('Waiting for authorized Classroom sync.');
      if(['42501','22023'].includes(error.code))throw new OfflineQueuePermanentError('Classroom eligibility needs online review; answers retained.');
      throw new Error('Activity delivery unavailable; answers retained.');
    }
    if(data?.submission_id!==draft.requestId||data?.ok!==true)throw new OfflineQueueDeferredError('Waiting for activity receipt.');
    if(data?.suggest_grade===true&&draft.text){
      const result=await supabase.functions.invoke('buklod-classroom-auto-grade',{body:{submission_id:draft.requestId}});
      if(result.error)throw new OfflineQueueDeferredError('Activity recorded; waiting for grading suggestion.');
    }
    return {serverAcknowledged:true as const};
  }),[user?.id]);

  const runSync = useCallback(async () => {
    if (!onlineRef.current || !user?.id || runningRef.current) {
      return;
    }

    const now = Date.now();
    if (now - lastRunRef.current < MIN_SYNC_GAP_MS) {
      return;
    }

    runningRef.current = true;
    lastRunRef.current = now;

    try {
      await syncNow({
        maxItems: AUTO_SYNC_ACTIONS_PER_QUEUE,
        userId: user.id,
      })
        .catch(() => undefined);

      if (!onlineRef.current) {
        return;
      }

      await flushNow({ maxItems: AUTO_SYNC_ACTIONS_PER_QUEUE })
        .catch(() => undefined);
    } finally {
      runningRef.current = false;
    }
  }, [flushNow, syncNow, user?.id]);

  // One pending reconnect timer per device, shared by NetInfo and AppState.
  // If both announce reconnection, reschedule instead of double-flushing.
  const scheduleSync = useCallback(() => {
    if (scheduledSyncTimerRef.current) {
      clearTimeout(scheduledSyncTimerRef.current);
    }
    scheduledSyncTimerRef.current = setTimeout(() => {
      scheduledSyncTimerRef.current = null;
      void runSync();
    }, Math.max(buklodReconnectDelayMs(), MIN_SYNC_GAP_MS - (Date.now() - lastRunRef.current)));
  }, [runSync]);

  useEffect(() => {
    if (!online) {
      if (scheduledSyncTimerRef.current) {
        clearTimeout(scheduledSyncTimerRef.current);
        scheduledSyncTimerRef.current = null;
      }
      return;
    }

    scheduleSync();

    return () => {
      if (scheduledSyncTimerRef.current) {
        clearTimeout(scheduledSyncTimerRef.current);
        scheduledSyncTimerRef.current = null;
      }
    };
  }, [online, scheduleSync]);

  // A newly saved action while already connected (including recovery from
  // a momentary connection loss) should not wait for the two-minute poll.
  // Ignore retry/removal notifications to avoid a sync feedback loop.
  useEffect(() => {
    if (!online || !user?.id) return;
    let previous = new Map<string, number>();
    return subscribeOfflineQueue(snapshot => {
      const next = new Map(snapshot.items.filter(item =>
        item.userId === user.id && item.attempts === 0 &&
        item.nextAttemptAt <= Date.now()
      ).map(item => [item.id,item.updatedAt]));
      const added = [...next].some(([id,version]) => previous.get(id) !== version);
      previous = next;
      if (added && !runningRef.current) scheduleSync();
    });
  }, [online, user?.id, scheduleSync]);

  useEffect(() => {
    if (!online) {
      return;
    }

    const interval = setInterval(() => {
      void runSync();
    }, SCALE_LIMITS.offlineBackgroundRefreshMs);

    return () => clearInterval(interval);
  }, [online, runSync]);

  useEffect(() => {
    let active = true;
    const subscription = AppState.addEventListener(
      'change',
      (nextState) => {
        if (nextState !== 'active') {
          return;
        }

        void refreshNetwork()
          .catch(() => undefined)
          .finally(() => {
            if (!active) return;
            if (onlineRef.current) scheduleSync();
          });
      },
    );

    return () => {
      active = false;
      subscription.remove();
    };
  }, [refreshNetwork, scheduleSync]);

  return null;
}
