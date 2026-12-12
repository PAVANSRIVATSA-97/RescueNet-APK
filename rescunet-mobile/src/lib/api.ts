import type { GeoPoint, Incident, NewIncident, OwnerProfile } from './types';

/** The standalone RescuNet API (rescunet-mobile/backend/), deployed as the "rescunet-api" Vercel project. */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://rescunet-api.vercel.app').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(message: string, public status?: number, public offline = false) {
    super(message);
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Owner token, sent as "Authorization: Bearer". */
  token?: string | null;
  timeoutMs?: number;
}

async function request<T>(path: string, { method = 'GET', body, token, timeoutMs = 15000 }: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      signal: controller.signal,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch {
    throw new ApiError('Could not reach RescuNet. Check your connection.', undefined, true);
  } finally {
    clearTimeout(timer);
  }
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok || json?.success === false) {
    throw new ApiError(json?.message || `Request failed (${res.status})`, res.status);
  }
  return json as T;
}

const enc = encodeURIComponent;

interface ServerUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  phone: string;
  countryCode: string;
  biometricsEnabled: boolean;
}
const toProfile = (u: ServerUser): OwnerProfile => ({
  userId: u.id,
  name: u.name,
  email: u.email,
  emailVerified: u.emailVerified,
  phone: u.phone,
  countryCode: u.countryCode,
  biometricsEnabled: u.biometricsEnabled,
});

// ---- Incidents ----

/** Fills in fields that incidents created before the helper flow may lack. */
function normalize(i: Incident): Incident {
  return {
    ...i,
    requesterId: i.requesterId ?? i.userId,
    helperId: i.helperId ?? null,
    helpers: Array.isArray(i.helpers) ? i.helpers : [],
    resolutionRequestedBy: i.resolutionRequestedBy ?? null,
    resolvedByHelper: i.resolvedByHelper ?? null,
  };
}

/** GET /api/incidents?status=open: active and awaiting-confirmation pins, newest first. Resolved ones leave the map. */
export async function fetchIncidents(): Promise<Incident[]> {
  const body = await request<{ incidents: Incident[] }>('/api/incidents?status=open');
  return Array.isArray(body.incidents) ? body.incidents.map(normalize) : [];
}

/** POST /api/incidents: creates a pin under the signed-in owner. */
export async function createIncident(token: string, incident: NewIncident): Promise<Incident> {
  return normalize((await request<{ incident: Incident }>('/api/incidents', { method: 'POST', body: incident, token })).incident);
}

/** POST /api/incidents/:id/offer-help (anyone but the requester, within 10 km). */
export async function offerHelp(id: string, token: string, location?: GeoPoint): Promise<Incident> {
  const body = await request<{ incident: Incident }>(`/api/incidents/${enc(id)}/offer-help`, { method: 'POST', body: { location }, token });
  return normalize(body.incident);
}

/**
 * POST /api/incidents/:id/request-resolution: a helper slid "Mark as Resolved".
 * The incident becomes pending_confirmation and the requester gets an "Are You Safe?" push.
 */
export async function requestResolution(
  id: string,
  token: string,
  location?: GeoPoint,
): Promise<{ incident: Incident; requesterName: string; notified: boolean }> {
  const body = await request<{ incident: Incident; requesterName: string; notified: boolean }>(
    `/api/incidents/${enc(id)}/request-resolution`,
    { method: 'POST', body: { location }, token },
  );
  return { ...body, incident: normalize(body.incident) };
}

/** POST /api/incidents/:id/decline-resolution: the requester still needs help. */
export async function declineResolution(id: string, token: string): Promise<Incident> {
  return normalize((await request<{ incident: Incident }>(`/api/incidents/${enc(id)}/decline-resolution`, { method: 'POST', token })).incident);
}

/** POST /api/users/push-token: this phone's Expo push token and/or GPS position. */
export async function registerDevice(token: string, device: { expoPushToken?: string | null; location?: GeoPoint }): Promise<void> {
  await request('/api/users/push-token', { method: 'POST', body: device, token });
}

