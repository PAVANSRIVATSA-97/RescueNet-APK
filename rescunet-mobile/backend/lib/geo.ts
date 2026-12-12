import { HttpError } from './http';
import type { GeoPoint, UserDoc } from './types';
import * as v from './validate';

/** People within this distance of an emergency are alerted and may help. */
export const HELP_RADIUS_KM = 10;
export const EARTH_RADIUS_KM = 6378.1;

/** Great-circle distance in km between two GeoJSON points. */
export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const [lng1, lat1] = a.coordinates;
  const [lng2, lat2] = b.coordinates;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * The helper's position: the location sent with this request, or else the last
 * one their phone reported. Throws unless they are within HELP_RADIUS_KM of the incident.
 */
export function requireNearby(user: UserDoc, sent: unknown, incidentLocation: GeoPoint): GeoPoint {
  const here = sent !== undefined && sent !== null ? v.point(sent) : user.lastLocation ?? null;
  if (!here) throw new HttpError(400, 'Turn on location so RescuNet can check you are within 10 km of this emergency.');
  if (distanceKm(here, incidentLocation) > HELP_RADIUS_KM) {
    throw new HttpError(403, `You need to be within ${HELP_RADIUS_KM} km of this emergency to help.`);
  }
  return { type: 'Point', coordinates: here.coordinates };
}
