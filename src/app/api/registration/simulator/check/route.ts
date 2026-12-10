export const runtime = 'nodejs';

import type { NextRequest } from 'next/server';
import { safeEqual } from '@/lib/registration/server/crypto';
import { simulatorCheckSecrets } from '@/lib/registration/server/env';
import { getStore } from '@/lib/registration/server/get-store';
import { fail, HttpError, json, readJson } from '@/lib/registration/server/http';
import { checkSimulatorCode } from '@/lib/registration/server/simulator';
import { SIM_CODE_RE, SIM_GAME_RE } from '@/lib/registration/validate';

// Route 25: POST /api/registration/simulator/check { code, game } → { verdict: 'ok' | 'unknown' | 'paused' } (design 3.5
// and 7). The caller is the server of www.makexlebanon.com, which sends no Origin: the shared secret is the guard, so
// there is no same-origin check here. Nothing touches the database before the secret and the body have passed.

const REFUSED = 'This request was refused.';

export async function POST(req: NextRequest) {
  try {
    const now = new Date();
    const secrets = simulatorCheckSecrets();
    if (secrets.length === 0) throw new HttpError(401, REFUSED); // no secret on the portal: the same answer as a wrong one
    const auth = req.headers.get('authorization') ?? '';
    let allowed = false;
    for (const secret of secrets) if (safeEqual(auth, `Bearer ${secret}`)) allowed = true;
    if (!allowed) throw new HttpError(401, REFUSED);
    const body = await readJson(req, 512);
    const { code, game } = body;
    if (Object.keys(body).length !== 2 || typeof code !== 'string' || !SIM_CODE_RE.test(code)
      || typeof game !== 'string' || !SIM_GAME_RE.test(game)) {
      throw new HttpError(400, REFUSED);
    }
    const verdict = await checkSimulatorCode(getStore(), code, game, now);
    return json({ verdict });
  } catch (e) {
    return fail(e);
  }
}
