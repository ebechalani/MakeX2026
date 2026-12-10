import 'server-only';
import { todayIn } from '../logic';
import { errorCode } from './errors';
import type { Store } from './store';

// The simulator check (route 25, design 3.5): is this code good, for this game? The answer holds no name, club, category,
// reason or date, and no kind of code.

export type SimulatorVerdict = 'ok' | 'unknown' | 'paused';

/**
 * `unknown` when no student row has the code; `paused` when its account is not approved (pending, rejected, suspended);
 * else `ok`, with one use row for the student, game and Beirut day when the account agreed to the use record. A failed
 * use write is logged (never the code) and the answer stays `ok`. Step 2A adds the fee stop here.
 */
export async function checkSimulatorCode(store: Store, code: string, game: string, now: Date): Promise<SimulatorVerdict> {
  const row = await store.students.bySimCode(code);
  if (row === null) return 'unknown';
  if (row.account.status !== 'approved') return 'paused';
  if (row.account.sim_consent_at !== null) {
    try {
      await store.simUse.record({ student_id: row.id, account_id: row.account_id, game, used_on: todayIn(now) });
    } catch (e) {
      console.error(`[registration] simulator use not recorded: ${errorCode(e)}`);
    }
  }
  return 'ok';
}
