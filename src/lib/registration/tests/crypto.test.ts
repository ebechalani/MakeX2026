import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import {
  generateTemporaryPassword, hashPassword, makeKeyHasher, newSessionToken, safeEqual, SESSION_TOKEN_RE, sha256Hex, verifyPassword,
} from '@/lib/registration/server/crypto';

/** Runs fn while counting the calls of crypto.scrypt, with the cost parameters of each call. */
async function scryptRuns(fn: () => Promise<unknown>): Promise<string[]> {
  const target = nodeCrypto as unknown as { scrypt: (...args: unknown[]) => void };
  const original = target.scrypt;
  const runs: string[] = [];
  target.scrypt = (...args: unknown[]) => {
    const o = (typeof args[3] === 'object' && args[3] !== null ? args[3] : {}) as { N?: number; r?: number; p?: number };
    runs.push(`N=${o.N} r=${o.r} p=${o.p}`);
    original(...args);
  };
  syncBuiltinESMExports();
  try {
    await fn();
  } finally {
    target.scrypt = original;
    syncBuiltinESMExports();
  }
  return runs;
}

// First in this file on purpose: it checks the first unknown username of a process (nothing has verified before it).
describe('an unknown username', () => {
  test('costs one scrypt run with the real parameters, also the first one in a process', async () => {
    const unknown = await scryptRuns(async () => assert.equal(await verifyPassword('anything-at-all', null), false));
    const h = await hashPassword('correct horse 9');
    const known = await scryptRuns(async () => assert.equal(await verifyPassword('wrong horse 9', h), false));
    assert.deepEqual(known, ['N=32768 r=8 p=3']);
    assert.deepEqual(unknown, known, 'the same work as a known username with a wrong password');
  });
});

describe('passwords (scrypt)', () => {
  test('the hash format, then verify: right, wrong, unknown user (null)', async () => {
    const h = await hashPassword('correct horse 9');
    assert.match(h, /^scrypt\$32768\$8\$3\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
    assert.equal(await verifyPassword('correct horse 9', h), true);
    assert.equal(await verifyPassword('correct horse 8', h), false);
    assert.equal(await verifyPassword('correct horse 9', null), false);
    assert.notEqual(await hashPassword('correct horse 9'), h, 'a new random salt each time');
  });

  test('a tampered N (2^20) or r (16), or a malformed hash → false', async () => {
    const h = await hashPassword('correct horse 9');
    const parts = h.split('$');
    const withN = [...parts];
    withN[1] = String(2 ** 20);
    const withR = [...parts];
    withR[2] = '16';
    const withN3 = [...parts];
    withN3[1] = String(3 * 2 ** 13); // not a power of two
    for (const bad of [withN, withR, withN3]) assert.equal(await verifyPassword('correct horse 9', bad.join('$')), false);
    assert.equal(await verifyPassword('correct horse 9', 'bcrypt$2b$10$abc'), false);
    assert.equal(await verifyPassword('correct horse 9', ''), false);
  });

  test('NFKC: a full-width or ligature spelling of the same password verifies', async () => {
    const h = await hashPassword('Office-Kite-77');
    const spelled = `${String.fromCharCode(0xff2f)}${String.fromCharCode(0xfb03)}ce-Kite-77`; // full-width O, then the ffi ligature
    assert.equal(await verifyPassword(spelled, h), true);
  });
});

describe('tokens and hashes', () => {
  test('a session token has 43 base64url characters; sha256Hex has 64 hex characters', () => {
    const { token, tokenHash } = newSessionToken();
    assert.match(token, SESSION_TOKEN_RE);
    assert.equal(token.length, 43);
    assert.equal(tokenHash, sha256Hex(token));
    assert.match(tokenHash, /^[0-9a-f]{64}$/);
    assert.notEqual(newSessionToken().token, token);
    assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  test('safeEqual: equal, different, and different lengths without throwing', () => {
    assert.equal(safeEqual('abc', 'abc'), true);
    assert.equal(safeEqual('abc', 'abd'), false);
    assert.doesNotThrow(() => safeEqual('abc', 'abcd'));
    assert.equal(safeEqual('abc', 'abcd'), false);
    assert.equal(safeEqual('', ''), true);
  });

  test('makeKeyHasher is deterministic, separates scopes and depends on the secret', () => {
    const a = makeKeyHasher('secret-one');
    const b = makeKeyHasher('secret-one');
    const c = makeKeyHasher('secret-two');
    assert.equal(a('account', 'school1'), b('account', 'school1'));
    assert.match(a('account', 'school1'), /^[0-9a-f]{64}$/);
    assert.notEqual(a('account', 'school1'), a('ip', 'school1'));
    assert.notEqual(a('account', 'school1'), a('account', 'school2'));
    assert.notEqual(a('account', 'school1'), c('account', 'school1'));
    assert.notEqual(a('account', 'school1'), sha256Hex('account:school1'), 'keyed, not a plain hash');
  });

  test('generateTemporaryPassword: the pattern, and 100 samples are distinct', () => {
    const samples = Array.from({ length: 100 }, () => generateTemporaryPassword());
    for (const s of samples) assert.match(s, /^[a-hjkmnp-z2-9]{4}(-[a-hjkmnp-z2-9]{4}){2}$/);
    assert.equal(new Set(samples).size, 100);
    const used = new Set(samples.join('').replace(/-/g, ''));
    for (const ch of 'ilo01') assert.equal(used.has(ch), false, `no ${ch}`);
  });
});
