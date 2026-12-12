import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { persistSmartDrawerAsset, deleteSmartDrawerAsset } from './assets';
import { assertSmartDrawerBackupAccount, getSmartDrawerBackupSnapshot, hasSmartDrawerRecord, readSmartDrawerBackupAsset, recoverSmartDrawerBackupAsset } from './localStore';
import { commitSmartDrawerItem } from './service';
import type { SmartDrawerItem, SmartDrawerAsset } from './types';

const FORMAT = 'buklod.drawer.portable.v1';
const ENCRYPTED_FORMAT = 'buklod.drawer.encrypted.v1';

export async function generateSmartDrawerRecoveryKey(): Promise<string> {
  const key = await Crypto.AESEncryptionKey.generate();
  return await key.encoded('hex');
}

function validateRecoveryKey(recoveryKey: string): string {
  const trimmed = recoveryKey.replace(/\s+/g, '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(trimmed)) {
    throw new Error('Invalid recovery key. Enter the full 64-character backup key.');
  }
  return trimmed;
}

async function encryptBackup(envelope: Envelope, recoveryKey: string) {
  const key = await Crypto.AESEncryptionKey.import(validateRecoveryKey(recoveryKey), 'hex');
  const bytes = new TextEncoder().encode(JSON.stringify(envelope));
  const sealed = await Crypto.aesEncryptAsync(bytes, key);
  const content = await sealed.combined('base64') as string;
  return JSON.stringify({ format: ENCRYPTED_FORMAT, content });
}

async function decryptBackup(raw: string, recoveryKey: string): Promise<Envelope> {
  let encrypted: { format?: string; content?: string };
  try { encrypted = JSON.parse(raw); }
  catch { throw new Error('Invalid encrypted backup format.'); }
  if (encrypted?.format !== ENCRYPTED_FORMAT || typeof encrypted.content !== 'string' ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(encrypted.content)) {
    throw new Error('Select an encrypted BUKLOD Drawer backup.');
  }
  try {
    const key = await Crypto.AESEncryptionKey.import(validateRecoveryKey(recoveryKey), 'hex');
    const sealed = Crypto.AESSealedData.fromCombined(encrypted.content);
    const bytes = await Crypto.aesDecryptAsync(sealed, key, { output: 'bytes' });
    return JSON.parse(new TextDecoder().decode(bytes as Uint8Array)) as Envelope;
  } catch {
    throw new Error('Cannot decrypt backup. Check the recovery key and file integrity.');
  }
}
const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;
const MAX_ENCRYPTED_BYTES = 28 * 1024 * 1024;
const MAX_ITEMS = 10000;

type PortableAsset = {
  id?: string;
  kind: SmartDrawerAsset['kind'];
  name: string | null;
  mimeType: string | null;
  contentBase64: string;
};
type PortableItem = {
  note: Pick<SmartDrawerItem,
    'id' | 'type' | 'title' | 'body' | 'extractedText' | 'location' |
    'dueAt' | 'eventAt' | 'status' | 'keepOnTop' | 'reminderMuted' |
    'listItems' | 'createdAt' | 'updatedAt'>;
  assets: PortableAsset[];
};
type Payload = {
  format: typeof FORMAT;
  createdAt: string;
  sourceAccountId: string;
  items: PortableItem[];
};
type Envelope = { format: typeof FORMAT; sha256: string; payload: Payload };

function requireBackupEnvironment() {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || !window.isSecureContext) {
      throw new Error('Open BUKLOD over HTTPS to use encrypted Drawer backups.');
    }
  } else if (!FileSystem.cacheDirectory) {
    throw new Error('Temporary backup storage is unavailable.');
  }
}

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 90);
}

