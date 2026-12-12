import crypto from 'node:crypto';

export class ConfigError extends Error {}

// ---- Salted hashes (PINs and OTP codes) ----

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(secret, salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifySecret(secret: string, stored: string | undefined): boolean {
  if (typeof stored !== 'string') return false;
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(secret, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

/** 100000 to 999999 inclusive (randomInt's upper bound is exclusive). */
export function generateOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

// ---- Signed tokens: HS256 JWTs signed with AUTH_TOKEN_SECRET ----

export type TokenType = 'email' | 'owner' | 'pin';

export interface TokenPayload {
  typ: TokenType;
  sub?: string; // user id
  email?: string;
  tv?: number; // user's tokenVersion (owner tokens)
  inc?: string; // incident id (pin tokens)
  iat: number;
  exp: number;
}

function secretKey(): string {
  const s = process.env.AUTH_TOKEN_SECRET;
  if (!s || s.length < 32) throw new ConfigError('AUTH_TOKEN_SECRET is missing or shorter than 32 characters.');
  return s;
}

const b64url = (s: string) => Buffer.from(s).toString('base64url');

export function signToken(payload: Omit<TokenPayload, 'iat' | 'exp'>, ttlSeconds: number): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds }));
  const sig = crypto.createHmac('sha256', secretKey()).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

/** The payload when the signature is valid, unexpired and of the expected type; otherwise null. */
export function verifyToken(token: unknown, expected: TokenType): TokenPayload | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const want = crypto.createHmac('sha256', secretKey()).update(`${header}.${body}`).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  let payload: TokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (typeof payload?.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload.typ === expected ? payload : null;
}
