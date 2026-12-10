import 'server-only';
import { randomInt } from 'node:crypto';
import type { Account } from '../types';
import { errorCode, isDuplicate, isNotSetUp } from './errors';
import type { Store } from './store';

// The class code of a school or club (supabase/simulator-class-code.sql): one per approved account, for its students who
// are not registered for the competition. Same form as a student code (8 of the 31 characters), so the simulator site
// cannot tell the two apart. The portal makes it (a column default cannot fill an update): at approval, at reactivation,
// and when an approved club opens its dashboard without one. "New class code" replaces it; the old one stops at once.
// Before the SQL file is run, the store answers NotSetUpError: nothing is made or shown, and every other screen works.

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const RETRIES = 3;

/** 8 characters from the 31, from the strong generator (each equally likely). */
export function newClassCode(): string {
  let code = '';
  for (let i = 0; i < 8; i += 1) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

/** Another account or a student has the code drawn (about 1 in 852 billion per code): draw again. */
function isClash(e: unknown): boolean {
  return isDuplicate(e) && (e as Error).message.includes('reg_accounts_sim_class_code');
}

async function drawing(write: (code: string) => Promise<string | null>): Promise<string | null> {
  for (let retry = 0; ; retry += 1) {
    try {
      return await write(newClassCode());
    } catch (e) {
      if (!isClash(e)) throw e;
      if (retry >= RETRIES) throw new Error('class code: no free code after 4 tries');
    }
  }
}

/** The account's class code, made now if it has none. Null when there is no such account. */
export async function ensureClassCode(store: Store, accountId: string): Promise<string | null> {
  const code = await store.classCodes.get(accountId);
  return code ?? drawing((c) => store.classCodes.setIfEmpty(accountId, c));
}

/** "New class code": a new code at once; the old one answers "unknown" from now on. Null when there is no such account. */
export async function renewClassCode(store: Store, accountId: string): Promise<string | null> {
  return drawing((c) => store.classCodes.replace(accountId, c));
}

/**
 * After an approval or a reactivation (route 16): the account gets its class code if it has none. A failure never undoes
 * the approval; a database without the column stays silent (nothing to make yet), any other failure is logged.
 */
export async function classCodeAfterApproval(store: Store, accountId: string): Promise<void> {
  try {
    await ensureClassCode(store, accountId);
  } catch (e) {
    if (!isNotSetUp(e)) console.error(`[registration] class code not made: ${errorCode(e)}`);
  }
}

/** For the club's dashboard: its class code (made if missing), or null when not approved or when it cannot be read. */
export async function classCodeForDashboard(store: Store, account: Account): Promise<string | null> {
  if (account.status !== 'approved') return null;
  try {
    return await ensureClassCode(store, account.id);
  } catch (e) {
    if (!isNotSetUp(e)) console.error(`[registration] class code not read: ${errorCode(e)}`);
    return null;
  }
}

/** For the organiser's overview: account id → class code, or null when the database has no class codes yet (or on failure). */
export async function classCodesForOverview(store: Store): Promise<Record<string, string> | null> {
  try {
    const out: Record<string, string> = {};
    for (const row of await store.classCodes.list()) out[row.account_id] = row.code;
    return out;
  } catch (e) {
    if (!isNotSetUp(e)) console.error(`[registration] class codes not read: ${errorCode(e)}`);
    return null;
  }
}