function assertPayload(value: unknown): asserts value is Payload {
  if (!value || typeof value !== 'object') throw new Error('Invalid Drawer backup.');
  const p = value as Partial<Payload>;
  if (p.format !== FORMAT || typeof p.sourceAccountId !== 'string' ||
      !Array.isArray(p.items) || p.items.length > MAX_ITEMS) {
    throw new Error('Unsupported or invalid Drawer backup.');
  }
  const allowedTypes = new Set([
    'SHOPPING_LIST', 'CHECKLIST', 'TASK', 'DUE_TASK', 'EVENT', 'APPOINTMENT',
    'PROGRAM', 'WRITING', 'POEM', 'IDEA', 'REFERENCE', 'DOCUMENT', 'RECEIPT',
    'NOTICE', 'CONTACT_REFERENCE', 'QUICK_NOTE', 'OTHER',
  ]);
  const allowedStatuses = new Set(['ACTIVE', 'DONE', 'ARCHIVED', 'RECENTLY_REMOVED']);
  const ids = new Set<string>();
  for (const row of p.items) {
    if (!row || typeof row !== 'object' || !row.note ||
        typeof row.note.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(row.note.id) ||
        typeof row.note.title !== 'string' || row.note.title.length > 500 ||
        !allowedTypes.has(row.note.type) || !allowedStatuses.has(row.note.status) ||
        !Array.isArray(row.note.listItems) || row.note.listItems.length > 100 ||
        !Array.isArray(row.assets) || row.assets.length > 30 || ids.has(row.note.id)) {
      throw new Error('Backup contains an invalid or duplicate note.');
    }
    ids.add(row.note.id);
    const assetIds=new Set<string>();
    for (const asset of row.assets) {
      if(asset?.id!==undefined){
        if(typeof asset.id!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(asset.id)||assetIds.has(asset.id))throw new Error('Invalid or duplicate backup attachment identity.');
        assetIds.add(asset.id);
      }
      if (!asset||!['SCAN', 'PHOTO', 'IMPORT', 'FILE'].includes(asset.kind) ||
          (asset.name !== null && (typeof asset.name !== 'string' || asset.name.length > 255)) ||
          typeof asset.contentBase64 !== 'string' ||
          !/^[A-Za-z0-9+/]*={0,2}$/.test(asset.contentBase64) ||
          asset.contentBase64.length > MAX_ARCHIVE_BYTES * 2) {
        throw new Error('Invalid attachment content in backup.');
      }
    }
  }
}

/**
 * User-initiated device-to-personal-cloud encrypted backup. BUKLOD servers
 * never receive the archive or recovery key.
 * An oversized backup fails closed rather than silently dropping attachments.
 */
export async function buildEncryptedSmartDrawerBackup(userId: string, recoveryKey: string) {
  requireBackupEnvironment();
  validateRecoveryKey(recoveryKey);
  if (!userId) throw new Error('Sign in to back up your Drawer.');
  const items: PortableItem[] = [];
  let estimatedBytes = 0;
  const snapshot = await getSmartDrawerBackupSnapshot(userId);
  if(snapshot.length>MAX_ITEMS)throw new Error('Backup exceeds maximum supported notes.');
  for (const item of snapshot) {
    const assets: PortableAsset[] = [];
    for (const asset of item.assets) {
      const contentBase64 = await readSmartDrawerBackupAsset(userId,item.id,asset);
      estimatedBytes += contentBase64.length;
      if(estimatedBytes>MAX_ARCHIVE_BYTES)throw new Error('Backup exceeds the 20 MB portable archive limit. No incomplete backup was shared.');
      assets.push({id:asset.id,kind:asset.kind,name:asset.originalName??null,mimeType:asset.mimeType??null,contentBase64});
    }
    const { id, type, title, body, extractedText, location, dueAt, eventAt, status,
      keepOnTop, reminderMuted, listItems, createdAt, updatedAt } = item;
    const row = {note:{id,type,title,body,extractedText,location,dueAt,eventAt,status,keepOnTop,reminderMuted,listItems,createdAt,updatedAt},assets};
    // Bound metadata as well as attachments before constructing the full archive.
    estimatedBytes += new TextEncoder().encode(JSON.stringify(row.note)).byteLength;
    if(estimatedBytes>MAX_ARCHIVE_BYTES)throw new Error('Backup exceeds the 20 MB portable archive limit. No incomplete backup was shared.');
    items.push(row);
  }
  const payload: Payload = { format: FORMAT, createdAt: new Date().toISOString(), sourceAccountId: userId, items };
  const raw = JSON.stringify(payload);
  if (new TextEncoder().encode(raw).byteLength > MAX_ARCHIVE_BYTES) throw new Error('Backup exceeds 20 MB. No incomplete archive was shared.');
  const sha256 = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw);
  const envelope: Envelope = { format: FORMAT, sha256, payload };
  const encrypted = await encryptBackup(envelope, recoveryKey);
  if (encrypted.length > MAX_ENCRYPTED_BYTES) throw new Error('Encrypted backup exceeds 28 MB. Nothing was shared.');
  await assertSmartDrawerBackupAccount(userId);
  return { count: items.length, encrypted };
}

