export const runtime = 'nodejs';

import type { NextRequest, NextResponse } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, json, readJson } from '@/lib/registration/server/http';
import { clearSessionCookie, endSession } from '@/lib/registration/server/session';

// Route 13: POST /api/registration/admin/logout with {}. The cookie is cleared also when there is no session.

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    await readJson(req, 4 * 1024);
  } catch (e) {
    return fail(e);
  }
  // The cookie is cleared also when the stored session cannot be removed (a store error answers 500): this browser
  // forgets the session either way, so a failed log-out never leaves a working cookie behind.
  let res: NextResponse;
  try {
    await endSession(req, getStore(), 'admin');
    res = json({ ok: true });
  } catch (e) {
    res = fail(e);
  }
  clearSessionCookie(res, 'admin');
  return res;
}
