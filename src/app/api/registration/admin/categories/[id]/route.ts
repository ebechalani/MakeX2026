export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, HttpError, idParam, json, readJson, valid } from '@/lib/registration/server/http';
import { requireAdmin } from '@/lib/registration/server/session';
import { validateCategory } from '@/lib/registration/validate';

// Route 17: PATCH /api/registration/admin/categories/[id] with all the fields of the category form.

const NOT_FOUND = 'This category was not found.';

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    await requireAdmin(req, store);
    const id = await idParam(ctx, NOT_FOUND);
    const body = await readJson(req);
    const value = valid(validateCategory(body));
    const category = await store.categories.update(id, value, now);
    if (!category) throw new HttpError(404, NOT_FOUND);
    return json({ category });
  } catch (e) {
    return fail(e);
  }
}