/** Existing manual export remains available on all mobile clients. */
export async function shareSmartDrawerBackup(userId: string, recoveryKey: string) {
  const { count, encrypted } = await buildEncryptedSmartDrawerBackup(userId, recoveryKey);
  await assertSmartDrawerBackupAccount(userId);
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([encrypted],{type:'application/octet-stream'}));
    const link = document.createElement('a');
    try {
      link.href=url;link.download='buklod-drawer-'+Date.now()+'.buklodbackup';
      document.body.appendChild(link);link.click();
    } finally {
      link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
    return {count,uri:'',download:true};
  }
  const uri = FileSystem.cacheDirectory + 'buklod-drawer-' + Date.now() + '.buklodbackup';
  try {
    await FileSystem.writeAsStringAsync(uri, encrypted, { encoding: FileSystem.EncodingType.UTF8 });
    if (!await Sharing.isAvailableAsync()) throw new Error('No compatible app is available to save your backup.');
    // OS share setup is asynchronous. Do not present an earlier account's archive
    // if the signed-in account changed while preparing the share sheet.
    await assertSmartDrawerBackupAccount(userId);
    await Sharing.shareAsync(uri, { mimeType: 'application/octet-stream', dialogTitle: 'Save encrypted backup to your personal cloud' });
    return { count, uri, download:false };
  } catch (error) {
    await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
    throw error;
  }
}

/**
 * Explicit restore from a user-selected JSON backup; never silently overwrite
 * existing notes. Foreign-account archives are rejected to prevent accidental
 * cross-account disclosure. Restore is additive and idempotent by item ID.
 */
export async function restoreSmartDrawerBackup(userId: string, recoveryKey: string) {
  requireBackupEnvironment();
  validateRecoveryKey(recoveryKey);
  if (!userId) throw new Error('Sign in to restore your Drawer.');
  const picked = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true,
  });
  if (picked.canceled || !picked.assets[0]) return { restored: 0, skipped: 0, recoveredAttachments:0, canceled: true };
  const uri = picked.assets[0].uri;
  if ((picked.assets[0].size ?? 0) > MAX_ENCRYPTED_BYTES) {
    throw new Error('Encrypted backup file exceeds the 28 MB import limit.');
  }
  let raw:string;
  if(Platform.OS==='web'){
    const file=picked.assets[0].file;
    if(!file)throw new Error('Select a local encrypted backup file again.');
    if(file.size>MAX_ENCRYPTED_BYTES)throw new Error('Encrypted backup file exceeds the 28 MB import limit.');
    raw=await file.text();
  }else{
    raw=await FileSystem.readAsStringAsync(uri);
  }
  return restoreSmartDrawerBackupFromEncryptedText(userId, recoveryKey, raw);
}

