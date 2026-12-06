import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { useNetwork } from '@/providers/NetworkProvider';
import { supabase } from '@/lib/supabase';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';
import { sendConnectQueuedMessage, removeConnectQueuedMessage } from '@/lib/connectQueuedMedia';
import { notifyConnectInboxChanged } from '@/lib/connectInboxSignal';
import { drainConnectAccountOutbox } from '@/lib/connectAccountOutboxDrain.mjs';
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
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const shouldContinue = () => !disposed && AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    const schedule = (delay = 350) => {
      if (disposed || !shouldContinue()) return;
      if (running) { pending = true; return; }
      if (timer !== undefined) return;
      timer = setTimeout(() => { timer = undefined; void run(); }, delay);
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
          fail: (context, row) => storeConnectTextOutbox(context, { ...row, state: 'failed' }),
          onResult: (context, id, receipt) => {
            emitConnectOutboxReceipt(context, id, receipt);
            if (receipt) notifyConnectInboxChanged(context.userId);
          },
        });
      } catch (error) {
        console.warn('Connect offline recovery deferred:', error instanceof Error ? error.name : 'storage error');
      } finally {
        running = false;
        if (pending || more) { pending = false; schedule(1000); }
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
