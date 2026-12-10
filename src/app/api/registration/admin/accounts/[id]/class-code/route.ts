export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { renewClassCode } from '@/lib/registration/server/class-code';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, HttpError, idParam, json, readJson } from '@/lib/registration/server/http';
import { requireAdmin } from '@/lib/registration/server/session';

// Route 27: POST /api/registration/admin/accounts/[id]/class-code {} → { class_code }: "New class code" by the organiser,
// for an approved or suspended school or club. The old code stops working at once.

const NOT_FOUND = 'This account was not found.';
const NOT_APPROVED = 'This school or club is not approved.';

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const store = getStore();
    await requireAdmin(req, store);
    const id = await idParam(ctx, NOT_FOUND);
    await readJson(req);
    const account = await store.accounts.byId(id);
    if (!account) throw new HttpError(404, NOT_FOUND);
    if (account.status !== 'approved' && account.status !== 'suspended') throw new HttpError(400, NOT_APPROVED);
    const classCode = await renewClassCode(store, account.id);
    if (classCode === null) throw new HttpError(404, NOT_FOUND);
    return json({ class_code: classCode });
  } catch (e) {
    return fail(e);
  }
}
