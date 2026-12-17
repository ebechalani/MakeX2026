export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, HttpError, idParam, json, readJson, valid } from '@/lib/registration/server/http';
import { requireAdmin } from '@/lib/registration/server/session';
import { validateReview } from '@/lib/registration/validate';

// Route 22: PATCH /api/registration/admin/payments/[id] { status, note }: verify, or reject with a note. A decision
// can be changed. Only the status and the note are read: the amount and the rest never change. A payment the organiser
// recorded (no receipt, route 28) is not reviewed: it is verified from the start, and removed if it was a mistake.
// Route 29: DELETE /api/registration/admin/payments/[id]: removes a payment the organiser recorded, and only such a
// payment; a payment a school sent is rejected instead, so that the school sees why.

const NOT_FOUND = 'This payment was not found.';
const S = {
  recorded: 'You recorded this payment: it counts as verified. If it was a mistake, remove it.',
  notRecorded: 'Only a payment you recorded can be removed. Reject a payment that a school or club sent, with a note.',
} as const;

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    await requireAdmin(req, store);
    const id = await idParam(ctx, NOT_FOUND);
    const body = await readJson(req);
    const value = valid(validateReview(body));
    const record = await store.payments.byId(id);
    if (!record) throw new HttpError(404, NOT_FOUND);
    if (record.receipt_path === null) throw new HttpError(400, S.recorded);
    const payment = await store.payments.review(id, value.status, value.note, now);
    if (!payment) throw new HttpError(404, NOT_FOUND);
    return json({ payment });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const store = getStore();
    await requireAdmin(req, store);
    const id = await idParam(ctx, NOT_FOUND);
    const record = await store.payments.byId(id);
    if (!record) throw new HttpError(404, NOT_FOUND);
    if (record.receipt_path !== null) throw new HttpError(400, S.notRecorded);
    if (!(await store.payments.removeRecorded(id))) throw new HttpError(404, NOT_FOUND); // removed meanwhile
    return json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
