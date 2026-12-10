export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { simFeeStopOn, todayIn } from '@/lib/registration/logic';
import { errorCode } from '@/lib/registration/server/errors';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, HttpError, idParam, json, readJson, valid } from '@/lib/registration/server/http';
import { requireAdmin } from '@/lib/registration/server/session';
import { validateAccountStatus } from '@/lib/registration/validate';

// Route 16: PATCH /api/registration/admin/accounts/[id] { status }: approve, reject or suspend (from any status).
// Sessions stay: requireApproved blocks a school that is no longer approved on its next request.
// An approval also starts the 7 days of the simulator fee (design 3.4): the date is written once, never moved by a
// second approval or a reactivation, and a failed write does not undo the approval (the fee logic falls back on the
// approval day).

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
    let account = await store.accounts.setStatus(id, status, now);
    if (!account) throw new HttpError(404, NOT_FOUND);
    if (account.status === 'approved') {
      try {
        const dated = await store.accounts.startSimFee(id, simFeeStopOn(todayIn(now)));
        if (dated) account = dated; // null: the date was already set (Reactivate keeps the old date)
      } catch (e) {
        console.error(`[registration] simulator fee date not written: ${errorCode(e)}`); // the approval stands
      }
    }
    return json({ account });
  } catch (e) {
    return fail(e);
  }
}
