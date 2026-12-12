import type { ObjectId } from 'mongodb';
import { collections } from './db';
import { HttpError } from './http';
import type { IncidentDoc, UserDoc } from './types';

/** Loads the incident or throws 404. */
export async function loadIncident(id: ObjectId): Promise<IncidentDoc> {
  const { incidents } = await collections();
  const incident = await incidents.findOne({ _id: id });
  if (!incident) throw new HttpError(404, 'Incident not found.');
  return incident;
}

/** The requester's profile (for their push token), or null if it was removed. */
export async function loadUser(id: ObjectId): Promise<UserDoc | null> {
  const { users } = await collections();
  return users.findOne({ _id: id });
}

/** Saves the helper's position as their last location (keeps nearby alerts accurate). */
export async function saveLocation(user: UserDoc, coordinates: [number, number]) {
  const { users } = await collections();
  await users.updateOne({ _id: user._id }, { $set: { lastLocation: { type: 'Point', coordinates, updatedAt: new Date() } } });
}
