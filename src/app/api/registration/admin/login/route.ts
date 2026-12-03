export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { safeEqual } from '@/lib/registration/server/crypto';
import { adminPassword } from '@/lib/registration/server/env';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, clientIpBucket, fail, HttpError, json, readJson } from '@/lib/registration/server/http';
import { LIMITS, attemptKey, beginAttempt } from '@/lib/registration/server/rate-limit';
import { setSessionCookie, startSession } from '@/lib/registration/server/session';

// Route 12: POST /api/registration/admin/login { password } (design 4.8). The password is REGISTRATION_ADMIN_PASSWORD,
// with no fallback of any kind; the session is bound to it (D15).

export async function POST(req: NextRequest) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const body = await readJson(req, 4 * 1024);
    const password = body.password;
    if (typeof password !== 'string' || password.length < 1 || password.length > 200) throw new HttpError(400, 'Enter the organiser password.');
    const expected = adminPassword(); // null when missing, shorter than 16 characters or containing "makex"
    if (expected === null) {
      throw new HttpError(503, 'Organiser login is not set up. Set REGISTRATION_ADMIN_PASSWORD (at least 16 characters with at least 10 different ones, not only digits, without the word makex) in Vercel and redeploy.');
    }
    const store = getStore();
    const attempt = await beginAttempt(store.attempts, [{ limit: LIMITS.admin_ip, keyHash: attemptKey('admin_ip', clientIpBucket(req)) }], now);
    if (!safeEqual(password, expected)) {
      await attempt.failed();
      throw new HttpError(401, 'Wrong password.');
    }
    await attempt.succeeded();
    const token = await startSession(store, 'admin', null, now);
    const res = json({ ok: true });
    setSessionCookie(res, 'admin', token);
    return res;
  } catch (e) {
    return fail(e);
  }
}
