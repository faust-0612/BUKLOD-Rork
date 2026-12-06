import { Alert, Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { chooseAndroidMediaSource, launchResilientMediaLibrary } from '../src/lib/buklodResilientMediaPicker';

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  Alert: { alert: jest.fn() },
}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));

const alert = Alert.alert as jest.Mock;
const launch = ImagePicker.launchImageLibraryAsync as jest.Mock;
const canceled = { canceled: true, assets: null };
const selected = { canceled: false, assets: [{ uri: 'file:///video.mp4', type: 'video', duration: 25000, width: 1280, height: 720 }] };

beforeEach(() => {
  jest.clearAllMocks();
  (Platform as any).OS = 'android';
  launch.mockReset();
});

test('alternative provider preserves picker options and native video metadata', async () => {
  launch.mockResolvedValueOnce(selected);
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['videos'], videoMaxDuration: 30, quality: 1 };
  const pending = launchResilientMediaLibrary(options);
  alert.mock.calls[0][2][1].onPress();
  expect(await pending).toBe(selected);
  expect(launch).toHaveBeenCalledWith({ ...options, legacy: true });
});

test('system cancellation never reopens a picker automatically', async () => {
  launch.mockResolvedValueOnce(canceled);
  const pending = launchResilientMediaLibrary({ mediaTypes: ['images'] });
  alert.mock.calls[0][2][2].onPress();
  expect(await pending).toEqual(canceled);
  expect(launch).toHaveBeenCalledTimes(1);
});

test('system rejection tries legacy once', async () => {
  launch.mockRejectedValueOnce(new Error('provider unavailable')).mockResolvedValueOnce(selected);
  const pending = launchResilientMediaLibrary({ mediaTypes: ['videos'] });
  alert.mock.calls[0][2][2].onPress();
  expect(await pending).toBe(selected);
  expect(launch.mock.calls.map(call => call[0].legacy)).toEqual([false, true]);
});

test('legacy failure explains recovery without launching again', async () => {
  launch.mockRejectedValueOnce(new Error('provider unavailable'));
  const pending = launchResilientMediaLibrary({ mediaTypes: ['videos'] });
  alert.mock.calls[0][2][1].onPress();
  expect(await pending).toEqual(canceled);
  expect(launch).toHaveBeenCalledTimes(1);
  expect(alert.mock.calls[1][0]).toBe('Media unavailable');
});

test('dialog dismissal is a real cancel', async () => {
  const pending = chooseAndroidMediaSource();
  alert.mock.calls[0][3].onDismiss();
  expect(await pending).toBeNull();
  expect(launch).not.toHaveBeenCalled();
});

test.each(['ios', 'web'])('preserves direct %s path and options', async os => {
  (Platform as any).OS = os;
  launch.mockResolvedValueOnce(selected);
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['videos'] };
  const pending = launchResilientMediaLibrary(options);
  expect(launch).toHaveBeenCalledWith(options);
  expect(await pending).toBe(selected);
  expect(alert).not.toHaveBeenCalled();
});
