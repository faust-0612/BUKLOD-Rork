export type ConnectMediaFile = { name: string; mimeType: string; size: number };
import type { ConnectTextOutboxContext } from './connectTextOutbox';
export const CONNECT_MEDIA_FILE_LIMIT: number;
export const CONNECT_MEDIA_ACCOUNT_LIMIT: number;
export function isConnectMediaIdentity(c: ConnectTextOutboxContext, id: string): boolean;
export function connectMediaSafeName(value: unknown): string;
export function validConnectMediaManifest(media: unknown): media is ConnectMediaFile[];
export function connectMediaObjectPath(c: ConnectTextOutboxContext,id: string,index: number,file: ConnectMediaFile): string;
export function sameConnectMediaBytes(a: Uint8Array,b: Uint8Array): boolean;
