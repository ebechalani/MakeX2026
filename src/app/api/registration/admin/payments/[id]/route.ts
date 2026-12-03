export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, HttpError, idParam, json, readJson, valid } from '@/lib/registration/server/http';
import { requireAdmin } from '@/lib/registration/server/session';
import { validateReview } from '@/lib/registration/validate';

// Route 22: PATCH /api/registration/admin/payments/[id] { status, note }: verify, or reject with a note. A decision
// can be changed. Only the status and the note are read: the amount and the rest never change.

const NOT_FOUND = 'This payment was not found.';

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    await requireAdmin(req, store);
    const id = await idParam(ctx, NOT_FOUND);
    const body = await readJson(req);
    const value = valid(validateReview(body));
    const payment = await store.payments.review(id, value.status, value.note, now);
    if (!payment) throw new HttpError(404, NOT_FOUND);
    return json({ payment });
  } catch (e) {
    return fail(e);
  }
}
