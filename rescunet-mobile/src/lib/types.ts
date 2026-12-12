// Shapes returned by the standalone RescuNet API (rescunet-mobile/backend/, database rescunet_mobile).

export type Category = 'medical' | 'flood' | 'fire' | 'power' | 'road' | 'other';
export type Severity = 'low' | 'medium' | 'high' | 'critical';
/** pending_confirmation: a helper marked it resolved and the requester has not confirmed yet. */
export type IncidentStatus = 'active' | 'pending_confirmation' | 'resolved';
export type VerificationMethod = 'biometric' | 'pin';

export interface GeoPoint {
  type: 'Point';
  coordinates: [number, number]; // [longitude, latitude]
}

/** Someone who tapped "Offer Help". phone is only included in the requester's own view. */
export interface Helper {
  userId: string;
  name: string;
  phone?: string;
  offeredAt: string;
}

/** The helper who slid "Mark as Resolved". */
export interface ResolutionRequest {
  userId: string;
  name: string;
  requestedAt: string;
}

/** An emergency pin. */
export interface Incident {
  id: string;
  userId: string;
  /** The person who asked for help (same as userId). */
  requesterId: string;
  helperId: string | null;
  helpers: Helper[];
  resolutionRequestedBy: ResolutionRequest | null;
  resolvedByHelper: ResolutionRequest | null;
  /** Public lists include name and phone; the owner's own list also includes email. */
  creatorSnapshot: { name: string; phone: string; email?: string };
  title: string;
  category: Category;
  severity: Severity;
  description: string;
  address: string;
  location: GeoPoint;
  status: IncidentStatus;
  resolvedAt: string | null;
  verificationMethod: VerificationMethod | null;
  createdAt: string;
  updatedAt: string;
}

/** Body for POST /api/incidents (the creator comes from the owner token). */
export interface NewIncident {
  title: string;
  category: Category;
  severity: Severity;
  description: string;
  address: string;
  location: GeoPoint;
}

export interface LatLng {
  latitude: number;
  longitude: number;
}

/** The owner profile (never includes the PIN). */
export interface OwnerProfile {
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  phone: string; // E.164
  countryCode: string;
  biometricsEnabled: boolean;
}
