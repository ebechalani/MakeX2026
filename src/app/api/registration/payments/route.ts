export const runtime = 'nodejs';

import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { todayIn } from '@/lib/registration/logic';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, HttpError, json, readMultipart, valid } from '@/lib/registration/server/http';
import { receiptPath, sniffReceipt } from '@/lib/registration/server/receipts';
import { requireApproved, requireSchool } from '@/lib/registration/server/session';
import { RECEIPT_MAX_BYTES, RECEIPT_REQUEST_MAX_BYTES, type Payment } from '@/lib/registration/types';
import { validatePaymentFields } from '@/lib/registration/validate';

// Route 9: POST /api/registration/payments (multipart: method, amount, paid_on, reference, receipt). The registration
// window does not apply. The account comes from the session; the type comes from the bytes; the path from the server.

const MAX_PENDING = 20;
const S = {
  waiting: 'You have 20 payment receipts that are not verified yet. Please wait until MakeX Lebanon verifies them.',
  attach: 'Attach the receipt (photo or PDF).',
  size: 'The receipt must be 4 MB or smaller.',
  type: 'The receipt must be a JPEG, PNG or WebP photo, or a PDF.',
} as const;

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
    const form = await readMultipart(req, RECEIPT_REQUEST_MAX_BYTES);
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
    const paymentId = randomUUID();
    const path = receiptPath(account.id, paymentId, sniffed.ext);
    await store.receipts.put(path, bytes, sniffed.type);
    let payment: Payment;
    try {
      payment = await store.payments.insert(
        {
          id: paymentId, account_id: account.id, method: value.method, amount_cents: value.amount_cents, paid_on: value.paid_on,
          reference: value.reference, receipt_path: path, receipt_type: sniffed.type,
        },
        now,
      );
    } catch (e) {
      await store.receipts.remove([path]).catch(() => {});
      throw e;
    }
    return json({ payment }, 201);
  } catch (e) {
    return fail(e);
  }
}
