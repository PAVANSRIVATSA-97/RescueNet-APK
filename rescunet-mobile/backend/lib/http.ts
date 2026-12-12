import type { IncomingMessage, ServerResponse } from 'node:http';
import { ObjectId } from 'mongodb';
import { collections } from './db';
import { ConfigError, verifyToken } from './security';
import type { UserDoc } from './types';

/** Vercel's Node runtime adds query, body, status() and json(). */
export type Req = IncomingMessage & { query: Record<string, string | string[] | undefined>; body?: unknown };
export type Res = ServerResponse & { status(code: number): Res; json(body: unknown): Res };
type Handler = (req: Req, res: Res) => Promise<unknown>;
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const ALLOW_METHODS = 'GET,POST,PATCH,DELETE,OPTIONS';

function cors(res: Res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', ALLOW_METHODS);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
}

/**
 * One function per route: CORS on every response, OPTIONS preflight, method
 * dispatch, JSON errors. Internal details go to the logs, not to clients.
 */
export function route(handlers: Partial<Record<Method, Handler>>) {
  return async (req: Req, res: Res) => {
    cors(res);
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(204).end();
    const handler = handlers[req.method as Method];
    if (!handler) {
      res.setHeader('Allow', [...Object.keys(handlers), 'OPTIONS'].join(','));
      return res.status(405).json({ success: false, message: 'Method not allowed.' });
    }
    try {
      await handler(req, res);
    } catch (err) {
      if (err instanceof HttpError) return res.status(err.status).json({ success: false, message: err.message });
      if (err instanceof ConfigError) console.error('Configuration error:', err.message);
      else console.error('Server error:', err);
      return res.status(500).json({ success: false, message: 'Something went wrong on the server. Please try again.' });
    }
  };
}

export function body(req: Req): Record<string, unknown> {
  const b = req.body;
  if (b && typeof b === 'object' && !Array.isArray(b)) return b as Record<string, unknown>;
  if (typeof b === 'string' && b.trim()) {
    try {
      const parsed = JSON.parse(b);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      /* fall through */
    }
    throw new HttpError(400, 'Request body must be a JSON object.');
  }
  return {};
}

export function queryParam(req: Req, name: string): string | undefined {
  const v = req.query[name];
  return Array.isArray(v) ? v[0] : v;
}

export function objectIdParam(req: Req, name: string, notFound: string): ObjectId {
  const v = queryParam(req, name);
  if (!v || !ObjectId.isValid(v) || String(new ObjectId(v)) !== v.toLowerCase()) throw new HttpError(404, notFound);
  return new ObjectId(v);
}

/** The signed-in owner from "Authorization: Bearer <ownerToken>". */
export async function requireOwner(req: Req): Promise<UserDoc> {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  const payload = token ? verifyToken(token, 'owner') : null;
  if (!payload?.sub || !ObjectId.isValid(payload.sub)) {
    throw new HttpError(401, 'Your session has expired. Please set up your profile again.');
  }
  const { users } = await collections();
  const user = await users.findOne({ _id: new ObjectId(payload.sub) });
  if (!user || user.tokenVersion !== payload.tv) {
    throw new HttpError(401, 'This phone is no longer signed in. Please set up your profile again.');
  }
  return user;
}
