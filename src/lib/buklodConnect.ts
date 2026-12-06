import { launchResilientMediaLibrary } from '@/lib/buklodResilientMediaPicker';
import * as DocumentPicker from 'expo-document-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { Linking, Platform } from 'react-native';
import { supabase } from '@/lib/supabase';

export type ConnectPickedFile = {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
  width?: number;
  /** Already processed once; do not recompress before every retry. */
  prepared?: boolean;
};

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const CONNECT_PHOTO_SELECTION_LIMIT = 12;
const CONNECT_PHOTO_MAX_WIDTH = 1920;
const CONNECT_PHOTO_JPEG_QUALITY = 0.82;

function pickedFileSize(uri: string, declared?: number | null): number {
  if (typeof declared === 'number' && Number.isFinite(declared) && declared > 0) return declared;
  return Platform.OS === 'web' ? 0 : Number(new File(uri).size ?? 0);
}

async function readConnectPickedBytes(uri: string): Promise<Uint8Array> {
  if (Platform.OS !== 'web') return new File(uri).bytes();
  // Only local picker/editor URIs are allowed, never arbitrary remote downloads.
  if (!/^(blob:|data:)/i.test(uri)) throw new Error('Choose the original local file again.');
  const response = await fetch(uri);
  if (!response.ok) throw new Error('Could not read the selected file.');
  const blob = await response.blob();
  if (blob.size > MAX_FILE_BYTES) throw new Error('Maximum attachment size is 25 MB.');
  return new Uint8Array(await blob.arrayBuffer());
}

async function optimizeConnectImageFile(
  file: ConnectPickedFile
): Promise<ConnectPickedFile> {
  const mime =
    file.mimeType.toLowerCase();

  if (
    file.prepared || !mime.startsWith('image/') ||
    mime === 'image/gif' || (file.width != null && file.width <= CONNECT_PHOTO_MAX_WIDTH && file.size > 0 && file.size <= 1024 * 1024)
  ) {
    return file;
  }

  const png =
    mime.includes('png');

  const context =
    ImageManipulator.ImageManipulator.manipulate(
      file.uri
    );

  // Known small images must not be upscaled. Unknown dimensions preserve their size.
  if (file.width != null && file.width > CONNECT_PHOTO_MAX_WIDTH) {
    context.resize({ width: CONNECT_PHOTO_MAX_WIDTH, height: null });
  }

  const rendered =
    await context.renderAsync();

  const saved =
    await rendered.saveAsync({
      compress:
        png
          ? 1
          : CONNECT_PHOTO_JPEG_QUALITY,
      format:
        png
          ? ImageManipulator.SaveFormat.PNG
          : ImageManipulator.SaveFormat.JPEG,
    });

  const size = pickedFileSize(saved.uri);

  if (
    size > MAX_FILE_BYTES
  ) {
    throw new Error(
      'Maximum attachment size is 25 MB.'
    );
  }

  const baseName =
    file.name.replace(
      /\.[^.]+$/,
      ''
    ) || 'photo';

  return {
    uri: saved.uri,
    name: safeName(
      `${baseName}.${png ? 'png' : 'jpg'}`
    ),
    mimeType:
      png
        ? 'image/png'
        : 'image/jpeg',
    size,
    width: file.width == null ? undefined : Math.min(file.width, CONNECT_PHOTO_MAX_WIDTH),
    prepared: true,
  };
}

function safeName(value: string) {
  return (
    value
      .trim()
      .replace(/[^\p{L}\p{N}._()\- ]/gu, '_')
      .replace(/\s+/g, ' ')
      .slice(0, 120) ||
    'attachment'
  );
}

export function formatConnectBytes(value?: number | null) {
  const bytes = Number(value ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatConnectTimestamp(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export async function pickConnectFile(): Promise<ConnectPickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    copyToCacheDirectory: true,
    multiple: false,
    type: '*/*',
  });
  if (result.canceled || !result.assets?.[0]) return null;

  const asset = result.assets[0];
  const size = pickedFileSize(asset.uri, asset.size);

  if (size > MAX_FILE_BYTES) {
    throw new Error('Maximum attachment size is 25 MB.');
  }

  return {
    uri: asset.uri,
    name: safeName(asset.name ?? 'attachment'),
    mimeType: asset.mimeType ?? 'application/octet-stream',
    size,
  };
}
function connectPhotoFromAsset(asset: {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
  width?: number;
}): ConnectPickedFile {
  const size = pickedFileSize(asset.uri, asset.fileSize);

  if (size > MAX_FILE_BYTES) {
    throw new Error('Maximum attachment size is 25 MB.');
  }

  const mimeType =
    asset.mimeType ??
    (String(asset.fileName ?? asset.uri).toLowerCase().endsWith('.png')
      ? 'image/png'
      : 'image/jpeg');

  const extension =
    mimeType === 'image/png'
      ? 'png'
      : mimeType === 'image/webp'
      ? 'webp'
      : 'jpg';

  return {
    uri: asset.uri,
    name: safeName(asset.fileName ?? `photo-${Date.now()}.${extension}`),
    mimeType,
    size,
    width: asset.width,
  };
}

