export const runtime = 'nodejs';

import { NextResponse, type NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { fail, HttpError, idParam } from '@/lib/registration/server/http';
import { requireApproved, requireSchool } from '@/lib/registration/server/session';

// Route 10: GET /api/registration/payments/[id]/receipt. An approved school opens the receipt of one of its own
// payments: a 303 to a signed link that lives 120 seconds. The JSON never carries the storage path; the browser only
// follows the signed link, whose URL names the object path (no secret).

const NOT_FOUND = 'This payment was not found.';
const NO_RECEIPT = 'This payment has no receipt: MakeX Lebanon recorded it (paid outside the portal).';

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const store = getStore();
    const account = await requireSchool(req, store);
    requireApproved(account);
    const id = await idParam(ctx, NOT_FOUND);
    const record = await store.payments.byId(id);
    if (!record || record.account_id !== account.id) throw new HttpError(404, NOT_FOUND); // another school's payment too
    if (record.receipt_path === null) throw new HttpError(404, NO_RECEIPT);
    const url = new URL(await store.receipts.link(record.receipt_path, 120), req.url); // also resolves the demo link
    return NextResponse.redirect(url, {
      status: 303,
      headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch (e) {
    return fail(e);
  }
}
