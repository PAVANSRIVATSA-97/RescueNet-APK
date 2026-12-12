import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { isCategory, isSeverity } from './categories';
import type { Category, NewIncident, OwnerProfile, Severity } from './types';

const KEYS = {
  theme: 'rescunet.theme',
  draft: 'rescunet.draft',
  outbox: 'rescunet.outbox',
  // SecureStore (device keychain / keystore):
  owner: 'rescunet.owner', // { userId, name, biometricsEnabled }
  ownerContact: 'rescunet.owner_contact', // { email, emailVerified, phone, countryCode }
  ownerToken: 'rescunet.owner_token',
  legacyIdentity: 'rescunet.identity', // pre-profile contact details, removed on setup
  lastEmail: 'rescunet.last_email', // set on log out: onboarding opens on "Sign in" with it filled in
} as const;

async function getJSON<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const setJSON = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value));

// ---- Theme preference ----
export type ThemePref = 'system' | 'light' | 'dark';
export const loadThemePref = async (): Promise<ThemePref> => {
  const v = await AsyncStorage.getItem(KEYS.theme);
  return v === 'light' || v === 'dark' ? v : 'system';
};
export const saveThemePref = (p: ThemePref) => AsyncStorage.setItem(KEYS.theme, p);

// ---- Report draft (autosaved) ----
export interface Draft {
  severity: Severity;
  category: Category;
  title: string;
  description: string;
  address: string;
  coords: { latitude: number; longitude: number } | null;
  updatedAt: string;
}
/** Drafts saved by older app versions used other field names; keep only what still fits. */
export async function loadDraft(): Promise<Partial<Draft> | null> {
  const d = await getJSON<Record<string, unknown> | null>(KEYS.draft, null);
  if (!d) return null;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    ...(isSeverity(d.severity) ? { severity: d.severity } : {}),
    ...(isCategory(d.category) ? { category: d.category } : {}),
    title: str(d.title),
    description: str(d.description),
    address: str(d.address),
    coords: (d.coords as Draft['coords']) ?? null,
    updatedAt: str(d.updatedAt),
  };
}
export const saveDraft = (d: Draft) => setJSON(KEYS.draft, d);
export const clearDraft = () => AsyncStorage.removeItem(KEYS.draft);

// ---- Outbox: reports that failed to send (e.g. offline) ----
export interface OutboxItem {
  localId: string;
  incident: NewIncident;
  queuedAt: string;
  lastError?: string;
}
export async function loadOutbox(): Promise<OutboxItem[]> {
  const items = await getJSON<OutboxItem[]>(KEYS.outbox, []);
  // Drop items queued by older app versions for the previous backend.
  return Array.isArray(items) ? items.filter((i) => i?.incident && isCategory(i.incident.category)) : [];
}
export const saveOutbox = (items: OutboxItem[]) => setJSON(KEYS.outbox, items);

// ---- Owner session (SecureStore) ----
export interface OwnerSession {
  profile: OwnerProfile;
  token: string;
}

export async function loadOwnerSession(): Promise<OwnerSession | null> {
  try {
    const [owner, contact, token] = await Promise.all([
      SecureStore.getItemAsync(KEYS.owner),
      SecureStore.getItemAsync(KEYS.ownerContact),
      SecureStore.getItemAsync(KEYS.ownerToken),
    ]);
    if (!owner || !contact || !token) return null;
    return { profile: { ...JSON.parse(contact), ...JSON.parse(owner) } as OwnerProfile, token };
  } catch {
    return null;
  }
}

export async function saveOwnerSession({ profile, token }: OwnerSession): Promise<void> {
  const { userId, name, biometricsEnabled, email, emailVerified, phone, countryCode } = profile;
  await Promise.all([
    SecureStore.setItemAsync(KEYS.owner, JSON.stringify({ userId, name, biometricsEnabled })),
    SecureStore.setItemAsync(KEYS.ownerContact, JSON.stringify({ email, emailVerified, phone, countryCode })),
    SecureStore.setItemAsync(KEYS.ownerToken, token),
    SecureStore.deleteItemAsync(KEYS.legacyIdentity),
  ]);
}

export async function clearOwnerSession(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEYS.owner),
    SecureStore.deleteItemAsync(KEYS.ownerContact),
    SecureStore.deleteItemAsync(KEYS.ownerToken),
  ]);
}

// ---- Last signed-out email (log out → sign-in screen) ----
export async function loadLastEmail(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(KEYS.lastEmail);
  } catch {
    return null;
  }
}
export async function saveLastEmail(email: string | null): Promise<void> {
  if (email) await SecureStore.setItemAsync(KEYS.lastEmail, email);
  else await SecureStore.deleteItemAsync(KEYS.lastEmail);
}
