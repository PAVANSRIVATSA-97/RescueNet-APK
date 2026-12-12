import type { ObjectId } from 'mongodb';

export const CATEGORIES = ['medical', 'flood', 'fire', 'power', 'road', 'other'] as const;
export const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Severity = (typeof SEVERITIES)[number];
export type VerificationMethod = 'biometric' | 'pin';
export type IncidentStatus = 'active' | 'pending_confirmation' | 'resolved';

export const CATEGORY_LABELS: Record<Category, string> = {
  medical: 'Medical / Injury',
  flood: 'Flood / Water',
  fire: 'Fire / Hazard',
  power: 'Power Outage',
  road: 'Road Blocked',
  other: 'Other',
};

export interface GeoPoint {
  type: 'Point';
  coordinates: [number, number]; // [lng, lat]
}

/** Someone who tapped "Offer Help" on an incident. */
export interface HelperEntry {
  userId: ObjectId;
  name: string;
  phone: string;
  offeredAt: Date;
}

/** The helper who slid "Mark as Resolved" and is waiting for the requester to confirm. */
export interface ResolutionRequest {
  userId: ObjectId;
  name: string;
  requestedAt: Date;
}

export interface UserDoc {
  _id: ObjectId;
  name: string;
  email: string;
  emailVerified: boolean;
  phone: string; // E.164
  countryCode: string;
  pinHash: string; // scrypt$salt$hash
  biometricsEnabled: boolean;
  emergencyPinIds: ObjectId[];
  /** Expo push token of the phone signed in to this profile (one phone per profile). */
  expoPushToken?: string | null;
  /** Last GPS fix the phone reported; used to alert people within 10 km of a new emergency. */
  lastLocation?: (GeoPoint & { updatedAt: Date }) | null;
  // Security bookkeeping
  failedPinAttempts: number;
  pinLockedUntil: Date | null;
  /** Last "Forgot PIN" reset: email tokens issued before it can't reset again. */
  pinResetAt?: Date | null;
  tokenVersion: number; // bumped when the profile is set up again: older phones are signed out
  createdAt: Date;
  updatedAt: Date;
}

export interface IncidentDoc {
  _id: ObjectId;
  /** The requester (kept for older incidents and the userId index). */
  userId: ObjectId;
  // The fields below are missing on incidents created before the helper flow: use requesterOf() / helpersOf().
  requesterId?: ObjectId;
  helperId?: ObjectId | null;
  helpers?: HelperEntry[];
  resolutionRequestedBy?: ResolutionRequest | null;
  resolvedByHelper?: ResolutionRequest | null;
  /** Users sent the "Emergency Nearby" push (server-only; never returned by the API). */
  alertedUserIds?: ObjectId[];
  creatorSnapshot: { name: string; email: string; phone: string };
  title: string;
  category: Category;
  severity: Severity;
  description: string;
  address?: string;
  location: GeoPoint;
  status: IncidentStatus;
  resolvedAt: Date | null;
  verificationMethod: VerificationMethod | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EmailOtpDoc {
  _id: ObjectId;
  email: string;
  otpHash: string;
  attempts: number;
  sends: number;
  lastSentAt: Date;
  expiresAt: Date; // TTL index removes the document at this time
}

// ---- What the API returns ----

export function toUser(u: UserDoc) {
  return {
    id: u._id.toHexString(),
    name: u.name,
    email: u.email,
    emailVerified: u.emailVerified,
    phone: u.phone,
    countryCode: u.countryCode,
    biometricsEnabled: u.biometricsEnabled,
    emergencyPinIds: u.emergencyPinIds.map((id) => id.toHexString()),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

export const requesterOf = (i: IncidentDoc): ObjectId => i.requesterId ?? i.userId;
export const helpersOf = (i: IncidentDoc): HelperEntry[] => i.helpers ?? [];

const toRequest = (r: ResolutionRequest | null | undefined) =>
  r ? { userId: r.userId.toHexString(), name: r.name, requestedAt: r.requestedAt } : null;

/**
 * Public lists omit the requester's email and the helpers' phone numbers; the
 * requester's own view (includeEmail) has both, so they can call whoever is coming.
 */
export function toIncident(i: IncidentDoc, { includeEmail = false } = {}) {
  const { name, phone, email } = i.creatorSnapshot;
  return {
    id: i._id.toHexString(),
    userId: i.userId.toHexString(),
    requesterId: requesterOf(i).toHexString(),
    helperId: i.helperId ? i.helperId.toHexString() : null,
    helpers: helpersOf(i).map((h) => ({
      userId: h.userId.toHexString(),
      name: h.name,
      ...(includeEmail ? { phone: h.phone } : {}),
      offeredAt: h.offeredAt,
    })),
    resolutionRequestedBy: toRequest(i.resolutionRequestedBy),
    resolvedByHelper: toRequest(i.resolvedByHelper),
    creatorSnapshot: includeEmail ? { name, phone, email } : { name, phone },
    title: i.title,
    category: i.category,
    severity: i.severity,
    description: i.description,
    address: i.address ?? '',
    location: i.location,
    status: i.status,
    resolvedAt: i.resolvedAt,
    verificationMethod: i.verificationMethod,
    createdAt: i.createdAt,
    updatedAt: i.updatedAt,
  };
}
