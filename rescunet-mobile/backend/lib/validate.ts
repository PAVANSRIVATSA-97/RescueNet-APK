import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max';
import { HttpError } from './http';
import { CATEGORIES, SEVERITIES, type Category, type Severity } from './types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PIN_RE = /^\d{4,6}$/;

export function email(value: unknown): string {
  const e = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!e || e.length > 254 || !EMAIL_RE.test(e)) throw new HttpError(400, 'Enter a valid email address.');
  return e;
}

export function text(value: unknown, label: string, { required = false, max = 200 } = {}): string {
  const t = typeof value === 'string' ? value.trim() : '';
  if (required && !t) throw new HttpError(400, `${label} is required.`);
  if (t.length > max) throw new HttpError(400, `${label} must be ${max} characters or fewer.`);
  return t;
}

export function pin(value: unknown, label = 'The security PIN'): string {
  if (typeof value !== 'string' || !PIN_RE.test(value)) throw new HttpError(400, `${label} must be 4 to 6 digits.`);
  return value;
}

/** Valid for the selected country (not just any country); returns E.164. */
export function phone(value: unknown, countryValue: unknown): { e164: string; country: CountryCode } {
  const country = (typeof countryValue === 'string' && countryValue ? countryValue.toUpperCase() : 'US') as CountryCode;
  const parsed = typeof value === 'string' ? parsePhoneNumberFromString(value, country) : undefined;
  if (!parsed || !parsed.isValid() || parsed.country !== country) {
    throw new HttpError(400, 'Enter a valid phone number for the selected country.');
  }
  return { e164: parsed.number, country };
}

export function category(value: unknown): Category {
  if (!CATEGORIES.includes(value as Category)) throw new HttpError(400, `category must be one of: ${CATEGORIES.join(', ')}.`);
  return value as Category;
}

export function severity(value: unknown): Severity {
  if (!SEVERITIES.includes(value as Severity)) throw new HttpError(400, `severity must be one of: ${SEVERITIES.join(', ')}.`);
  return value as Severity;
}

/** GeoJSON Point, coordinates [longitude, latitude]. */
export function point(value: unknown): { type: 'Point'; coordinates: [number, number] } {
  const v = value as { type?: unknown; coordinates?: unknown } | null;
  const c = v?.coordinates;
  if (v?.type !== 'Point' || !Array.isArray(c) || c.length !== 2) {
    throw new HttpError(400, 'location must be { type: "Point", coordinates: [longitude, latitude] }.');
  }
  const [lng, lat] = c.map(Number);
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) {
    throw new HttpError(400, 'location coordinates are out of range.');
  }
  return { type: 'Point', coordinates: [lng, lat] };
}
