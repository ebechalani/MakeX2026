export const runtime = 'nodejs';

import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { todayIn } from '@/lib/registration/logic';
import { NotSetUpError } from '@/lib/registration/server/errors';
import { getStore } from '@/lib/registration/server/get-store';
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
// one, with the values of the first press (the window says when they differ from what it sent). An id that is not a UUID
// is ignored (a new one is made); the id of any other payment answers 409 and changes nothing. Only these six fields are read (D17). A database where supabase/payments-recorded.sql was not run answers 503
// with the file to run; the rest of the portal works as before.

const S = {
  account: 'Choose the school or club.',
  status: 'Approve this school or club first: only an approved or suspended account has fees to pay.',
  notReady: 'The database is not ready for payments received outside the portal: run supabase/payments-recorded.sql in '
    + 'Supabase (see the README), then try again.',
} as const;

const isNotSetUp = (e: unknown) => e instanceof NotSetUpError || (e instanceof Error && e.name === 'NotSetUpError');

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
    // field account_id: the window reloads, so the page behind shows the account's new status
    if (account.status !== 'approved' && account.status !== 'suspended') throw new HttpError(400, S.status, { field: 'account_id' });
    const id = typeof body.id === 'string' && UUID_RE.test(body.id) ? body.id : randomUUID();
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
      payment = {
        id: saved.id, account_id: saved.account_id, method: saved.method, amount_cents: saved.amount_cents, paid_on: saved.paid_on,
        reference: saved.reference, receipt_type: saved.receipt_type, status: saved.status, review_note: saved.review_note,
        reviewed_at: saved.reviewed_at, created_at: saved.created_at,
      };
    }
    return json({ payment }, 201);
  } catch (e) {
    return fail(e);
  }
}
