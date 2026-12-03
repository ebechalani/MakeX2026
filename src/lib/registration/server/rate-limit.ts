import 'server-only';
import { randomBytes } from 'node:crypto';
import { makeKeyHasher } from './crypto';
import { demoStoreEnabled, supabaseEnv } from './env';
import { NotSetUpError } from './errors';
import { HttpError } from './http';
import type { AttemptScope, AttemptStore } from './store';

// Rate limits and lockout that hold on serverless (design 4.7): attempts are rows in reg_login_attempts.

export interface Limit {
  scope: AttemptScope;
  max: number;
  windowMs: number;
}

const MIN = 60_000;

/** One limit per scope. There is no shared counter of all log-ins: it would let anyone lock every school out. */
export const LIMITS = {
  account: { scope: 'account', max: 10, windowMs: 15 * MIN }, // school log-ins and password changes per username
  ip: { scope: 'ip', max: 30, windowMs: 15 * MIN }, // school log-ins and password changes per IP bucket
  admin_ip: { scope: 'admin_ip', max: 5, windowMs: 15 * MIN }, // organiser log-ins and password confirmations per IP bucket
  signup_ip: { scope: 'signup_ip', max: 10, windowMs: 60 * MIN }, // sign-ups per IP bucket
  signup_all: { scope: 'signup_all', max: 60, windowMs: 60 * MIN }, // all sign-ups together
} as const satisfies Record<AttemptScope, Limit>;

export interface LimitCheck {
  limit: Limit;
  keyHash: string;
}

/**
 * Records the attempt first (its own committed write), then counts the rows in the window, this one included. Requests
 * that run at the same time therefore see each other, and at most `max` get through per window. A refused attempt
 * removes its own rows, so being refused does not extend the lock. Called before any password work.
 */
export async function beginAttempt(
  store: AttemptStore,
  checks: LimitCheck[],
  now: Date = new Date(),
): Promise<{ failed(): Promise<void>; succeeded(clearKeyHash?: string): Promise<void> }> {
  const ids = await store.record(checks.map((c) => ({ scope: c.limit.scope, key_hash: c.keyHash })));
  const widest = Math.max(...checks.map((c) => c.limit.windowMs));
  const rows = await store.since(
    checks.map((c) => c.keyHash),
    new Date(now.getTime() - widest),
  );
  const over = checks.find((c) => {
    const from = now.getTime() - c.limit.windowMs;
    return rows.filter((r) => r.key_hash === c.keyHash && Date.parse(r.created_at) >= from).length > c.limit.max;
  });
  if (over) {
    await store.remove(ids);
    const minutes = Math.round(over.limit.windowMs / MIN);
    throw new HttpError(429, `Too many attempts. Please wait ${minutes} minutes and try again.`, {
      headers: { 'Retry-After': String(over.limit.windowMs / 1000) },
    });
  }
  if (Math.random() < 0.02) await store.purge(new Date(now.getTime() - 24 * 60 * MIN));
  return {
    /** Wrong password: the rows stay and count against every limit. */
    async failed(): Promise<void> {},
    /** Right password: this attempt is forgotten, and so are the past failures of `clearKeyHash` (never an IP key). */
    async succeeded(clearKeyHash?: string): Promise<void> {
      await store.remove(ids);
      if (clearKeyHash) await store.clearKey(clearKeyHash);
    },
  };
}

let demoSecret: string | undefined;
let hasher: { secret: string; hash: (scope: string, value: string) => string } | undefined;

/**
 * HMAC-SHA256 of (scope, value), keyed by HKDF of the service-role key, or by a random key per process in demo mode:
 * the table never holds a readable username or IP. NotSetUpError when no secret is available.
 */
export function attemptKey(scope: AttemptScope, value: string): string {
  const env = supabaseEnv();
  const secret = env ? env.serviceKey : demoStoreEnabled() ? (demoSecret ??= randomBytes(32).toString('hex')) : null;
  if (!secret) throw new NotSetUpError('no secret for the rate-limit keys (SUPABASE_SERVICE_ROLE_KEY)');
  if (!hasher || hasher.secret !== secret) hasher = { secret, hash: makeKeyHasher(secret) };
  return hasher.hash(scope, value);
}
