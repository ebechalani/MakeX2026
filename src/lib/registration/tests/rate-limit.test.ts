import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { HttpError } from '@/lib/registration/server/http';
import { memoryStore } from '@/lib/registration/server/memory-store';
import { attemptKey, beginAttempt, LIMITS, type LimitCheck } from '@/lib/registration/server/rate-limit';
import { NotSetUpError, type AttemptStore } from '@/lib/registration/server/store';

const hex = () => createHash('sha256').update(randomBytes(16)).digest('hex');
const minutesLater = (m: number) => new Date(Date.now() + m * 60_000);
const tooMany = (minutes: number, retryAfter: string) => (e: unknown) =>
  e instanceof HttpError && e.status === 429 && e.message === `Too many attempts. Please wait ${minutes} minutes and try again.`
  && e.extra.headers?.['Retry-After'] === retryAfter;
async function rows(store: AttemptStore, key: string): Promise<number> {
  return (await store.since([key], new Date(0))).length;
}

describe('LIMITS', () => {
  test('equals the table of 4.7 exactly: five scopes, no shared organiser counter', () => {
    const MIN = 60_000;
    assert.deepEqual(LIMITS, {
      account: { scope: 'account', max: 10, windowMs: 15 * MIN },
      ip: { scope: 'ip', max: 30, windowMs: 15 * MIN },
      admin_ip: { scope: 'admin_ip', max: 5, windowMs: 15 * MIN },
      signup_ip: { scope: 'signup_ip', max: 10, windowMs: 60 * MIN },
      signup_all: { scope: 'signup_all', max: 60, windowMs: 60 * MIN },
    });
    assert.equal('admin' in LIMITS, false);
  });
});

