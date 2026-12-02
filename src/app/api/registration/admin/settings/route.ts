export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/registration/server/get-store';
import { assertSameOrigin, fail, HttpError, json, readJson, valid } from '@/lib/registration/server/http';
import { confirmAdminPassword, requireAdmin } from '@/lib/registration/server/session';
import { validateSettings } from '@/lib/registration/validate';

// Route 18: PATCH /api/registration/admin/settings with all the fields and the organiser password (D16): the settings
// hold the payment details that schools pay to.

export async function PATCH(req: NextRequest) {
  try {
    const now = new Date();
    assertSameOrigin(req);
    const store = getStore();
    await requireAdmin(req, store);
    const body = await readJson(req, 32 * 1024);
    const value = valid(validateSettings(body));
    const current = await store.settings.get();
    if (value.currency !== current.currency) {
      // Amounts are never converted (D9).
      const [categories, payments] = await Promise.all([store.categories.list(), store.payments.list()]);
      if (categories.some((c) => c.price_cents !== null) || payments.length > 0) {
        throw new HttpError(400, 'The currency cannot be changed once prices or payments exist.', { field: 'currency' });
      }
    }
    // After validation, so that a form with a mistake does not use up a password attempt.
    await confirmAdminPassword(req, store, body, now);
    const settings = await store.settings.update(value, now);
    return json({ settings });
  } catch (e) {
    return fail(e);
  }
}
