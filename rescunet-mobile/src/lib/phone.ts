import { AsYouType, getExampleNumber, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max';
import examples from 'libphonenumber-js/mobile/examples';
import { COUNTRIES, type Country } from './countries';

export const DEFAULT_COUNTRY: CountryCode = 'US';

export function countryOf(code: string | undefined): Country {
  return COUNTRIES.find((c) => c.code === code) ?? COUNTRIES.find((c) => c.code === DEFAULT_COUNTRY)!;
}

/** 🇺🇸 from "US", built from regional indicator symbols. */
export function flagOf(code: string): string {
  return String.fromCodePoint(...[...code.toUpperCase()].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

/** A sample number in the country's national format, e.g. "(201) 555-0123" for the US. */
export function exampleFor(country: CountryCode): string {
  return getExampleNumber(country, examples)?.formatNational() ?? '';
}

/** Formats digits as the user types, for the selected country. */
export function formatAsYouType(input: string, country: CountryCode): string {
  const digits = input.replace(/\D/g, '');
  return digits ? new AsYouType(country).input(digits) : '';
}

export type PhoneCheck = { ok: true; e164: string } | { ok: false; error: string };

/** Strict check: valid number AND it belongs to the selected country. */
export function checkPhone(input: string, country: CountryCode): PhoneCheck {
  const digits = input.replace(/\D/g, '');
  const name = countryOf(country).name;
  if (!digits) return { ok: false, error: 'Enter your phone number.' };
  const parsed = parsePhoneNumberFromString(input, country);
  if (!parsed) return { ok: false, error: `That doesn't look like a ${name} phone number.` };
  if (parsed.country && parsed.country !== country) {
    return { ok: false, error: `This looks like a ${countryOf(parsed.country).name} number. Pick that country or check the digits.` };
  }
  if (!parsed.isValid() || parsed.country !== country) {
    const example = exampleFor(country);
    return { ok: false, error: `Enter a valid ${name} number${example ? `, like ${example}` : ''}.` };
  }
  return { ok: true, e164: parsed.number };
}

/** "+1 201 555 0123" for display. */
export function formatInternational(e164: string): string {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
}
