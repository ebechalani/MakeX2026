export const runtime = 'nodejs';

import { NextResponse, type NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { fail, HttpError, idParam } from '@/lib/registration/server/http';
import { requireAdmin } from '@/lib/registration/server/session';

// Route 23: GET /api/registration/admin/payments/[id]/receipt: a 303 to a signed link that lives 120 seconds.

const NOT_FOUND = 'This payment was not found.';
const NO_RECEIPT = 'This payment has no receipt: you recorded it (paid outside the portal).';

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const store = getStore();
    await requireAdmin(req, store);
    const id = await idParam(ctx, NOT_FOUND);
    const record = await store.payments.byId(id);
    if (!record) throw new HttpError(404, NOT_FOUND);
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
