export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, json, readJson } from '@/lib/registration/server/http';
import { clearSessionCookie, endSession } from '@/lib/registration/server/session';

// Route 3: POST /api/registration/logout with {}. The cookie is cleared also when there is no session.

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    await readJson(req, 4 * 1024);
    const store = getStore();
    await endSession(req, store, 'school');
    const res = json({ ok: true });
    clearSessionCookie(res, 'school');
    return res;
  } catch (e) {
    return fail(e);
  }
}
