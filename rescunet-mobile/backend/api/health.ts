// GET /api/health → { ok: true, database: "rescunet_mobile" } once MongoDB answers a ping.
import { DB_NAME, getDb } from '../lib/db';
import { HttpError, route } from '../lib/http';

export default route({
  GET: async (_req, res) => {
    try {
      const db = await getDb();
      await db.command({ ping: 1 });
    } catch (err) {
      console.error('Health check failed:', err);
      throw new HttpError(503, 'Database unavailable.');
    }
    return res.status(200).json({ ok: true, database: DB_NAME });
  },
});
