import type { LatLng } from './types';

/**
 * Address search-as-you-type via Photon (photon.komoot.io): free, no key,
 * OpenStreetMap data, built for autocomplete. (Nominatim's usage policy
 * forbids client-side autocomplete, so it is not used here.)
 * Fair use: callers debounce, cancel stale requests, and results are cached.
 */
const PHOTON_URL = 'https://photon.komoot.io/api/';
const HEADERS = { 'User-Agent': 'RescuNet/1.0 (+https://rescunet.vercel.app)' };

export interface PlaceSuggestion {
  id: string;
  title: string;
  subtitle: string;
  /** Full single-line address to store on the pin. */
  label: string;
  coords: LatLng;
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    name?: string;
    housenumber?: string;
    street?: string;
    district?: string;
    city?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };
}

const cache = new Map<string, PlaceSuggestion[]>();

function toSuggestion(f: PhotonFeature, query: string): PlaceSuggestion {
  const p = f.properties;
  // A matched road comes back as { osm_key: "highway", name: "<street>" } with no street field.
  const isRoad = p.osm_key === 'highway';
  const street = p.street ?? (isRoad ? p.name : undefined);
  const place = isRoad ? undefined : p.name; // POI / building name, if any
  // Photon often matches the street but not the house number; keep the number the user typed.
  const typedNumber = /^\s*(\d+[a-zA-Z]?)\s+\S/.exec(query)?.[1];
  const number = p.housenumber ?? (street ? typedNumber : undefined);
  const streetLine = street ? [number, street].filter(Boolean).join(' ') : '';
  const locality = [p.district, p.city ?? p.county, p.state, p.postcode, p.country].filter(Boolean) as string[];
  const title = place || streetLine || locality[0] || '';
  const rest = [place ? streetLine : '', ...locality].filter((x) => x && x !== title);
  const subtitle = [...new Set(rest)].join(', ');
  return {
    id: `${p.osm_type ?? ''}${p.osm_id ?? f.geometry.coordinates.join(',')}`,
    title,
    subtitle,
    label: [title, subtitle].filter(Boolean).join(', '),
    coords: { latitude: f.geometry.coordinates[1], longitude: f.geometry.coordinates[0] },
  };
}

export async function searchPlaces(query: string, near: LatLng | null, signal?: AbortSignal): Promise<PlaceSuggestion[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  const bias = near ? `&lat=${near.latitude.toFixed(3)}&lon=${near.longitude.toFixed(3)}&zoom=12&location_bias_scale=0.5` : '';
  const key = q.toLowerCase() + bias;
  const hit = cache.get(key);
  if (hit) return hit;

  const res = await fetch(`${PHOTON_URL}?limit=5&q=${encodeURIComponent(q)}${bias}`, { headers: HEADERS, signal });
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) return []; // rate-limited or down: no suggestions
  const body = (await res.json()) as { features?: PhotonFeature[] };
  const seen = new Set<string>();
  const results = (body.features ?? [])
    .map((f) => toSuggestion(f, q))
    .filter((s) => (seen.has(s.label) ? false : (seen.add(s.label), true)));
  cache.set(key, results);
  return results;
}
