export const runtime = 'nodejs';

import { getStore } from '@/lib/registration/server/get-store';
import { fail, json } from '@/lib/registration/server/http';
import { publicInfo } from '@/lib/registration/server/views';

// Route 24: GET /api/registration/info (public). Only the organiser's contact text, for the pages without a session.

export async function GET() {
  try {
    return json(await publicInfo(getStore()));
  } catch (e) {
    return fail(e);
  }
}
