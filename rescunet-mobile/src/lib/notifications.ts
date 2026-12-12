import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';

/** Android channels. The server sends pushes to these ids; a push to a channel missing on the phone is not shown. */
export const CHANNELS = { alerts: 'emergency-alerts', safety: 'safety-verification' } as const;

/**
 * What a RescuNet push asks the app to do when tapped. INCIDENT_RESOLVED replaces the
 * "Emergency Nearby" alert (same Android tag) on phones that were alerted but did not help.
 */
export type PushAction = 'VIEW_INCIDENT' | 'VERIFY_SAFETY' | 'INCIDENT_UPDATE' | 'HELP_THANKS' | 'INCIDENT_RESOLVED';

export interface PushData {
  incidentId: string;
  action: PushAction;
  helperName?: string;
}

const ACTIONS: PushAction[] = ['VIEW_INCIDENT', 'VERIFY_SAFETY', 'INCIDENT_UPDATE', 'HELP_THANKS', 'INCIDENT_RESOLVED'];

// Show RescuNet pushes as heads-up banners even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let setup: Promise<boolean> | null = null;

/** Creates the Android channels and asks for notification permission (once per launch). */
export function setupNotifications(): Promise<boolean> {
  setup ??= (async () => {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNELS.safety, {
        name: 'Safety confirmations',
        description: 'Asks you to confirm you are safe when a helper marks your emergency resolved.',
        importance: AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#16A34A',
        lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
      });
      await Notifications.setNotificationChannelAsync(CHANNELS.alerts, {
        name: 'Emergencies near you',
        description: 'New emergencies within 10 km, and updates on emergencies you are part of.',
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 400, 200, 400],
        lightColor: '#DC2626',
        lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
      });
    }
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    if (!current.canAskAgain) return false;
    return (await Notifications.requestPermissionsAsync()).granted;
  })().catch(() => {
    setup = null;
    return false;
  });
  return setup;
}

/** The EAS project id: needed for Expo push tokens (set by app.config.ts from EAS_PROJECT_ID). */
function projectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? undefined;
}

/**
 * This phone's Expo push token, or null when push is unavailable: permission
 * denied, no EAS project id configured, or Expo Go on Android (which has no
 * remote push since SDK 53; the app falls back to refreshing every 30 seconds).
 */
export async function getExpoPushToken(): Promise<string | null> {
  if (Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return null;
  const id = projectId();
  if (!id || !(await setupNotifications())) return null;
  try {
    return (await Notifications.getExpoPushTokenAsync({ projectId: id })).data;
  } catch {
    return null;
  }
}

/**
 * Removes RescuNet notifications from the tray that are out of date: alerts for emergencies
 * that are no longer open, "Are You Safe?" for ones no longer waiting, and "Resolved" notices
 * (the app is open, so they were seen). `openStatus(id)` is the emergency's status if it is
 * still on the map, else undefined. `keep` is a notification that just arrived. Best effort.
 */
export async function clearStaleNotifications(openStatus: (incidentId: string) => string | undefined, keep?: string): Promise<void> {
  try {
    const shown = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      shown.map((n) => {
        const data = pushData(n);
        if (!data || n.request.identifier === keep) return null;
        const status = openStatus(data.incidentId);
        const stale =
          data.action === 'INCIDENT_RESOLVED' ||
          (data.action === 'VERIFY_SAFETY' && status !== 'pending_confirmation') ||
          ((data.action === 'VIEW_INCIDENT' || data.action === 'INCIDENT_UPDATE') && !status);
        return stale ? Notifications.dismissNotificationAsync(n.request.identifier).catch(() => {}) : null;
      }),
    );
  } catch {
    /* not critical */
  }
}

export function pushData(notification: Notifications.Notification | null | undefined): PushData | null {
  const data = notification?.request.content.data as Partial<PushData> | undefined;
  return data && ACTIONS.includes(data.action as PushAction) && typeof data.incidentId === 'string'
    ? { incidentId: data.incidentId, action: data.action as PushAction, helperName: typeof data.helperName === 'string' ? data.helperName : undefined }
    : null;
}
