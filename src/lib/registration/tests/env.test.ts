import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { serviceDb } from '@/lib/registration/server/db';
import { adminPassword, demoStoreEnabled, supabaseEnv } from '@/lib/registration/server/env';
import { NotSetUpError } from '@/lib/registration/server/errors';

// Every case starts from an environment without these variables and puts the previous values back afterwards.
const KEYS = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'REGISTRATION_ADMIN_PASSWORD',
  'REGISTRATION_DEMO_STORE', 'VERCEL', 'VERCEL_ENV', 'ADMIN_PASSWORD'] as const;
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

/** A password made at run time (the repository holds none); 16 base64url characters without "makex". */
function runtimePassword(bytes = 12): string {
  for (;;) {
    const v = randomBytes(bytes).toString('base64url');
    if (!v.toLowerCase().includes('makex')) return v;
  }
}
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
const jwt = (payload: unknown) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.${randomBytes(8).toString('base64url')}`;

/** Runs fn with console.error captured; returns what was logged. */
function capture(fn: () => void): string[] {
  const logged: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
  try { fn(); } finally { console.error = original; }
  return logged;
}

describe('adminPassword (REGISTRATION_ADMIN_PASSWORD)', () => {
  test('unset → null; the legacy ADMIN_PASSWORD is never read', () => {
    assert.equal(adminPassword(), null);
    process.env.ADMIN_PASSWORD = runtimePassword(18);
    assert.equal(adminPassword(), null);
  });
  test('15 characters → null', () => {
    process.env.REGISTRATION_ADMIN_PASSWORD = 'x'.repeat(15);
    assert.equal(adminPassword(), null);
  });
  test('16 characters containing MakeX (any case) → null', () => {
    process.env.REGISTRATION_ADMIN_PASSWORD = 'MakeX' + 'a'.repeat(11);
    assert.equal(adminPassword(), null);
    process.env.REGISTRATION_ADMIN_PASSWORD = 'a'.repeat(11) + 'mAkEx';
    assert.equal(adminPassword(), null);
  });
  test('16 random characters → the value', () => {
    const value = runtimePassword(12);
    assert.equal(value.length, 16);
    process.env.REGISTRATION_ADMIN_PASSWORD = value;
    assert.equal(adminPassword(), value);
  });
});

describe('supabaseEnv', () => {
  const url = 'https://project.supabase.co';
  test('URL and key → the object; either missing → null', () => {
    const key = runtimePassword(24);
    process.env.NEXT_PUBLIC_SUPABASE_URL = url;
    assert.equal(supabaseEnv(), null);
    process.env.SUPABASE_SERVICE_ROLE_KEY = key;
    assert.deepEqual(supabaseEnv(), { url, serviceKey: key });
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    assert.equal(supabaseEnv(), null);
  });
  test('null, with a log line, when the anon key variable holds a secret', () => {
    const key = runtimePassword(24);
    process.env.NEXT_PUBLIC_SUPABASE_URL = url;
    process.env.SUPABASE_SERVICE_ROLE_KEY = key;
    for (const anon of ['sb_secret_x', key, jwt({ role: 'service_role', iss: 'supabase' })]) {
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anon;
      let result: unknown = 'not called';
      const logged = capture(() => { result = supabaseEnv(); });
      assert.equal(result, null);
      assert.deepEqual(logged, ['[registration] a secret key is in NEXT_PUBLIC_SUPABASE_ANON_KEY']);
    }
  });
  test('an anon JWT, a publishable key or an unparsable token → the object', () => {
    const key = runtimePassword(24);
    process.env.NEXT_PUBLIC_SUPABASE_URL = url;
    process.env.SUPABASE_SERVICE_ROLE_KEY = key;
    for (const anon of [jwt({ role: 'anon' }), 'sb_publishable_abc', 'abc.!!!not-base64-json.def', 'x.y']) {
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anon;
      const logged = capture(() => assert.deepEqual(supabaseEnv(), { url, serviceKey: key }));
      assert.deepEqual(logged, []);
    }
  });
});

describe('demoStoreEnabled', () => {
  test('unset or another value → false; memory → true', () => {
    assert.equal(demoStoreEnabled(), false);
    process.env.REGISTRATION_DEMO_STORE = 'postgres';
    assert.equal(demoStoreEnabled(), false);
    process.env.REGISTRATION_DEMO_STORE = 'memory';
    assert.equal(demoStoreEnabled(), true);
  });
  test('memory on Vercel or next to a service key → throws', () => {
    process.env.REGISTRATION_DEMO_STORE = 'memory';
    for (const [k, v] of [['VERCEL', '1'], ['VERCEL_ENV', 'preview'], ['VERCEL_ENV', 'production'], ['SUPABASE_SERVICE_ROLE_KEY', 'k']]) {
      process.env[k] = v;
      assert.throws(() => demoStoreEnabled(), /refused on Vercel/);
      delete process.env[k];
    }
    assert.equal(demoStoreEnabled(), true);
  });
});

describe('serviceDb', () => {
  test('throws NotSetUpError without the environment', () => {
    assert.throws(() => serviceDb(), NotSetUpError);
  });
  test('is created lazily, cached, and made again when the key changes (no network call on creation)', () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = runtimePassword(24);
    const a = serviceDb();
    assert.equal(serviceDb(), a);
    process.env.SUPABASE_SERVICE_ROLE_KEY = runtimePassword(24);
    const b = serviceDb();
    assert.notEqual(b, a);
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'sb_secret_x';
    capture(() => assert.throws(() => serviceDb(), NotSetUpError));
  });
});
