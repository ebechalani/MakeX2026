export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { generateTemporaryPassword, hashPassword } from '@/lib/registration/server/crypto';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, HttpError, idParam, json, readJson } from '@/lib/registration/server/http';
import { attemptKey } from '@/lib/registration/server/rate-limit';
import { confirmAdminPassword, requireAdmin } from '@/lib/registration/server/session';

// Route 15: POST /api/registration/admin/accounts/[id]/password { admin_password }. The organiser sets a temporary
// password for a school (shown once): the school's sessions end and its log-in lock is lifted.

const NOT_FOUND = 'This account was not found.';

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    await requireAdmin(req, store);
    const id = await idParam(ctx, NOT_FOUND);
    const body = await readJson(req);
    await confirmAdminPassword(req, store, body, now); // D16: the organiser password again
    const account = await store.accounts.byId(id);
    if (!account) throw new HttpError(404, NOT_FOUND);
    const password = generateTemporaryPassword();
    const passwordHash = await hashPassword(password);
    if (!(await store.accounts.setPasswordHash(account.id, passwordHash, now))) throw new HttpError(404, NOT_FOUND);
    await store.sessions.removeForAccount(account.id);
    await store.attempts.clearKey(attemptKey('account', account.username));
    return json({ password, account }); // the only plain password the server ever returns
  } catch (e) {
    return fail(e);
  }
}
