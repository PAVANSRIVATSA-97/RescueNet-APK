// One serverless function for every incident action (Vercel's Hobby plan allows 12 per deployment):
//   PATCH /api/incidents/:id/resolve
//   POST  /api/incidents/:id/offer-help
//   POST  /api/incidents/:id/request-resolution
//   POST  /api/incidents/:id/decline-resolution
// Each handler lives in lib/actions/ with its own docs.
import declineResolution from '../../../lib/actions/decline-resolution';
import offerHelp from '../../../lib/actions/offer-help';
import requestResolution from '../../../lib/actions/request-resolution';
import resolve from '../../../lib/actions/resolve';
import { HttpError, queryParam, route, type Req, type Res } from '../../../lib/http';

const ACTIONS: Record<string, (req: Req, res: Res) => Promise<unknown>> = {
  resolve,
  'offer-help': offerHelp,
  'request-resolution': requestResolution,
  'decline-resolution': declineResolution,
};

const notFound = async () => {
  throw new HttpError(404, 'Not found.');
};
const unknown = route({ GET: notFound, POST: notFound, PATCH: notFound, DELETE: notFound });

export default function handler(req: Req, res: Res) {
  const action = ACTIONS[queryParam(req, 'action') ?? ''] ?? unknown;
  return action(req, res);
}