/** PATCH /api/incidents/:id/resolve, after the owner passed biometrics or the PIN check. */
export async function resolveIncident(
  id: string,
  token: string,
  proof: { verificationMethod: 'biometric' } | { verificationMethod: 'pin'; pinVerificationToken: string },
): Promise<Incident> {
  return normalize((await request<{ incident: Incident }>(`/api/incidents/${enc(id)}/resolve`, { method: 'PATCH', body: proof, token })).incident);
}

// ---- Email verification ----

/** signup: new profile (409 if the email has one). reset: "Forgot PIN" (404 if it has none). */
export function sendEmailOtp(email: string, purpose: 'signup' | 'reset' = 'signup') {
  return request<{ resendInSeconds: number; expiresInSeconds: number }>('/api/auth/send-email-otp', {
    method: 'POST',
    body: { email, purpose },
  });
}

export function verifyEmailOtp(email: string, code: string) {
  return request<{ emailVerificationToken: string; email: string }>('/api/auth/verify-email-otp', {
    method: 'POST',
    body: { email, code },
  });
}

// ---- Owner profile ----

export interface NewProfile {
  name: string;
  email: string;
  emailVerificationToken: string;
  phone: string; // E.164
  countryCode: string;
  pin: string;
  biometricsEnabled: boolean;
}

export async function createProfile(p: NewProfile): Promise<{ profile: OwnerProfile; ownerToken: string }> {
  const body = await request<{ user: ServerUser; ownerToken: string }>('/api/users/profile', { method: 'POST', body: p });
  return { profile: toProfile(body.user), ownerToken: body.ownerToken };
}

/** POST /api/users/login: an existing profile on this phone, checked by email + Security PIN. */
export async function login(email: string, pin: string): Promise<{ profile: OwnerProfile; ownerToken: string }> {
  const body = await request<{ user: ServerUser; ownerToken: string }>('/api/users/login', { method: 'POST', body: { email, pin } });
  return { profile: toProfile(body.user), ownerToken: body.ownerToken };
}

/** "Forgot PIN": with a verified email code, sets a new PIN and signs in (other phones are signed out). */
export async function resetPin(email: string, emailVerificationToken: string, newPin: string): Promise<{ profile: OwnerProfile; ownerToken: string }> {
  const body = await request<{ user: ServerUser; ownerToken: string }>('/api/users/login', {
    method: 'POST',
    body: { email, emailVerificationToken, newPin },
  });
  return { profile: toProfile(body.user), ownerToken: body.ownerToken };
}

/** The profile, every emergency pin this owner created, and the ones they offered help on. */
export async function getProfile(
  userId: string,
  token: string,
): Promise<{ profile: OwnerProfile; incidents: Incident[]; helped: Incident[] }> {
  const body = await request<{ user: ServerUser; incidents: Incident[]; helped?: Incident[] }>(`/api/users/profile/${enc(userId)}`, { token });
  return {
    profile: toProfile(body.user),
    incidents: (body.incidents ?? []).map(normalize),
    helped: (body.helped ?? []).map(normalize),
  };
}

export async function setBiometrics(userId: string, token: string, biometricsEnabled: boolean): Promise<OwnerProfile> {
  const body = await request<{ user: ServerUser }>(`/api/users/profile/${enc(userId)}`, {
    method: 'PATCH',
    body: { biometricsEnabled },
    token,
  });
  return toProfile(body.user);
}

/** POST /api/users/verify-pin → 5-minute pinVerificationToken for resolveIncident. */
export async function verifyPin(token: string, pin: string, incidentId?: string): Promise<string> {
  const body = await request<{ pinVerificationToken: string }>('/api/users/verify-pin', {
    method: 'POST',
    body: { pin, incidentId },
    token,
  });
  return body.pinVerificationToken;
}

export async function changePin(token: string, currentPin: string, newPin: string): Promise<void> {
  await request('/api/users/change-pin', { method: 'PATCH', body: { currentPin, newPin }, token });
}
