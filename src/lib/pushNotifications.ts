import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';
import { isBuklodConnectStandalone, isConnectStandaloneTransportKind } from '@/lib/buklodConnectStandalone';

Notifications.setNotificationHandler({
  handleNotification: async notification => {
    const kind = String(notification.request.content.data?.kind ?? '');
    // Suppress only routine PTT foreground cards. Closed-app PTT receive,
    // Priority and SOS continue through the existing transport pipeline.
    const show = kind !== 'ptt_incoming' && (!isBuklodConnectStandalone || isConnectStandaloneTransportKind(kind));
    return {
      shouldPlaySound: show && ['community_emergency', 'ptt_sos', 'ptt_priority'].includes(kind),
      shouldSetBadge: show,
      shouldShowBanner: show,
      shouldShowList: show,
    };
  },
});

/* PATCH_171C_TOKEN_CHANNEL_V2 */
export async function registerPushToken(userId: string) {
  if (Platform.OS === 'web') return null;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('buklod-activity-v2',{
      name:'BUKLOD Activity Alerts',
      importance:Notifications.AndroidImportance.MAX,
      
      vibrationPattern:[0,250,250,250],
      enableVibrate:true,
      showBadge:true
    });
  }

  const existing = await Notifications.getPermissionsAsync();
  let status = existing.status;

  if (status !== 'granted') {
    const requested = await Notifications.requestPermissionsAsync();
    status = requested.status;
  }

  if (status !== 'granted') {
    return null;
  }

  const projectId =
    Constants?.expoConfig?.extra?.eas?.projectId ??
    Constants?.easConfig?.projectId;

  if (!projectId) {
    console.warn('BUKLOD: Expo EAS projectId not found. Push token registration skipped.');
    return null;
  }

  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;

  /* PATCH_171H_DEVICE_TOKEN_CLAIM_RPC
 * A physical Expo token can survive account switches on the same device.
 * Claim it through a narrow authenticated SECURITY DEFINER RPC instead of
 * trying to update another user's RLS-protected row directly.
 */
let { error } = await (supabase as any).rpc(
    'claim_device_token_for_project_v1',
    {
      p_expo_push_token: token,
      p_platform: Platform.OS,
      p_project_id: projectId,
    }
  );

  if (error && (error.code === 'PGRST202' || error.code === '42883')) {
    const legacy = await supabase.rpc('claim_device_token', { p_expo_push_token: token, p_platform: Platform.OS });
    error = legacy.error;
  }
  if (error) {
    console.warn('BUKLOD: Could not save Expo push token:', error.message);
    return null;
  }

  return token;
}

export function attachNotificationListeners(
  onReceived?: (notification: Notifications.Notification) => void,
  onResponse?: (response: Notifications.NotificationResponse) => void,
) {
  const received = Notifications.addNotificationReceivedListener((notification) => {
    onReceived?.(notification);
  });

  const response = Notifications.addNotificationResponseReceivedListener((event) => {
    onResponse?.(event);
  });

  return () => {
    received.remove();
    response.remove();
  };
}
