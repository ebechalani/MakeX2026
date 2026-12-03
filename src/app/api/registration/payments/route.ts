export const runtime = 'nodejs';

import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { todayIn } from '@/lib/registration/logic';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, HttpError, json, readMultipart, valid } from '@/lib/registration/server/http';
import { attemptKey } from '@/lib/registration/server/rate-limit';
import { imageSize, RECEIPT_MAX_PIXELS, RECEIPT_MAX_SIDE, receiptPath, sniffReceipt } from '@/lib/registration/server/receipts';
import { requireApproved, requireSchool } from '@/lib/registration/server/session';
import type { PaymentRecord, Store } from '@/lib/registration/server/store';
import { RECEIPT_MAX_BYTES, RECEIPT_REQUEST_MAX_BYTES, type Payment } from '@/lib/registration/types';
import { validatePaymentFields } from '@/lib/registration/validate';

// Route 9: POST /api/registration/payments (multipart: method, amount, paid_on, reference, receipt). The registration
// window does not apply. The account comes from the session; the type comes from the bytes; the path from the server.

const MAX_PENDING = 20;
const SLOT_WINDOW_MS = 15 * 60_000; // longer than any function may run on Vercel
const S = {
  waiting: 'You have 20 payment receipts that are not verified yet. Please wait until MakeX Lebanon verifies them.',
  // Data review, finding 9: refused because of uploads sent at the same moment, while fewer than 20 receipts wait.
  busy: 'Other receipts were being sent at the same moment. Please try again.',
  attach: 'Attach the receipt (photo or PDF).',
  size: 'The receipt must be 4 MB or smaller.',
  type: 'The receipt must be a JPEG, PNG or WebP photo, or a PDF.',
  // Security review of the pages, finding 2: the pixel size in the photo's header is checked too.
  tooLarge: 'The photo is too large: at most 6000 pixels on a side and 25 million pixels in all. Send a smaller photo or a PDF.',
  unreadable: 'The photo cannot be read. Send another photo or a PDF.',
} as const;

/**
 * At most 20 receipts per school wait for verification, also when uploads arrive at the same time. Each upload records
 * a slot first (a row of reg_login_attempts keyed by the account, as beginAttempt records an attempt), then reads the
 * slots and then the pending payments, one after the other, and counts them together, its own slot included. The order
 * matters (data review, finding 2): an upload saves its payment before it gives back its slot, so an upload whose slot
 * this read misses has its payment seen by the read that follows. Uploads that run at the same time therefore see each
 * other, and the receipts kept never pass 20 (at the same instant, both may be refused). The caller removes the slot
 * once the payment row exists or the upload failed; a slot left by a function that died no longer counts after 15 minutes.
 */
async function holdReceiptSlot(store: Store, accountId: string, now: Date): Promise<string[]> {
  const keyHash = attemptKey('account', `receipt:${accountId}`); // never a username: those have no ':'
  const ids = await store.attempts.record([{ scope: 'account', key_hash: keyHash }]);
  try {
    const slots = await store.attempts.since([keyHash], new Date(now.getTime() - SLOT_WINDOW_MS));
    const pending = (await store.payments.list({ accountId })).filter((p) => p.status === 'pending').length; // after the slots
    if (slots.length + pending > MAX_PENDING) throw new HttpError(429, pending >= MAX_PENDING ? S.waiting : S.busy);
    return ids;
  } catch (e) {
    await store.attempts.remove(ids).catch(() => {});
    throw e;
  }
}

/** The payment as the browser may see it: every field but the storage path. */
function publicPayment(r: PaymentRecord): Payment {
  return {
    id: r.id, account_id: r.account_id, method: r.method, amount_cents: r.amount_cents, paid_on: r.paid_on, reference: r.reference,
    receipt_type: r.receipt_type, status: r.status, review_note: r.review_note, reviewed_at: r.reviewed_at, created_at: r.created_at,
  };
}

export async function POST(req: NextRequest) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    const account = await requireSchool(req, store);
    requireApproved(account);
    // Before the body is read: at most 20 receipts per school wait for verification.
    const sent = await store.payments.list({ accountId: account.id });
    if (sent.filter((p) => p.status === 'pending').length >= MAX_PENDING) throw new HttpError(429, S.waiting);
    const form = await readMultipart(req, RECEIPT_REQUEST_MAX_BYTES).catch((e: unknown) => {
      // Over the request cap: the receipt is the only large part of this form (a large PDF is not made smaller in the browser).
      if (e instanceof HttpError && e.status === 413) throw new HttpError(413, S.size, { field: 'receipt' });
      throw e;
    });
    // Only these four text fields and the file are read; any other form field is ignored (D17).
    const value = valid(validatePaymentFields(
      { method: form.get('method'), amount: form.get('amount'), paid_on: form.get('paid_on'), reference: form.get('reference') },
      { today: todayIn(now) },
    ));
    const file = form.get('receipt');
    if (file === null || typeof file === 'string' || file.size === 0) throw new HttpError(400, S.attach, { field: 'receipt' });
    if (file.size > RECEIPT_MAX_BYTES) throw new HttpError(413, S.size, { field: 'receipt' });
    const bytes = Buffer.from(await file.arrayBuffer()); // a Buffer: a File would be uploaded with its declared type
    const sniffed = sniffReceipt(bytes); // the declared type and the file name are ignored
    if (!sniffed) throw new HttpError(415, S.type, { field: 'receipt' });
    if (sniffed.type !== 'application/pdf') {
      const px = imageSize(bytes);
      if (!px) throw new HttpError(415, S.unreadable, { field: 'receipt' });
      if (px.width > RECEIPT_MAX_SIDE || px.height > RECEIPT_MAX_SIDE || px.width * px.height > RECEIPT_MAX_PIXELS) {
        throw new HttpError(415, S.tooLarge, { field: 'receipt' });
      }
    }
    const slot = await holdReceiptSlot(store, account.id, now); // uploads sent at once
    let payment: Payment;
    try {
      const paymentId = randomUUID();
      const path = receiptPath(account.id, paymentId, sniffed.ext);
      await store.receipts.put(path, bytes, sniffed.type).catch(async (e: unknown) => {
        await store.receipts.remove([path]).catch(() => {}); // the file may be stored although the answer was lost; no row names it
        throw e;
      });
      try {
        payment = await store.payments.insert(
          {
            id: paymentId, account_id: account.id, method: value.method, amount_cents: value.amount_cents, paid_on: value.paid_on,
            reference: value.reference, receipt_path: path, receipt_type: sniffed.type,
          },
          now,
        );
      } catch (e) {
        // A timeout or a lost answer can come after the row was saved (data review, finding 1): the file is removed only
        // when the row surely does not exist, and a saved row is answered as saved.
        const saved = await store.payments.byId(paymentId).catch(() => undefined);
        if (saved === null) await store.receipts.remove([path]).catch(() => {});
        if (!saved) throw e;
        payment = publicPayment(saved);
      }
    } finally {
      await store.attempts.remove(slot).catch(() => {});
    }
    return json({ payment }, 201);
  } catch (e) {
    return fail(e);
  }
}
