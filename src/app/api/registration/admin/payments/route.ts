export const runtime = 'nodejs';

import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { todayIn } from '@/lib/registration/logic';
import { NotSetUpError } from '@/lib/registration/server/errors';
import { getStore } from '@/lib/registration/server/get-store';
import type { PaymentRecord } from '@/lib/registration/server/store';
import { assertSameOrigin, fail, HttpError, json, readJson, valid } from '@/lib/registration/server/http';
import { requireAdmin } from '@/lib/registration/server/session';
import type { Payment } from '@/lib/registration/types';
import { UUID_RE, validatePaymentFields } from '@/lib/registration/validate';

// Route 28: POST /api/registration/admin/payments { id, account_id, method, amount, paid_on, reference }: the organiser
// records a payment that a school or club made outside the portal (cash in hand, a transfer whose receipt was not sent
// here). It has no receipt and is verified from the start, so it counts like any verified payment: in the club's fees,
// the organiser's totals and the simulator fee. Only for an approved or suspended account, the ones that owe the fee.
// `id` is made by the record window, once each time it opens: when the answer is lost (a dropped connection) and the
// organiser presses the button again, the same id comes back and the payment already saved is answered, never a second
// one, with the values of the first press (the window says when they differ from what it sent), also when the account's
// status changed in between. An id that is not a UUID is ignored (a new one is made); the id of any other payment answers
// 409 and changes nothing; the id of a payment removed in the Payments tab (route 29 keeps it) answers 410 and is never
// saved again, also when this press reached the database while it was being removed (and a row that an earlier press
// brought back before it failed is removed again: by the next press with this id, else when a page lists the payments,
// views.ts). Only these six fields are read (D17). A database where supabase/payments-recorded.sql was not run answers
// 503 with the file to run; the rest of the portal works as before.

const S = {
  account: 'Choose the school or club.',
  status: 'Approve this school or club first: only an approved or suspended account has fees to pay.',
  notReady: 'The database is not ready for payments received outside the portal: run supabase/payments-recorded.sql in '
    + 'Supabase (see the README), then try again.',
  removed: 'This payment was removed in the Payments tab, so it was not recorded again. If they paid you, close this window '
    + 'and record it in a new one.',
} as const;

const isNotSetUp = (e: unknown) => e instanceof NotSetUpError || (e instanceof Error && e.name === 'NotSetUpError');

/** The payment as the pages read it, field by field (D17): never the receipt path. */
const asPayment = (saved: PaymentRecord): Payment => ({
  id: saved.id, account_id: saved.account_id, method: saved.method, amount_cents: saved.amount_cents, paid_on: saved.paid_on,
  reference: saved.reference, receipt_type: saved.receipt_type, status: saved.status, review_note: saved.review_note,
  reviewed_at: saved.reviewed_at, created_at: saved.created_at,
});

export async function POST(req: NextRequest) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    await requireAdmin(req, store);
    const body = await readJson(req);
    const raw = body.account_id;
    const account = typeof raw === 'string' && UUID_RE.test(raw) ? await store.accounts.byId(raw) : null;
    if (!account) throw new HttpError(400, S.account, { field: 'account_id' });
    const value = valid(validatePaymentFields(
      { method: body.method, amount: body.amount, paid_on: body.paid_on, reference: body.reference },
      { today: todayIn(now) },
    ));
    const sentId = typeof body.id === 'string' && UUID_RE.test(body.id) ? body.id : null;
    const id = sentId ?? randomUUID();
    // A removed payment is never recorded again (a new id cannot be one). Before the file was run: 503, nothing is saved.
    const removed = async () => sentId !== null && await store.payments.removed(sentId).catch((e: unknown) => {
      throw isNotSetUp(e) ? new HttpError(503, S.notReady) : e;
    });
    if (await removed()) {
      // An earlier press with this id may have inserted it again after the removal and then failed before it could look
      // (500, so the window says to press again): its row is removed now.
      await store.payments.removeRecorded(id);
      throw new HttpError(410, S.removed);
    }
    if (account.status !== 'approved' && account.status !== 'suspended') {
      // The first press was saved, its answer was lost, and the account's status changed before this press: the payment of
      // the first press is answered as saved. Else field account_id: the window reloads, so the page behind shows the
      // account's new status.
      const saved = sentId === null ? null : await store.payments.byId(sentId);
      if (saved && saved.account_id === account.id && saved.receipt_path === null) return json({ payment: asPayment(saved) }, 201);
      throw new HttpError(400, S.status, { field: 'account_id' });
    }
    let payment: Payment;
    try {
      payment = await store.payments.record(
        { id, account_id: account.id, method: value.method, amount_cents: value.amount_cents, paid_on: value.paid_on, reference: value.reference },
        now,
      );
    } catch (e) {
      if (isNotSetUp(e)) throw new HttpError(503, S.notReady); // fail() logs this sentence; nothing was saved
      // The same id again (the window sent it before, and the answer was lost), or a timeout after the row was saved: a
      // payment of this account without a receipt is answered as saved, never twice. Any other row keeps the error (409).
      // When that row cannot be read either, saved or not is unknown: 500, so that the window says to press again.
      const saved = await store.payments.byId(id).catch(() => undefined);
      if (saved === undefined) throw new Error('payment record: the payment could not be read after the insert failed');
      if (saved === null || saved.account_id !== account.id || saved.receipt_path !== null) throw e;
      payment = asPayment(saved);
    }
    // Removed while this press was on its way: route 29 keeps the id before it deletes the row, so an insert that came
    // after that delete is found here and removed again; the payment is never saved twice. If this look fails (500), the
    // row stays until the next press with this id or the next page that lists the payments removes it (views.ts).
    if (await removed()) {
      await store.payments.removeRecorded(id);
      throw new HttpError(410, S.removed);
    }
    return json({ payment }, 201);
  } catch (e) {
    return fail(e);
  }
}
