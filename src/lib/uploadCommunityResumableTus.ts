import { decode as decodeBase64, encode as encodeBase64 } from 'base64-arraybuffer';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/** Supabase TUS currently requires 6 MiB chunks. */
export const BUKLOD_TUS_CHUNK_SIZE_BYTES = 6 * 1024 * 1024;

export function supabaseProjectRef(supabaseUrl: string): string | null {
  const match = String(supabaseUrl ?? '').match(
    /^https:\/\/([a-z0-9-]+)\.(?:storage\.)?supabase\.co/i
  );
  return match?.[1] ?? null;
}

export function toDirectStorageUrl(url: string): string {
  const value = String(url ?? '').trim();
  if (!value) {
    return value;
  }

  return value.replace(
    /^(https:\/\/[a-z0-9-]+)\.supabase\.co(?=\/|$)/i,
    '$1.storage.supabase.co'
  );
}

export function resumableUploadEndpoint(supabaseUrl: string): string | null {
  const ref = supabaseProjectRef(supabaseUrl);
  if (!ref) {
    const origin = String(supabaseUrl ?? '').replace(/\/$/, '');
    return origin ? `${origin}/storage/v1/upload/resumable` : null;
  }

  return `https://${ref}.storage.supabase.co/storage/v1/upload/resumable`;
}

export function shouldUseResumableUpload(sizeBytes: number): boolean {
  return Number(sizeBytes) >= BUKLOD_TUS_CHUNK_SIZE_BYTES;
}

function utf8ToBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  return encodeBase64(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  );
}

export function encodeTusMetadata(fields: Record<string, string>): string {
  return Object.entries(fields)
    .filter(([, value]) => value != null && String(value).length > 0)
    .map(([key, value]) => `${key} ${utf8ToBase64(String(value))}`)
    .join(',');
}

async function readWebBlob(uri: string): Promise<Blob> {
  const response = await fetch(uri);
  if (!response.ok) {
    throw new Error(`Could not read selected media (${response.status}).`);
  }
  return response.blob();
}

async function readFileSlice(
  uri: string,
  position: number,
  length: number,
  webBlob?: Blob | null
): Promise<ArrayBuffer> {
  if (Platform.OS === 'web') {
    const blob = webBlob ?? (await readWebBlob(uri));
    return blob.slice(position, position + length).arrayBuffer();
  }

  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
    position,
    length,
  } as any);

  return decodeBase64(base64);
}

type TusAuth = {
  accessToken: string;
  apiKey: string;
};

async function readTusAuth(): Promise<TusAuth> {
  const { data } = await supabase.auth.getSession();
  const accessToken = String(data?.session?.access_token ?? '').trim();
  const apiKey = String(
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ''
  ).trim();

  if (!accessToken) {
    throw new Error('Please sign in again before uploading this video.');
  }

  if (!apiKey) {
    throw new Error('Storage is not configured for this install.');
  }

  return { accessToken, apiKey };
}

function headerValue(
  headers: Headers | Record<string, string> | undefined,
  name: string
): string {
  if (!headers) {
    return '';
  }

  if (typeof (headers as Headers).get === 'function') {
    return String((headers as Headers).get(name) ?? '').trim();
  }

  const record = headers as Record<string, string>;
  const match = Object.keys(record).find(
    key => key.toLowerCase() === name.toLowerCase()
  );
  return String(match ? record[match] : '').trim();
}

function resolveLocation(location: string, endpoint: string): string {
  const value = String(location ?? '').trim();
  if (!value) {
    return '';
  }

  if (/^https?:\/\//i.test(value)) {
    return toDirectStorageUrl(value);
  }

  try {
    return toDirectStorageUrl(new URL(value, endpoint).toString());
  } catch {
    return value;
  }
}

/** A missing header is not offset zero, and malformed acknowledgements cannot
 * be used to mark an upload complete. */
function parseTusOffset(value: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
}

