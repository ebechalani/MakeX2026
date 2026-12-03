export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, json, readJson } from '@/lib/registration/server/http';
import { requireApproved, requireSchool } from '@/lib/registration/server/session';
import { addStudent } from '@/lib/registration/server/students';

// Route 6: POST /api/registration/students (an approved school adds a student to its own list).

export async function POST(req: NextRequest) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    const account = await requireSchool(req, store);
    requireApproved(account);
    const body = await readJson(req);
    const student = await addStudent(store, { kind: 'school', account }, body, now);
    return json({ student }, 201);
  } catch (e) {
    return fail(e);
  }
}
