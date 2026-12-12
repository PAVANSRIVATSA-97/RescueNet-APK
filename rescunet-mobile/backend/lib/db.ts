import { MongoClient, type Db } from 'mongodb';
import type { EmailOtpDoc, IncidentDoc, UserDoc } from './types';
import { ConfigError } from './security';

export const DB_NAME = 'rescunet_mobile';

interface Cache {
  client: MongoClient | null;
  db: Promise<Db> | null;
}

// Reused across invocations of a warm serverless instance, so each request
// doesn't open a new connection pool.
const g = globalThis as typeof globalThis & { __rescunetMobileDb?: Cache };
const cache: Cache = (g.__rescunetMobileDb ??= { client: null, db: null });

async function ensureIndexes(db: Db) {
  await Promise.all([
    db.collection('users').createIndex({ email: 1 }, { unique: true, name: 'email_unique' }),
    // Not unique: older data may hold duplicates; POST /api/users/profile checks it instead.
    db.collection('users').createIndex({ phone: 1 }, { name: 'phone' }),
    db.collection('users').createIndex({ lastLocation: '2dsphere' }, { name: 'lastLocation_2dsphere' }),
    db.collection('users').createIndex({ expoPushToken: 1 }, { sparse: true, name: 'expoPushToken' }),
    db.collection('email_otps').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'expiresAt_ttl' }),
    db.collection('email_otps').createIndex({ email: 1 }, { unique: true, name: 'email_unique' }),
    db.collection('incidents').createIndex({ location: '2dsphere' }, { name: 'location_2dsphere' }),
    db.collection('incidents').createIndex({ userId: 1, createdAt: -1 }, { name: 'userId_createdAt' }),
    db.collection('incidents').createIndex({ status: 1, createdAt: -1 }, { name: 'status_createdAt' }),
    // Profile → "Help offered": emergencies this user offered help on.
    db.collection('incidents').createIndex({ 'helpers.userId': 1, createdAt: -1 }, { name: 'helpers_userId_createdAt' }),
  ]);
}

async function connect(): Promise<Db> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new ConfigError('MONGODB_URI is not set.');
  const client = new MongoClient(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000, appName: 'rescunet-api' });
  await client.connect();
  cache.client = client;
  // Always this database, whatever database name the URI contains.
  const db = client.db(DB_NAME);
  await ensureIndexes(db);
  return db;
}

export async function getDb(): Promise<Db> {
  cache.db ??= connect().catch((err) => {
    cache.db = null; // retry on the next request
    throw err;
  });
  return cache.db;
}

export async function collections() {
  const db = await getDb();
  return {
    db,
    users: db.collection<UserDoc>('users'),
    incidents: db.collection<IncidentDoc>('incidents'),
    emailOtps: db.collection<EmailOtpDoc>('email_otps'),
  };
}

/** For tests. */
export async function closeDb() {
  await cache.client?.close();
  cache.client = null;
  cache.db = null;
}