export function isConnectStoragePath(path?: string | null) {
  const value = String(path ?? '').trim();
  if (!value) return false;
  return !/^(file:|content:|ph:|http:|https:|data:|blob:)/i.test(value);
}

export {
  connectAlbumInboxPreview,
  encodeConnectAlbumBody,
  getConnectMessageImagePaths,
  parseConnectAlbumBody,
} from '@/lib/connectAlbumBody';

/* PATCH_186B_PHOTO_EDITOR_CONNECT_PICKER */
export async function pickConnectPhotos(): Promise<ConnectPickedFile[]> {
  const result = await launchResilientMediaLibrary({
    mediaTypes: ['images'],
    allowsEditing: false,
    allowsMultipleSelection: true,
    selectionLimit: CONNECT_PHOTO_SELECTION_LIMIT,
    quality: 1,
  });

  if (result.canceled || !result.assets?.length) {
    return [];
  }

  const picked: ConnectPickedFile[] = [];
  let skippedOversize = 0;

  for (const asset of result.assets) {
    try {
      const raw =
        connectPhotoFromAsset(asset);

      picked.push(
        await optimizeConnectImageFile(
          raw
        )
      );
    } catch {
      skippedOversize += 1;
    }
  }

  if (!picked.length && skippedOversize) {
    throw new Error('Maximum attachment size is 25 MB.');
  }

  return picked;
}

export async function pickConnectPhoto(): Promise<ConnectPickedFile | null> {
  const photos = await pickConnectPhotos();
  return photos[0] ?? null;
}

export async function pickConnectGif(): Promise<ConnectPickedFile | null> {
  const result =
    await launchResilientMediaLibrary({
      mediaTypes: ['images'],
      allowsEditing: false,
      allowsMultipleSelection: false,
      quality: 1,
    });

  if (
    result.canceled ||
    !result.assets?.[0]
  ) {
    return null;
  }

  const asset =
    result.assets[0];

  const size = pickedFileSize(asset.uri, asset.fileSize);

  if (size > MAX_FILE_BYTES) {
    throw new Error(
      'Maximum attachment size is 25 MB.'
    );
  }

  const rawName =
    String(
      asset.fileName ??
      asset.uri ??
      ''
    );

  const rawMime =
    String(
      asset.mimeType ??
      ''
    ).toLowerCase();

  const isGif =
    rawMime === 'image/gif' ||
    rawName
      .toLowerCase()
      .endsWith('.gif');

  if (!isGif) {
    throw new Error(
      'Choose an animated GIF file.'
    );
  }

  return {
    uri: asset.uri,
    name: safeName(
      asset.fileName ??
        `reaction-${Date.now()}.gif`
    ),
    mimeType: 'image/gif',
    size,
  };
}

export async function uploadConnectFile(args: {
  mode: 'direct' | 'scope';
  containerId: string;
  file: ConnectPickedFile;
  uniqueKey?: string;
}) {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw error ?? new Error('Please sign in again.');

  const prepared =
    await optimizeConnectImageFile(
      args.file
    );

  const bytes = await readConnectPickedBytes(prepared.uri);

  if (!bytes.byteLength) throw new Error('The selected file is empty or unavailable.');
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new Error('Maximum attachment size is 25 MB.');
  }

  const stamp =
    args.uniqueKey ??
    `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const path =
    `${args.mode}/${args.containerId}/${data.user.id}/${stamp}-${safeName(prepared.name)}`;

  const upload = await supabase.storage
    .from('connect-files')
    .upload(path, bytes, {
      contentType: prepared.mimeType,
      upsert: false,
    });

  if (upload.error) throw upload.error;

  return {
    path,
    name: prepared.name,
    mimeType: prepared.mimeType,
    size: bytes.byteLength,
  };
}

export async function openConnectAttachment(path: string) {
  const { data, error } = await supabase.storage
    .from('connect-files')
    .createSignedUrl(path, 900);

  if (error) throw error;
  if (!data?.signedUrl) throw new Error('Attachment is unavailable.');
  await Linking.openURL(data.signedUrl);
}
