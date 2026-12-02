export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, idParam, json, readJson } from '@/lib/registration/server/http';
import { requireApproved, requireSchool } from '@/lib/registration/server/session';
import { changeStudent, removeStudent } from '@/lib/registration/server/students';

// Routes 7 and 8: PATCH and DELETE /api/registration/students/[id] (an approved school, its own students only).

const NOT_FOUND = 'This student was not found.';

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    const account = await requireSchool(req, store);
    requireApproved(account);
    const id = await idParam(ctx, NOT_FOUND);
    const body = await readJson(req);
    const student = await changeStudent(store, { kind: 'school', account }, id, body, now);
    return json({ student });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    const account = await requireSchool(req, store);
    requireApproved(account);
    const id = await idParam(ctx, NOT_FOUND);
    await removeStudent(store, { kind: 'school', account }, id, now);
    return json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
