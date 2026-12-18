export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { ownStopDay, simFeeStopOn, todayIn } from '@/lib/registration/logic';
import { classCodeAfterApproval } from '@/lib/registration/server/class-code';
import { errorCode } from '@/lib/registration/server/errors';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, HttpError, idParam, json, readJson, valid } from '@/lib/registration/server/http';
import { requireAdmin } from '@/lib/registration/server/session';
import type { Store } from '@/lib/registration/server/store';
import type { Account } from '@/lib/registration/types';
import { validateAccountStatus } from '@/lib/registration/validate';

// Route 16: PATCH /api/registration/admin/accounts/[id] { status }: approve, reject or suspend (from any status).
// Sessions stay: requireApproved blocks a school that is no longer approved on its next request.
// An approval also starts the 7 days of the simulator fee (design 3.4): the date is written once, never moved by a
// second approval or a reactivation, and a failed write does not undo the approval (the fee logic falls back on the
// approval day, the last status change). So an approved account whose date is still empty gets it, from that approval day,
// before any new status replaces the last status change (step 2A): a second approval or a reactivation then keeps it, as
// for every other account. If that read or write fails too, the status changes all the same, and the account gets 7 days
// from that second approval, or from its reactivation or next approval if it was suspended or rejected (README: the one
// exception). An approval or a reactivation also gives the account its class code if it has none (a failure does not undo
// the approval either; a database without class codes is left as it is).

const NOT_FOUND = 'This account was not found.';

/**
 * Writes the date of an approved account whose date is still empty: the one the fee logic falls back on while it is
 * approved (ownStopDay, from its approval day). A failure stops nothing: the log says "not checked" when the account
 * could not be read, "not written" when its date could not be saved (README).
 */
async function keepSimFeeDate(store: Store, id: string): Promise<void> {
  let a: Account | null;
  try {
    a = await store.accounts.byId(id);
  } catch (e) {
    console.error(`[registration] simulator fee date not checked: ${errorCode(e)}`); // the status change goes on
    return;
  }
  if (a?.status !== 'approved' || a.sim_fee_stop_on !== null) return;
  try {
    await store.accounts.startSimFee(id, ownStopDay(a));
  } catch (e) {
    console.error(`[registration] simulator fee date not written: ${errorCode(e)}`); // the status change goes on
  }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    await requireAdmin(req, store);
    const id = await idParam(ctx, NOT_FOUND);
    const body = await readJson(req);
    const status = valid(validateAccountStatus(body));
    await keepSimFeeDate(store, id);
    let account = await store.accounts.setStatus(id, status, now);
    if (!account) throw new HttpError(404, NOT_FOUND);
    if (account.status === 'approved') {
      try {
        const dated = await store.accounts.startSimFee(id, simFeeStopOn(todayIn(now)));
        if (dated) account = dated; // null: the date was already set (Reactivate keeps the old date)
      } catch (e) {
        console.error(`[registration] simulator fee date not written: ${errorCode(e)}`); // the approval stands
      }
      await classCodeAfterApproval(store, id);
    }
    return json({ account });
  } catch (e) {
    return fail(e);
  }
}
