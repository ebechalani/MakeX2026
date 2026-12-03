export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { verifyPassword } from '@/lib/registration/server/crypto';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, clientIpBucket, fail, HttpError, json, readJson } from '@/lib/registration/server/http';
import { LIMITS, attemptKey, beginAttempt } from '@/lib/registration/server/rate-limit';
import { setSessionCookie, startSession } from '@/lib/registration/server/session';
import { validateLogin } from '@/lib/registration/validate';

// Route 2: POST /api/registration/login. Every status may log in with the right password (D5).

export async function POST(req: NextRequest) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const body = await readJson(req, 4 * 1024);
    const login = validateLogin(body);
    if (!login.ok) throw new HttpError(400, login.error); // one sentence for both fields
    const { username, password } = login.value; // username normalised: trimmed and lower-cased
    const store = getStore();
    // Keyed by the normalised name typed, known or not, so that unknown names lock the same way.
    const accountKey = attemptKey('account', username);
    const attempt = await beginAttempt(
      store.attempts,
      [
        { limit: LIMITS.account, keyHash: accountKey },
        { limit: LIMITS.ip, keyHash: attemptKey('ip', clientIpBucket(req)) },
      ],
      now,
    );
    const record = await store.accounts.byUsername(username);
    const ok = await verifyPassword(password, record ? record.password_hash : null);
    if (!ok || !record) {
      await attempt.failed();
      throw new HttpError(401, 'Wrong username or password.');
    }
    await attempt.succeeded(accountKey); // clears the account's failures, not the IP's
    const token = await startSession(store, 'school', record.id, now);
    const res = json({ ok: true, status: record.status });
    setSessionCookie(res, 'school', token);
    return res;
  } catch (e) {
    return fail(e);
  }
}
