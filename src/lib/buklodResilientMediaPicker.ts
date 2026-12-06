import { Alert, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

/** Offer a user-controlled alternative before entering Android's system
 * Photo Picker: provider-level unavailable dialogs can be swallowed by the
 * picker and return cancellation rather than a rejected JS promise.
 * The legacy route still returns Expo's native media metadata. It is not
 * a raw-file bypass for duration, MIME, or existing upload validation.
 */
export function chooseAndroidMediaSource(): Promise<boolean | null> {
  if (Platform.OS !== 'android') return Promise.resolve(false);
  return new Promise(resolve => {
    Alert.alert(
      'Choose media source',
      'Use the photo picker, or try another gallery/files provider if a cloud photo or video is unavailable.',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
        { text: 'Gallery / Files', onPress: () => resolve(true) },
        { text: 'Photo Picker', onPress: () => resolve(false) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    );
  });
}

/** No extra permissions, no automatic reopening after deliberate cancel,
 * and no await before opening the web browser's user-gesture file dialog.
 */
export async function launchResilientMediaLibrary(
  options: ImagePicker.ImagePickerOptions,
): Promise<ImagePicker.ImagePickerResult> {
  if (Platform.OS !== 'android') {
    return ImagePicker.launchImageLibraryAsync(options);
  }
  const legacy = await chooseAndroidMediaSource();
  if (legacy === null) return { canceled: true, assets: null };
  try {
    return await ImagePicker.launchImageLibraryAsync({ ...options, legacy });
  } catch (error) {
    if (!legacy) {
      try {
        return await ImagePicker.launchImageLibraryAsync({ ...options, legacy: true });
      } catch {
        // Native picker providers both failed; leave the existing draft intact.
      }
    }
    Alert.alert('Media unavailable', 'Open the photo or video in Gallery or Google Photos, download a local copy, then try Gallery / Files again.');
    return { canceled: true, assets: null };
  }
}
