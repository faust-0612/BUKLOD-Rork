import type { ConnectTextOutboxContext, ConnectTextOutboxRow } from './connectTextOutbox';
import type { ConnectQueuedReceipt } from './connectTextOutbox';
type Context = ConnectTextOutboxContext;
type Row = ConnectTextOutboxRow;
export function drainConnectAccountOutbox(deps: {
  shouldContinue: () => boolean;
  list: () => Promise<Array<{context: Context; row: Row}>>;
  isFocused: (context: Context) => boolean;
  runRoom: (context: Context, task: () => Promise<void>) => Promise<void>;
  get: (context: Context, id: string) => Promise<Row | null>;
  authorize: (context: Context) => Promise<boolean>;
  send: (context: Context, row: Row) => Promise<ConnectQueuedReceipt>;
  remove: (context: Context, id: string) => Promise<void>;
  fail: (context: Context, row: Row, error: unknown) => Promise<Row | void>;
  onDeferred?: (delay: number) => void;
  onResult: (context: Context, id: string, receipt: ConnectQueuedReceipt | null) => void;
}): Promise<boolean>;
