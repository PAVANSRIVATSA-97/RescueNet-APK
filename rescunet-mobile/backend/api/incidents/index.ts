// GET  /api/incidents?status=open|active|pending_confirmation|resolved|all&lat=&lng=&radiusKm=10&limit=   (public)
//   "open" = active + pending_confirmation (everything still shown on the map)
// POST /api/incidents  { title, category, severity, description?, address?, location }  (Bearer ownerToken)
//   → 201 { incident, alertedHelpers }; its id is added to users.emergencyPinIds and
//   everyone else whose phone last reported a location within 10 km gets a push.
import type { Filter } from 'mongodb';
import { collections } from '../../lib/db';
import { EARTH_RADIUS_KM, HELP_RADIUS_KM } from '../../lib/geo';
import { HttpError, body, queryParam, requireOwner, route } from '../../lib/http';
import { CHANNELS, incidentTag, sendPush } from '../../lib/push';
import { CATEGORY_LABELS, toIncident, type IncidentDoc, type IncidentStatus } from '../../lib/types';
import * as v from '../../lib/validate';

const STATUS_FILTERS: Record<string, Filter<IncidentDoc>> = {
  all: {},
  open: { status: { $in: ['active', 'pending_confirmation'] } },
  active: { status: 'active' },
  pending_confirmation: { status: 'pending_confirmation' },
  resolved: { status: 'resolved' },
};

export default route({
  GET: async (req, res) => {
    const status = queryParam(req, 'status') ?? 'active';
    if (!(status in STATUS_FILTERS)) throw new HttpError(400, `status must be one of: ${Object.keys(STATUS_FILTERS).join(', ')}.`);
    const filter: Filter<IncidentDoc> = { ...STATUS_FILTERS[status] };

    const lat = queryParam(req, 'lat');
    const lng = queryParam(req, 'lng');
    if (lat !== undefined || lng !== undefined) {
      const la = Number(lat);
      const ln = Number(lng);
      const radiusKm = Number(queryParam(req, 'radiusKm') ?? 10);
      if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) {
        throw new HttpError(400, 'lat and lng must both be valid coordinates.');
      }
      if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 500) throw new HttpError(400, 'radiusKm must be between 0 and 500.');
      filter.location = { $geoWithin: { $centerSphere: [[ln, la], radiusKm / EARTH_RADIUS_KM] } };
    }

    const limit = Math.min(Math.max(Number(queryParam(req, 'limit') ?? 500) || 500, 1), 1000);
    const { incidents } = await collections();
    const list = await incidents.find(filter).sort({ createdAt: -1 }).limit(limit).toArray();
    return res.status(200).json({ success: true, incidents: list.map((i) => toIncident(i)) });
  },

  POST: async (req, res) => {
    const user = await requireOwner(req);
    const b = body(req);
    const now = new Date();
    const address = v.text(b.address, 'Address', { max: 300 });
    const doc: Omit<IncidentDoc, '_id'> = {
      userId: user._id,
      requesterId: user._id,
      helperId: null,
      helpers: [],
      resolutionRequestedBy: null,
      resolvedByHelper: null,
      creatorSnapshot: { name: user.name, email: user.email, phone: user.phone },
      title: v.text(b.title, 'Title', { required: true, max: 120 }),
      category: v.category(b.category),
      severity: v.severity(b.severity),
      description: v.text(b.description, 'Description', { max: 2000 }),
      ...(address ? { address } : {}),
      location: v.point(b.location),
      status: 'active' as IncidentStatus,
      resolvedAt: null,
      verificationMethod: null,
      createdAt: now,
      updatedAt: now,
    };

    const { incidents, users } = await collections();
    const { insertedId } = await incidents.insertOne(doc as IncidentDoc);
    await users.updateOne({ _id: user._id }, { $addToSet: { emergencyPinIds: insertedId }, $set: { updatedAt: now } });

    // Alert everyone else whose phone is within 10 km. Awaited: Vercel may freeze the function once it responds.
    const nearby = await users
      .find(
        {
          _id: { $ne: user._id },
          expoPushToken: { $type: 'string' },
          lastLocation: { $geoWithin: { $centerSphere: [doc.location.coordinates, HELP_RADIUS_KM / EARTH_RADIUS_KM] } },
        },
        { projection: { expoPushToken: 1 } },
      )
      .limit(1000)
      .toArray();
    const tokens = [...new Set(nearby.map((u) => u.expoPushToken).filter((t): t is string => !!t && t !== user.expoPushToken))];
    const alertedHelpers = await sendPush(
      tokens.map((to) => ({
        to,
        title: `Emergency Nearby (${CATEGORY_LABELS[doc.category]})`,
        body: `${doc.title} within ${HELP_RADIUS_KM} km — Tap to view & help`,
        data: { incidentId: insertedId.toHexString(), action: 'VIEW_INCIDENT' },
        channelId: CHANNELS.alerts,
        tag: incidentTag(insertedId.toHexString()),
      })),
    );
    // Remembered so that, once it is resolved, their "Emergency Nearby" alert can be replaced with "Resolved".
    if (nearby.length) {
      await incidents.updateOne({ _id: insertedId }, { $set: { alertedUserIds: nearby.map((u) => u._id) } });
    }

    return res.status(201).json({
      success: true,
      incident: toIncident({ ...doc, _id: insertedId } as IncidentDoc, { includeEmail: true }),
      alertedHelpers,
    });
  },
});
