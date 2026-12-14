import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';
import { withBuklodTimeout } from '@/lib/buklodAsyncTimeout';
import { prepareWallPhoto } from '@/lib/uploadCommunityVideoFile';

export async function uploadBuklodAnonymousCommunityPhoto(
  uri: string,
): Promise<{ storagePath: string; sizeBytes: number }> {
  const prepared = await prepareWallPhoto(uri);

  const { data, error } = await withBuklodTimeout<any>(
    supabase.functions.invoke(
      'buklod-community-ai',
      {
        body: {
          action: 'anonymous_upload_url',
          mime_type: 'image/jpeg',
          size_bytes: prepared.sizeBytes,
        },
      },
    ),
    10_000,
    'Anonymous Community upload URL'
  );
  if (error) throw error;

  const signedUrl = String(data?.signed_url ?? '').trim();
  const storagePath = String(data?.storage_path ?? '').trim();
  if (!signedUrl || !storagePath) {
    throw new Error('Could not prepare the anonymous photo upload.');
  }

  if (Platform.OS === 'web') {
    const blob = prepared.webBlob;
    if (!blob || blob.size !== prepared.sizeBytes) throw new Error("Missing prepared JPEG.");
    const upload = await fetch(signedUrl, {
      method: 'PUT',
      headers: {
        'content-type': 'image/jpeg',
        'cache-control': '3600',
        'x-upsert': 'false',
      },
      body: blob,
    });
    if (!upload.ok) {
      throw new Error(`Anonymous photo upload failed (${upload.status}).`);
    }
  } else {
    const result = await FileSystem.uploadAsync(
      signedUrl,
      prepared.uri,
      {
        httpMethod: 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: {
          'content-type': 'image/jpeg',
          'cache-control': '3600',
          'x-upsert': 'false',
        },
      },
    );
    if (result.status < 200 || result.status >= 300) {
      throw new Error(`Anonymous photo upload failed (${result.status}).`);
    }
  }

  return { storagePath, sizeBytes: prepared.sizeBytes };
}
