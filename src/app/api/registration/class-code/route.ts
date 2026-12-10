export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { renewClassCode } from '@/lib/registration/server/class-code';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, HttpError, json, readJson } from '@/lib/registration/server/http';
import { requireApproved, requireSchool } from '@/lib/registration/server/session';

// Route 26: POST /api/registration/class-code {} → { class_code }: "New class code" for the logged-in club. The old code
// stops working at once. Also when registration is closed: the codes keep working then. Approved accounts only.

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const store = getStore();
    const account = await requireSchool(req, store);
    requireApproved(account);
    await readJson(req);
    const classCode = await renewClassCode(store, account.id);
    if (classCode === null) throw new HttpError(401, 'Please log in.'); // the account was deleted meanwhile
    return json({ class_code: classCode });
  } catch (e) {
    return fail(e);
  }
}
