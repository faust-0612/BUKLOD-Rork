import type { ConnectTextOutboxRow } from './connectTextOutbox';
export function connectOutboxRetryDelay(row: ConnectTextOutboxRow, now?: number): number;
export function connectOutboxFailure(row: ConnectTextOutboxRow, error: unknown, now?: number): ConnectTextOutboxRow;
