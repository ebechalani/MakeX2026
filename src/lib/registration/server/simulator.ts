import 'server-only';
import { computeStatement, simFeeMayStop, simFeeStopped, todayIn } from '../logic';
import { errorCode, isNotSetUp } from './errors';
import type { SimCodeOwner, Store } from './store';
import { withoutRemoved } from './views';

// The simulator check (route 25, design 3.5): is this code good, for this game? The answer holds no name, club, category,
// reason or date, and no kind of code: a class code (supabase/simulator-class-code.sql) gets exactly the answers of a
// student code.

export type SimulatorVerdict = 'ok' | 'unknown' | 'paused';

/**
 * Step 2A: whether the simulator fee stops the codes of an approved account today (logic.ts simFeeStopped). The payments
 * are read only once its stop day has come (never before 4 January 2027) and while it owes the fee: the verified total of
 * its Fees & payments tab, recorded payments included and removed ones left out (views.ts withoutRemoved). A failed read is
 * logged (never the code) and stops nothing: a database error never stops a class.
 */
async function feeStopsCodes(store: Store, accountId: string, account: SimCodeOwner['account'], today: string): Promise<boolean> {
  if (!simFeeMayStop(account, today)) return false;
  try {
    const payments = await withoutRemoved(store, await store.payments.list({ accountId }));
    return simFeeStopped(account, computeStatement([], [], payments).verified_cents, today);
  } catch (e) {
    console.error(`[registration] simulator fee not checked: ${errorCode(e)}`);
    return false;
  }
}

/**
 * Both lookups run at once, so the time of the answer does not tell a class code from a student code. `unknown` when no
 * student row and no account has the code; `paused` when its account is not approved (pending, rejected, suspended), or
 * when its simulator fee stops its codes (feeStopsCodes, for both kinds of code); else `ok`, with one use row for the
 * student (or, for a class code, for the account with no student), game and Beirut day when the account agreed to the use
 * record. A failed use write is logged (never the code) and the answer stays `ok`. A database without class codes answers
 * as before.
 */
export async function checkSimulatorCode(store: Store, code: string, game: string, now: Date): Promise<SimulatorVerdict> {
  const [student, cls] = await Promise.allSettled([store.students.bySimCode(code), store.classCodes.owner(code)]);
  if (student.status === 'rejected') throw student.reason;
  let owner: { student_id: string | null; account_id: string; account: SimCodeOwner['account'] } | null = null;
  if (student.value !== null) owner = { student_id: student.value.id, account_id: student.value.account_id, account: student.value.account };
  else if (cls.status === 'rejected') {
    if (!isNotSetUp(cls.reason)) throw cls.reason;
  } else if (cls.value !== null) owner = { student_id: null, account_id: cls.value.account_id, account: cls.value.account };
  if (owner === null) return 'unknown';
  if (owner.account.status !== 'approved') return 'paused';
  const today = todayIn(now);
  if (await feeStopsCodes(store, owner.account_id, owner.account, today)) return 'paused';
  if (owner.account.sim_consent_at !== null) {
    try {
      await store.simUse.record({ student_id: owner.student_id, account_id: owner.account_id, game, used_on: today });
    } catch (e) {
      console.error(`[registration] simulator use not recorded: ${errorCode(e)}`);
    }
  }
  return 'ok';
}
