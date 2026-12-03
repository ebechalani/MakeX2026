export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { hashPassword, verifyPassword } from '@/lib/registration/server/crypto';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, clientIpBucket, fail, HttpError, json, readJson, valid } from '@/lib/registration/server/http';
import { LIMITS, attemptKey, beginAttempt } from '@/lib/registration/server/rate-limit';
import { requireSchool, setSessionCookie, startSession } from '@/lib/registration/server/session';
import { validateNewPassword } from '@/lib/registration/validate';

// Route 5: POST /api/registration/password. The school's other sessions end; this browser gets a new session.

export async function POST(req: NextRequest) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    const account = await requireSchool(req, store);
    const body = await readJson(req);
    const current = body.current_password;
    if (typeof current !== 'string' || current.length < 1 || current.length > 200) {
      throw new HttpError(400, 'Enter your current password.', { field: 'current_password' });
    }
    const newPassword = valid(validateNewPassword(body.new_password, account.username, 'new_password'));
    const accountKey = attemptKey('account', account.username);
    const attempt = await beginAttempt(
      store.attempts,
      [
        { limit: LIMITS.account, keyHash: accountKey },
        { limit: LIMITS.ip, keyHash: attemptKey('ip', clientIpBucket(req)) },
      ],
      now,
    );
    const record = await store.accounts.byUsername(account.username);
    const ok = await verifyPassword(current, record ? record.password_hash : null);
    if (!ok || !record || record.id !== account.id) {
      await attempt.failed();
      throw new HttpError(400, 'The current password is not correct.', { field: 'current_password' });
    }
    const passwordHash = await hashPassword(newPassword);
    if (!(await store.accounts.setPasswordHash(account.id, passwordHash, now))) throw new HttpError(401, 'Please log in.');
    await store.sessions.removeForAccount(account.id);
    const token = await startSession(store, 'school', account.id, now);
    await attempt.succeeded(accountKey);
    const res = json({ ok: true });
    setSessionCookie(res, 'school', token);
    return res;
  } catch (e) {
    return fail(e);
  }
}