/** Same validation, checksum and idempotent restore for user-selected Drive files. */
export async function restoreSmartDrawerBackupFromEncryptedText(userId: string, recoveryKey: string, raw: string) {
  requireBackupEnvironment();
  validateRecoveryKey(recoveryKey);
  if (!userId) throw new Error('Sign in to restore your Drawer.');
  if (raw.length > MAX_ENCRYPTED_BYTES) throw new Error('Backup is too large.');
  const envelope = await decryptBackup(raw, recoveryKey);
  if (envelope?.format !== FORMAT || typeof envelope.sha256 !== 'string') {
    throw new Error('This is not a supported BUKLOD Drawer backup.');
  }
  assertPayload(envelope.payload);
  if (envelope.payload.sourceAccountId !== userId) {
    throw new Error('This backup belongs to a different BUKLOD account. Sign in to the original account.');
  }
  const serializedPayload = JSON.stringify(envelope.payload);
  if (new TextEncoder().encode(serializedPayload).byteLength > MAX_ARCHIVE_BYTES) {
    throw new Error('Backup exceeds the 20 MB portable archive limit. No notes were restored.');
  }
  const checksum = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256, serializedPayload,
  );
  if (checksum !== envelope.sha256) throw new Error('Backup integrity check failed. No notes were restored.');
  await assertSmartDrawerBackupAccount(userId);
  let restored = 0, skipped = 0, recoveredAttachments=0;
  for (const row of envelope.payload.items) {
    // Recognize historical hashed restore IDs. Cloud primary keys are now account-scoped;
    // insert using the original ID so concurrent restore and tombstones share one identity.
    const localId = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      'buklod-drawer-restore-v1|' + userId + '|' + row.note.id,
    );
    const originalExists=await hasSmartDrawerRecord(userId, row.note.id);
    const historicalExists=!originalExists&&await hasSmartDrawerRecord(userId, localId);
    if(originalExists||historicalExists){
      const existingId=originalExists?row.note.id:localId;
      // Older archives lacked attachment IDs; never guess which existing file
      // a same-named attachment belongs to. Original absent notes can still restore.
      for(const asset of row.assets){
        if(asset.id&&await recoverSmartDrawerBackupAsset(userId,existingId,asset.id,asset.kind,asset.name,asset.mimeType,asset.contentBase64))recoveredAttachments++;
      }
      skipped++;continue;
    }
    const assets: SmartDrawerAsset[] = [];
    try {
      for (const asset of row.assets) {
        if(Platform.OS==='web'){
          const mime=asset.mimeType||'application/octet-stream';
          if(!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(mime))throw new Error('Invalid backup attachment type.');
          assets.push(await persistSmartDrawerAsset({
            userId,uri:'data:'+mime+';base64,'+asset.contentBase64,kind:asset.kind,mimeType:asset.mimeType,originalName:asset.name,
          }));
          continue;
        }
        const temp = FileSystem.cacheDirectory + Crypto.randomUUID() + '-' + safeName(asset.name ?? 'attachment.bin');
        await FileSystem.writeAsStringAsync(temp, asset.contentBase64, {
          encoding: FileSystem.EncodingType.Base64,
        });
        try {
          assets.push(await persistSmartDrawerAsset({
            userId, uri: temp, kind: asset.kind, mimeType: asset.mimeType,
            originalName: asset.name,
          }));
        } finally {
          await FileSystem.deleteAsync(temp, { idempotent: true }).catch(() => undefined);
        }
      }
      await commitSmartDrawerItem(userId, {
        ...row.note, id: row.note.id, revision: 0, assets, reminderIds: [], syncState: 'LOCAL_ONLY',
      });
      restored++;
    } catch (error) {
      for (const savedAsset of assets) await deleteSmartDrawerAsset(savedAsset);
      throw new Error('Restore stopped after ' + restored + ' notes. Existing notes were preserved. ' +
        (error instanceof Error ? error.message : 'Unknown file error'));
    }
  }
  return { restored, skipped, recoveredAttachments, canceled: false };
}
