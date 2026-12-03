export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { fail, json } from '@/lib/registration/server/http';
import { requireAdmin } from '@/lib/registration/server/session';
import { adminOverview } from '@/lib/registration/server/views';

// Route 14: GET /api/registration/admin/overview, everything the organiser's tabs show.

export async function GET(req: NextRequest) {
  try {
    const now = new Date();
    const store = getStore();
    await requireAdmin(req, store);
    return json(await adminOverview(store, now));
  } catch (e) {
    return fail(e);
  }
}
