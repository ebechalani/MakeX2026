export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { hashPassword } from '@/lib/registration/server/crypto';
import { DuplicateError } from '@/lib/registration/server/errors';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, clientIpBucket, fail, HttpError, json, readJson, valid } from '@/lib/registration/server/http';
import { LIMITS, attemptKey, beginAttempt } from '@/lib/registration/server/rate-limit';
import { setSessionCookie, startSession } from '@/lib/registration/server/session';
import { validateSignup } from '@/lib/registration/validate';

// Route 1: POST /api/registration/signup. A new account is always 'pending' and is logged in at once (D5).

const TAKEN = 'This username is already taken. Choose another one, or log in if this account is yours.';

export async function POST(req: NextRequest) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const body = await readJson(req);
    // Honeypot first: no counting and no database work, so a bot does not use up the shared sign-up cap.
    if (Object.prototype.hasOwnProperty.call(body, 'website') && body.website !== '') throw new HttpError(400, 'The request is not valid.');
    const value = valid(validateSignup(body)); // validation does not count against the limits
    const store = getStore();
    // Every sign-up that passes validation counts, whatever its result: these rows always stay.
    await beginAttempt(
      store.attempts,
      [
        { limit: LIMITS.signup_ip, keyHash: attemptKey('signup_ip', clientIpBucket(req)) },
        { limit: LIMITS.signup_all, keyHash: attemptKey('signup_all', 'all') },
      ],
      now,
    );
    if (await store.accounts.byUsername(value.username)) throw new HttpError(409, TAKEN, { field: 'username' }); // before hashing
    const passwordHash = await hashPassword(value.password);
    let accountId: string;
    try {
      const account = await store.accounts.insert(
        {
          username: value.username, password_hash: passwordHash, org_name: value.org_name, org_type: value.org_type,
          contact_name: value.contact_name, phone: value.phone, email: value.email, consent_at: now.toISOString(),
        },
        now,
      );
      accountId = account.id;
    } catch (e) {
      // Two sign-ups with the same username at the same time.
      if (e instanceof DuplicateError || (e instanceof Error && e.name === 'DuplicateError')) throw new HttpError(409, TAKEN, { field: 'username' });
      throw e;
    }
    const token = await startSession(store, 'school', accountId, now);
    const res = json({ ok: true, status: 'pending' }, 201);
    setSessionCookie(res, 'school', token);
    return res;
  } catch (e) {
    return fail(e);
  }
}
