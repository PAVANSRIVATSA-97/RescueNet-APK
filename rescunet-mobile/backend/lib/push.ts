// Free push notifications through Expo's push service (no Firebase server code needed).
// https://docs.expo.dev/push-notifications/sending-notifications/
import { collections } from './db';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const MAX_PER_REQUEST = 100;

export const PUSH_TOKEN_RE = /^Expo(nent)?PushToken\[[^\]\s]{1,200}\]$/;

/** Android notification channels the app creates on the phone (a push to a missing channel is not shown). */
export const CHANNELS = { alerts: 'emergency-alerts', safety: 'safety-verification' } as const;

export type PushAction = 'VIEW_INCIDENT' | 'VERIFY_SAFETY' | 'INCIDENT_UPDATE' | 'HELP_THANKS' | 'INCIDENT_RESOLVED';

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: { incidentId: string; action: PushAction } & Record<string, string>;
  channelId: (typeof CHANNELS)[keyof typeof CHANNELS];
  priority?: 'default' | 'normal' | 'high';
  sound?: 'default';
  /**
   * Android: a notification with the same tag replaces the one already on the phone, even
   * while the app is closed. Every push about one emergency uses incidentTag(id), so a phone
   * shows one notification per emergency with its latest news ("Emergency Nearby" →
   * "Resolved", "Are You Safe?" → …).
   */
  tag?: string;
}

/** The Android notification tag shared by every push about one emergency. */
export const incidentTag = (incidentId: string) => `incident-${incidentId}`;
/** "Are You Safe?" keeps its own tag, so a later "Help is on the way" can't replace the question. */
export const safetyTag = (incidentId: string) => `incident-${incidentId}-safety`;

interface Ticket {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
}

/** For tests: with PUSH_DRY_RUN=1 messages are collected here instead of sent. */
export const sentPushes: PushMessage[] = [];

/**
 * Sends the messages and returns how many Expo accepted. Never throws: a failed
 * push must not fail the request that triggered it. Tokens Expo reports as
 * DeviceNotRegistered are removed from their profiles.
 */
export async function sendPush(messages: PushMessage[]): Promise<number> {
  const valid = messages
    .filter((m) => PUSH_TOKEN_RE.test(m.to))
    .map((m) => ({ priority: 'high' as const, sound: 'default' as const, ...m }));
  if (!valid.length) return 0;
  if (process.env.PUSH_DRY_RUN === '1') {
    sentPushes.push(...valid);
    return valid.length;
  }

  let accepted = 0;
  const dead: string[] = [];
  for (let i = 0; i < valid.length; i += MAX_PER_REQUEST) {
    const chunk = valid.slice(i, i + MAX_PER_REQUEST);
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          // Only needed if "enhanced push security" is turned on for the Expo project.
          ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}),
        },
        body: JSON.stringify(chunk),
        signal: AbortSignal.timeout(6000),
      });
      const json = (await res.json().catch(() => null)) as { data?: Ticket[]; errors?: unknown } | null;
      if (!res.ok || !Array.isArray(json?.data)) {
        console.error('Expo push rejected the request:', res.status, JSON.stringify(json?.errors ?? null));
        continue;
      }
      json.data.forEach((t, k) => {
        if (t.status === 'ok') accepted++;
        else if (t.details?.error === 'DeviceNotRegistered') dead.push(chunk[k].to);
        else console.error('Expo push ticket error:', t.details?.error ?? t.message);
      });
    } catch (err) {
      console.error('Expo push failed:', err instanceof Error ? err.message : err);
    }
  }
  if (dead.length) {
    try {
      const { users } = await collections();
      await users.updateMany({ expoPushToken: { $in: dead } }, { $set: { expoPushToken: null } });
    } catch (err) {
      console.error('Could not clear dead push tokens:', err instanceof Error ? err.message : err);
    }
  }
  return accepted;
}

/** One push to one user, if their phone registered a token. */
export async function pushToUser(token: string | null | undefined, message: Omit<PushMessage, 'to'>): Promise<boolean> {
  return token ? (await sendPush([{ ...message, to: token }])) > 0 : false;
}