describe('beginAttempt', () => {
  test('40 concurrent attempts on one key: at most 10 pass; the refusals are 429 with Retry-After: 900', async () => {
    const store = memoryStore();
    const key = hex();
    const results = await Promise.allSettled(Array.from({ length: 40 }, () => beginAttempt(store.attempts, [{ limit: LIMITS.account, keyHash: key }])));
    const passed = results.filter((r) => r.status === 'fulfilled').length;
    assert.ok(passed <= 10, `passed ${passed}`); // every attempt is recorded before it counts, so none may pass at all
    const refusals = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map((r) => r.reason);
    assert.equal(refusals.length, 40 - passed);
    assert.ok(refusals.every(tooMany(15, '900')));
    assert.equal(await rows(store.attempts, key), passed, 'refused attempts leave no row');
  });

  test('failures accumulate: the 11th attempt is refused, even if it would be right', async () => {
    const store = memoryStore();
    const key = hex();
    for (let i = 0; i < 10; i += 1) {
      const attempt = await beginAttempt(store.attempts, [{ limit: LIMITS.account, keyHash: key }]);
      await attempt.failed();
    }
    assert.equal(await rows(store.attempts, key), 10);
    await assert.rejects(beginAttempt(store.attempts, [{ limit: LIMITS.account, keyHash: key }]), tooMany(15, '900'));
    assert.equal(await rows(store.attempts, key), 10, 'a refused attempt leaves no row and does not extend the lock');
  });

  test('succeeded(accountKey) clears the account key, not the IP key', async () => {
    const store = memoryStore();
    const account = hex();
    const ip = hex();
    const checks: LimitCheck[] = [{ limit: LIMITS.account, keyHash: account }, { limit: LIMITS.ip, keyHash: ip }];
    for (let i = 0; i < 3; i += 1) await (await beginAttempt(store.attempts, checks)).failed();
    assert.equal(await rows(store.attempts, account), 3);
    assert.equal(await rows(store.attempts, ip), 3);
    await (await beginAttempt(store.attempts, checks)).succeeded(account);
    assert.equal(await rows(store.attempts, account), 0);
    assert.equal(await rows(store.attempts, ip), 3, 'IP rows stay: a log-in to one\'s own account must not reset the IP counter');
  });

  test('succeeded() without a key removes only this attempt', async () => {
    const store = memoryStore();
    const key = hex();
    await (await beginAttempt(store.attempts, [{ limit: LIMITS.admin_ip, keyHash: key }])).failed();
    await (await beginAttempt(store.attempts, [{ limit: LIMITS.admin_ip, keyHash: key }])).succeeded();
    assert.equal(await rows(store.attempts, key), 1);
  });

  test('the tightest limit wins when one attempt is checked against two', async () => {
    const store = memoryStore();
    const account = hex();
    const ip = hex();
    const checks: LimitCheck[] = [{ limit: LIMITS.account, keyHash: account }, { limit: LIMITS.ip, keyHash: ip }];
    for (let i = 0; i < 10; i += 1) await (await beginAttempt(store.attempts, checks)).failed();
    await assert.rejects(beginAttempt(store.attempts, checks), tooMany(15, '900'));
    assert.equal(await rows(store.attempts, ip), 10, 'the refused attempt removed its IP row too');
    // Another username from the same IP still passes: 11 ≤ 30.
    await (await beginAttempt(store.attempts, [{ limit: LIMITS.account, keyHash: hex() }, { limit: LIMITS.ip, keyHash: ip }])).failed();
  });

  test('16 minutes later the account passes again', async () => {
    const store = memoryStore();
    const key = hex();
    for (let i = 0; i < 10; i += 1) await (await beginAttempt(store.attempts, [{ limit: LIMITS.account, keyHash: key }])).failed();
    await assert.rejects(beginAttempt(store.attempts, [{ limit: LIMITS.account, keyHash: key }]), tooMany(15, '900'));
    await beginAttempt(store.attempts, [{ limit: LIMITS.account, keyHash: key }], minutesLater(16));
  });

  test('signup_ip refuses the 11th attempt within an hour, signup_all the 61st (rows written directly)', async () => {
    const store = memoryStore();
    const ip = hex();
    const all = hex();
    await store.attempts.record(Array.from({ length: 9 }, () => ({ scope: 'signup_ip' as const, key_hash: ip })));
    await beginAttempt(store.attempts, [{ limit: LIMITS.signup_ip, keyHash: ip }]); // the 10th passes
    await assert.rejects(beginAttempt(store.attempts, [{ limit: LIMITS.signup_ip, keyHash: ip }]), tooMany(60, '3600'));
    await beginAttempt(store.attempts, [{ limit: LIMITS.signup_ip, keyHash: ip }], minutesLater(61));

    await store.attempts.record(Array.from({ length: 59 }, () => ({ scope: 'signup_all' as const, key_hash: all })));
    await beginAttempt(store.attempts, [{ limit: LIMITS.signup_all, keyHash: all }]); // the 60th passes
    await assert.rejects(beginAttempt(store.attempts, [{ limit: LIMITS.signup_all, keyHash: all }]), tooMany(60, '3600'));
  });

  test('the organiser limit: 5 per IP in 15 minutes', async () => {
    const store = memoryStore();
    const key = hex();
    for (let i = 0; i < 5; i += 1) await (await beginAttempt(store.attempts, [{ limit: LIMITS.admin_ip, keyHash: key }])).failed();
    await assert.rejects(beginAttempt(store.attempts, [{ limit: LIMITS.admin_ip, keyHash: key }]), tooMany(15, '900'));
  });
});

describe('attemptKey', () => {
  const KEYS = ['REGISTRATION_DEMO_STORE', 'SUPABASE_SERVICE_ROLE_KEY', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'VERCEL', 'VERCEL_ENV'];
  let saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
    for (const k of KEYS) delete process.env[k];
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  test('without a service key and without demo mode → NotSetUpError', () => {
    assert.throws(() => attemptKey('account', 'school1'), NotSetUpError);
  });

  test('demo mode: a random key per process, stable, 64 hex characters, one key per scope', () => {
    process.env.REGISTRATION_DEMO_STORE = 'memory';
    const k = attemptKey('account', 'school1');
    assert.match(k, /^[0-9a-f]{64}$/);
    assert.equal(attemptKey('account', 'school1'), k);
    assert.notEqual(attemptKey('ip', 'school1'), k);
    assert.notEqual(attemptKey('account', 'school2'), k);
    assert.notEqual(k, createHash('sha256').update('account:school1').digest('hex'), 'not readable without the secret');
  });

  test('with a service key: keyed from it, and a new key gives new hashes', () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = `sb_secret_${randomBytes(12).toString('hex')}`;
    const k1 = attemptKey('signup_all', 'all');
    assert.equal(attemptKey('signup_all', 'all'), k1);
    process.env.SUPABASE_SERVICE_ROLE_KEY = `sb_secret_${randomBytes(12).toString('hex')}`;
    assert.notEqual(attemptKey('signup_all', 'all'), k1);
  });
});