async function tusFetch(
  url: string,
  init: RequestInit & { timeoutMs?: number }
): Promise<Response> {
  const timeoutMs = Number(init.timeoutMs ?? 120000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (error: any) {
    if (controller.signal.aborted || /abort/i.test(String(error?.name ?? ''))) {
      const timeout = new Error('timeout');
      (timeout as any).aborted = true;
      throw timeout;
    }

    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function uploadCommunityFileResumableTus({
  path,
  uri,
  contentType,
  sizeBytes,
  onProgress,
}: {
  path: string;
  uri: string;
  contentType: string;
  sizeBytes: number;
  onProgress?: (progress: {
    sentBytes: number;
    totalBytes: number;
    ratio: number;
  }) => void;
}): Promise<void> {
  const endpoint = resumableUploadEndpoint(
    String(process.env.EXPO_PUBLIC_SUPABASE_URL ?? '')
  );

  if (!endpoint) {
    throw new Error('Storage is not configured for resumable uploads.');
  }

  let webBlob: Blob | null = null;
  let totalSize = Math.max(0, Number(sizeBytes ?? 0));

  if (Platform.OS === 'web') {
    webBlob = await readWebBlob(uri);
    if (!totalSize) {
      totalSize = Number(webBlob.size ?? 0);
    }
  }

  if (!totalSize) {
    throw new Error('Could not determine the selected media size.');
  }

  const auth = await readTusAuth();
  const metadata = encodeTusMetadata({
    bucketName: 'community-media',
    objectName: path,
    contentType,
    cacheControl: '3600',
  });

  const createResponse = await tusFetch(endpoint, {
    method: 'POST',
    timeoutMs: 60000,
    headers: {
      'Tus-Resumable': '1.0.0',
      'Upload-Length': String(totalSize),
      'Upload-Metadata': metadata,
      authorization: `Bearer ${auth.accessToken}`,
      apikey: auth.apiKey,
      'x-upsert': 'false',
    },
  });

  if (createResponse.status < 200 || createResponse.status >= 300) {
    const body = await createResponse.text().catch(() => '');
    const error = new Error(body || `TUS create failed (${createResponse.status})`);
    (error as any).status = createResponse.status;
    (error as any).body = body;
    throw error;
  }

  const uploadUrl = resolveLocation(
    headerValue(createResponse.headers, 'location'),
    endpoint
  );

  // Never send Supabase authorization to a different origin from Location.
  if (!uploadUrl || new URL(uploadUrl).origin !== new URL(endpoint).origin) {
    throw new Error('Invalid resumable upload location.');
  }

  const offsetHeader = headerValue(createResponse.headers, 'upload-offset');
  // POST without Upload-Offset starts at zero; an explicit value must be zero
  // because this request did not contain any upload bytes.
  if (offsetHeader && parseTusOffset(offsetHeader, 0, 0) === null) {
    throw new Error('Invalid initial resumable upload offset.');
  }
  let offset = 0;

  const report = (sent: number) => {
    onProgress?.({
      sentBytes: sent,
      totalBytes: totalSize,
      ratio: totalSize > 0 ? Math.min(1, sent / totalSize) : 0,
    });
  };

  report(offset);

  // A weak connection can time out after Storage accepted the chunk.
  // Query the authoritative TUS offset before retrying: blind PATCH retries
  // can otherwise create conflicts and make the user upload again.
  const MAX_RECOVERY_ATTEMPTS = 3;
  let recoveryAttempts = 0;
  async function recoverOffset(cause: Error, maxOffset: number) {
    // A HEAD failure is ambiguous: do not resend data until the server
    // confirms its offset. Bound retries even if HEAD itself never succeeds.
    while (recoveryAttempts < MAX_RECOVERY_ATTEMPTS) {
      const delayMs = Math.min(
        5000,
        650 * 2 ** recoveryAttempts + Math.floor(Math.random() * 250)
      );
      recoveryAttempts += 1;
      await new Promise(resolve => setTimeout(resolve, delayMs));

      try {
        const head = await tusFetch(uploadUrl, {
          method: 'HEAD',
          timeoutMs: 30000,
          headers: {
            'Tus-Resumable': '1.0.0',
            authorization: `Bearer ${auth.accessToken}`,
            apikey: auth.apiKey,
          },
        });
        if (!head.ok) continue;
        const serverOffset = parseTusOffset(
          headerValue(head.headers, 'upload-offset'), offset, maxOffset
        );
        if (serverOffset === null) continue;
        if (serverOffset > offset) recoveryAttempts = 0;
        offset = serverOffset;
        report(offset);
        return;
      } catch {
        // HEAD may also be interrupted; retry HEAD, not PATCH.
      }
    }
    throw cause;
  }

  while (offset < totalSize) {
    const chunkLength = Math.min(
      BUKLOD_TUS_CHUNK_SIZE_BYTES,
      totalSize - offset
    );
    const chunk = await readFileSlice(
      uri,
      offset,
      chunkLength,
      webBlob
    );

    if (chunk.byteLength !== chunkLength) {
      throw new Error('Selected media changed or could not be read completely.');
    }
    const expectedOffset = offset + chunkLength;
    let patchResponse: Response;
    try {
      patchResponse = await tusFetch(uploadUrl, {
        method: 'PATCH',
        // 6 MiB over a degraded cellular uplink can take several minutes.
        timeoutMs: 300000,
        headers: {
          'Tus-Resumable': '1.0.0',
          'Upload-Offset': String(offset),
          'Content-Type': 'application/offset+octet-stream',
          authorization: `Bearer ${auth.accessToken}`,
          apikey: auth.apiKey,
          'x-upsert': 'false',
        },
        body: chunk,
      });
    } catch (error: any) {
      await recoverOffset(
        error instanceof Error ? error : new Error(String(error)),
        expectedOffset
      );
      continue;
    }

    if (
      patchResponse.status === 408 ||
      patchResponse.status === 409 ||
      patchResponse.status === 412 ||
      patchResponse.status === 429 ||
      patchResponse.status >= 500
    ) {
      await recoverOffset(
        new Error(`TUS chunk interrupted (${patchResponse.status})`),
        expectedOffset
      );
      continue;
    }

    if (!patchResponse.ok) {
      const body = await patchResponse.text().catch(() => '');
      const error = new Error(
        body || `TUS patch failed (${patchResponse.status})`
      );
      (error as any).status = patchResponse.status;
      (error as any).body = body;
      throw error;
    }

    const nextOffset = parseTusOffset(
      headerValue(patchResponse.headers, 'upload-offset'),
      expectedOffset, expectedOffset
    );
    if (nextOffset === null) {
      await recoverOffset(new Error('Upload acknowledgement missing or invalid.'), expectedOffset);
      continue;
    }
    offset = nextOffset;
    recoveryAttempts = 0;
    report(offset);
  }
}
