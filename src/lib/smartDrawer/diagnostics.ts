import { Platform } from 'react-native';

import {
  getSmartDrawerSummary,
  getSmartDrawerMigrationWarning,
} from './localStore';

export type SmartDrawerDiagnostics = {
  storeMode: 'PRIVATE_CLOUD';
  activeCount: number;
  dueSoonCount: number;
  overdueCount: number;
  activeListCount: number;
  localOnlyCount: number;
  notificationPermission:
    | 'granted'
    | 'denied'
    | 'undetermined'
    | 'unsupported'
    | 'unknown';
  cloudSync: 'ENABLED';
};

export async function getSmartDrawerDiagnostics(
  userId: string,
): Promise<SmartDrawerDiagnostics> {
  const summary = await getSmartDrawerSummary(userId);
  const recoveryPending=!!getSmartDrawerMigrationWarning(userId);

  let notificationPermission:
    SmartDrawerDiagnostics['notificationPermission'] =
      Platform.OS === 'web'
        ? 'unsupported'
        : 'unknown';

  if (Platform.OS !== 'web') {
    try {
      const Notifications =
        await import('expo-notifications');
      const permission =
        await Notifications.getPermissionsAsync();

      notificationPermission =
        permission.status === 'granted'
          ? 'granted'
          : permission.status === 'denied'
            ? 'denied'
            : 'undetermined';
    } catch {
      notificationPermission = 'unknown';
    }
  }

  return {
    storeMode:'PRIVATE_CLOUD',
    activeCount: summary.totalActive,
    dueSoonCount: summary.dueSoon,
    overdueCount: summary.overdue,
    activeListCount: summary.activeLists,
    localOnlyCount: recoveryPending ? 1 : 0,
    notificationPermission,
    cloudSync: 'ENABLED',
  };
}
