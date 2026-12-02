export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { fail, json } from '@/lib/registration/server/http';
import { requireSchool } from '@/lib/registration/server/session';
import { schoolDashboard } from '@/lib/registration/server/views';

// Route 4: GET /api/registration/school, the dashboard of the logged-in school (any status).

export async function GET(req: NextRequest) {
  try {
    const now = new Date();
    const store = getStore();
    const account = await requireSchool(req, store);
    return json(await schoolDashboard(store, account, now));
  } catch (e) {
    return fail(e);
  }
}
