export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, json, readJson } from '@/lib/registration/server/http';
import { requireAdmin } from '@/lib/registration/server/session';
import { addStudent } from '@/lib/registration/server/students';

// Route 19: POST /api/registration/admin/students: the organiser adds a student to any school (body.account_id),
// whatever the registration window or the category's active switch; the age and duplicate rules still apply (D11).

export async function POST(req: NextRequest) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    await requireAdmin(req, store);
    const body = await readJson(req);
    const student = await addStudent(store, { kind: 'organiser' }, body, now);
    return json({ student }, 201);
  } catch (e) {
    return fail(e);
  }
}
