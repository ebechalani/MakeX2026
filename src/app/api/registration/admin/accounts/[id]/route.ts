export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, HttpError, idParam, json, readJson, valid } from '@/lib/registration/server/http';
import { requireAdmin } from '@/lib/registration/server/session';
import { validateAccountStatus } from '@/lib/registration/validate';

// Route 16: PATCH /api/registration/admin/accounts/[id] { status }: approve, reject or suspend (from any status).
// Sessions stay: requireApproved blocks a school that is no longer approved on its next request.

const NOT_FOUND = 'This account was not found.';

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    await requireAdmin(req, store);
    const id = await idParam(ctx, NOT_FOUND);
    const body = await readJson(req);
    const status = valid(validateAccountStatus(body));
    const account = await store.accounts.setStatus(id, status, now);
    if (!account) throw new HttpError(404, NOT_FOUND);
    return json({ account });
  } catch (e) {
    return fail(e);
  }
}
