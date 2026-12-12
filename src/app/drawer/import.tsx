import { launchResilientMediaLibrary } from '@/lib/buklodResilientMediaPicker';
import React, {
  useState,
} from 'react';
import {
  ActivityIndicator,
  Platform,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Crypto from 'expo-crypto';
import { getGenesisNativeFoundation } from '@/features/season2/genesis/genesisNativeFoundation';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ensureImagePickerLibraryAccess,
} from '@/lib/buklodImagePickerAccess';
import {
  persistSmartDrawerAsset,
  deleteSmartDrawerAsset,
  isSupportedSmartDrawerImport,
} from '@/lib/smartDrawer/assets';
import {
  commitSmartDrawerItem,
} from '@/lib/smartDrawer/service';
import { useAuth } from '@/providers/AuthProvider';

type Picked = {
  id: string;
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
};

export default function SmartDrawerImport() {
  const { user } = useAuth();
  const ownerRef=React.useRef(user?.id);
  ownerRef.current=user?.id;
  React.useEffect(()=>{setItems([]);setNotice('');},[user?.id]);
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const fileProviderAvailable = Platform.OS === 'web' || getGenesisNativeFoundation().documentPicker;

  const choose = async () => {
    setNotice('');

    const allowed = Platform.OS==='web' || await ensureImagePickerLibraryAccess(
      ImagePicker.requestMediaLibraryPermissionsAsync,
    );

    if (!allowed) {
      setNotice(
        'Storage permission is needed to import images. Your existing Drawer items were not affected.',
      );
      return;
    }

    const owner=user?.id;
    const result =
      await launchResilientMediaLibrary({
        mediaTypes: ['images'] as any,
        allowsMultipleSelection: true,
        selectionLimit: 10,
        quality: 0.9,
      });

    if (result.canceled||ownerRef.current!==owner) return;

    setItems(
      result.assets.map(asset => ({
        id: Crypto.randomUUID(),
        uri: asset.uri,
        fileName: asset.fileName,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
      })),
    );
  };

  /** Browser/native file-provider pick. The authenticated cloud stores confirmed imports. */
  const chooseFiles = async () => {
    if (busy || !fileProviderAvailable) return;
    const owner=user?.id;
    setNotice('');
    try {
      // Lazy import prevents old staging runtimes from loading an unverified native bridge.
      const DocumentPicker = await import('expo-document-picker');
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*'],
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled||ownerRef.current!==owner) return;
      const accepted = result.assets.slice(0, 10)
        .filter(file => isSupportedSmartDrawerImport(file.mimeType, file.name))
        .filter(file => !file.size || file.size <= 15 * 1024 * 1024);
      setItems(accepted.map(file => ({
        id: Crypto.randomUUID(),
        uri: file.uri, fileName: file.name, mimeType: file.mimeType,
      })));
      setNotice(accepted.length
        ? 'Selected files will be saved to your private online Drawer.'
        : 'Select a PDF/image under 15 MB.');
    } catch {
      setNotice('File provider is unavailable. Saved Drawer items are unchanged.');
    }
  };

  const save = async () => {
    if (!user?.id || !items.length || busy) return;
    setBusy(true);
    setNotice('');

    let saved = 0;

    try {
      for (const picked of items) {
        if(ownerRef.current!==user.id)throw new Error('Account changed. Import stopped.');
        const asset = await persistSmartDrawerAsset({
          userId: user.id,
          id: picked.id,
          uri: picked.uri,
          kind: 'IMPORT',
          mimeType: picked.mimeType,
          width: picked.width,
          height: picked.height,
          originalName: picked.fileName,
        });

        try {
          if(ownerRef.current!==user.id)throw new Error('Account changed. Import stopped.');
          await commitSmartDrawerItem(
            user.id,
            {
              id: picked.id,
              revision: 0,
              title: picked.fileName?.replace(/\.[^.]+$/, '') || 'Imported File',
              body: '',
              extractedText: '',
              type: 'DOCUMENT',
              assets: [asset],
              status: 'ACTIVE',
              syncState: 'LOCAL_ONLY',
            },
          );
          saved += 1;
          if(ownerRef.current===user.id)setItems(current=>current.filter(file=>file.id!==picked.id));
          await deleteSmartDrawerAsset(asset);
        } catch (error) {
          // The original provider file is untouched. Delete only our orphaned copy.
          await deleteSmartDrawerAsset(asset);
          throw error;
        }
      }

      setNotice(
        `${saved} item${saved === 1 ? '' : 's'} saved to your private online Drawer.`,
      );

      setTimeout(() => {
        if(ownerRef.current===user.id)router.replace('/drawer' as any);
      }, 900);
    } catch (error) {
      setNotice(
        `Import stopped after ${saved} saved item${saved === 1 ? '' : 's'}. ${error instanceof Error ? error.message : 'The remaining image could not be saved.'}`,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View
      style={[
        styles.screen,
        {
          paddingTop: insets.top,
          paddingBottom: Math.max(16, insets.bottom),
        },
      ]}
    >
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          accessibilityLabel="Back"
          style={styles.headerButton}
        >
          <MaterialCommunityIcons
            name="arrow-left"
            size={22}
            color="#173B63"
          />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>
            Import Photos or Files
          </Text>
          <Text style={styles.subtitle}>
            Use Gallery or your device file provider (Drive when supported).
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
      >
        <Pressable
          onPress={() => void choose()}
          style={styles.pickButton}
        >
          <MaterialCommunityIcons
            name="image-multiple-outline"
            size={22}
            color="#0A6EBD"
          />
          <Text style={styles.pickText}>
            Choose Photos
          </Text>
        </Pressable>

        {fileProviderAvailable ? <Pressable onPress={() => void chooseFiles()} disabled={busy}
          accessibilityRole="button" accessibilityLabel="Choose PDF or images from device files"
          style={[styles.pickButton, { marginTop: 8 }]}>
          <MaterialCommunityIcons name="file-document-outline" size={22} color="#0A6EBD" />
          <Text style={styles.pickText}>Choose Files / Drive Provider</Text>
        </Pressable> : null}
        {items.length ? (
          <View style={styles.grid}>
            {items.map((item, index) => (
              <View
                key={`${item.uri}:${index}`}
                style={styles.thumbWrap}
              >
                {item.mimeType === 'application/pdf' || /\.pdf$/i.test(item.fileName ?? '')
                  ? <View style={[styles.thumb, { alignItems: 'center', justifyContent: 'center' }]}>
                      <MaterialCommunityIcons name="file-pdf-box" size={36} color="#AE4848" />
                      <Text numberOfLines={2} style={{ color: '#294D6B', fontSize: 10 }}>
                        {item.fileName || 'PDF'}
                      </Text>
                    </View>
                  : <Image source={{ uri: item.uri }} style={styles.thumb} />}
                <View style={styles.selected}>
                  <MaterialCommunityIcons
                    name="check"
                    size={14}
                    color="#FFFFFF"
                  />
                </View>
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.empty}>
            <MaterialCommunityIcons
              name="image-search-outline"
              size={38}
              color="#87A3B9"
            />
            <Text style={styles.emptyTitle}>
              No files selected
            </Text>
            <Text style={styles.emptyText}>
              Screenshots, receipts, appointment cards and document photos can all be saved.
            </Text>
          </View>
        )}

        {!!notice && (
          <View style={styles.notice}>
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <Text style={styles.count}>
          {items.length} selected
        </Text>
        <Pressable
          disabled={!items.length || busy}
          onPress={() => void save()}
          style={[
            styles.importButton,
            (!items.length || busy) && styles.disabled,
          ]}
        >
          {busy ? (
            <ActivityIndicator
              size="small"
              color="#FFFFFF"
            />
          ) : (
            <MaterialCommunityIcons
              name="tray-arrow-down"
              size={18}
              color="#FFFFFF"
            />
          )}
          <Text style={styles.importText}>
            {busy ? 'Importing…' : 'Import'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#F7FAFD',
  },
  header: {
    minHeight: 68,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E9F1',
  },
  headerButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: '#173B63',
    fontSize: 18,
    fontWeight: '900',
  },
  subtitle: {
    marginTop: 2,
    color: '#71869A',
    fontSize: 10.5,
  },
  content: {
    padding: 14,
  },
  pickButton: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#CFE0EC',
    backgroundColor: '#EAF4FC',
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickText: {
    color: '#0A6EBD',
    fontWeight: '900',
    fontSize: 12,
  },
  grid: {
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  thumbWrap: {
    width: '31%',
    aspectRatio: 1,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#E7EEF4',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  selected: {
    position: 'absolute',
    right: 5,
    top: 5,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#0B70C9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: 7,
  },
  emptyTitle: {
    color: '#294D6B',
    fontWeight: '900',
    fontSize: 14,
  },
  emptyText: {
    maxWidth: 300,
    color: '#74889A',
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
  },
  notice: {
    marginTop: 12,
    borderRadius: 12,
    backgroundColor: '#EEF5FA',
    padding: 11,
  },
  noticeText: {
    color: '#36566F',
    fontSize: 11,
    lineHeight: 16,
  },
  footer: {
    paddingHorizontal: 14,
    paddingTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  count: {
    flex: 1,
    color: '#667D91',
    fontSize: 11,
    fontWeight: '800',
  },
  importButton: {
    minWidth: 130,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: '#0B70C9',
    flexDirection: 'row',
    gap: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.48,
  },
  importText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 12,
  },
});
