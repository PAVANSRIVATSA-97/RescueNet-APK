import type { GeoPoint, Incident, LatLng } from './types';

export function pinLatLng(pin: Pick<Incident, 'location'>): LatLng | null {
  const c = pin.location?.coordinates;
  if (!c || typeof c[0] !== 'number' || typeof c[1] !== 'number') return null;
  return { latitude: c[1], longitude: c[0] };
}

/** Great-circle distance in km (same formula as the web app). */
/** People within this distance of an emergency get alerted and can help (same as the server). */
export const HELP_RADIUS_KM = 10;

export function toPoint(c: LatLng): GeoPoint {
  return { type: 'Point', coordinates: [c.longitude, c.latitude] };
}

export function distanceKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLon = ((b.longitude - a.longitude) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.latitude * Math.PI) / 180) * Math.cos((b.latitude * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 100) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}

export function timeAgo(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
