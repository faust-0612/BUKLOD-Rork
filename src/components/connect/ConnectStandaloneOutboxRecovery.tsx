import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { useNetwork } from '@/providers/NetworkProvider';
import { supabase } from '@/lib/supabase';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';
import { sendConnectQueuedMessage, removeConnectQueuedMessage } from '@/lib/connectQueuedMedia';
import { notifyConnectInboxChanged } from '@/lib/connectInboxSignal';
import { drainConnectAccountOutbox } from '@/lib/connectAccountOutboxDrain.mjs';
import { connectOutboxFailure } from '@/lib/connectOutboxRetry.mjs';
import {
  listConnectAccountOutbox, getConnectTextOutboxRow, runConnectTextOutboxDrain,
  storeConnectTextOutbox, isConnectOutboxRoomFocused,
  subscribeConnectOutboxWake, emitConnectOutboxReceipt,
} from '@/lib/connectTextOutbox';

/** Mounted only in the standalone root; no background task or native change. */
export default function ConnectStandaloneOutboxRecovery() {
  const { session } = useAuth();
  const { online } = useNetwork();
  const userId = session?.user.id;
  useEffect(() => {
    if (!userId || !online) return;
    let disposed = false;
    let running = false;
    let pendingDue = Number.POSITIVE_INFINITY;
    let timerDue = Number.POSITIVE_INFINITY;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const shouldContinue = () => !disposed && AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    const schedule = (delay = 350) => {
      if (disposed || !shouldContinue()) return;
      const due=Date.now()+Math.max(350,delay);
      if (running) { pendingDue=Math.min(pendingDue,due); return; }
      if (timer !== undefined && timerDue<=due) return;
      if (timer!==undefined)clearTimeout(timer);
      timerDue=due;
      timer = setTimeout(() => { timer = undefined; timerDue=Number.POSITIVE_INFINITY; void run(); }, Math.max(0,due-Date.now()));
    };
    const run = async () => {
      if (running || !shouldContinue()) return;
      running = true;
      let more = false;
      try {
        more = await drainConnectAccountOutbox({
          shouldContinue,
          list: () => listConnectAccountOutbox(userId),
          isFocused: isConnectOutboxRoomFocused,
          runRoom: runConnectTextOutboxDrain,
          get: getConnectTextOutboxRow,
          authorize: async context => {
            try {
              const auth = await withBuklodTimeout(supabase.auth.getSession(), 8000, 'Connect queued message auth');
              return !auth.error && auth.data.session?.user.id === context.userId;
            } catch { return false; }
          },
          send: (context, row) => sendConnectQueuedMessage(context,row,shouldContinue),
          remove: removeConnectQueuedMessage,
          fail: async (context, row, error) => {const next=connectOutboxFailure(row,error);await storeConnectTextOutbox(context,next);return next;},
          onDeferred: delay=>schedule(delay),
          onResult: (context, id, receipt) => {
            emitConnectOutboxReceipt(context, id, receipt);
            if (receipt) notifyConnectInboxChanged(context.userId);
          },
        });
      } catch (error) {
        console.warn('Connect offline recovery deferred:', error instanceof Error ? error.name : 'storage error');
      } finally {
        running = false;
        const due=Math.min(pendingDue,more?Date.now()+1000:Number.POSITIVE_INFINITY);
        pendingDue=Number.POSITIVE_INFINITY;
        if(Number.isFinite(due))schedule(Math.max(350,due-Date.now()));
      }
    };
    const unsubscribe = subscribeConnectOutboxWake(id => { if (id === userId) schedule(); });
    const appState = AppState.addEventListener('change', state => { if (state === 'active') schedule(); });
    schedule();
    return () => {
      disposed = true;
      unsubscribe();
      appState.remove();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [userId, online]);
  return null;
}
