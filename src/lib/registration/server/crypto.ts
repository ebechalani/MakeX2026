import 'server-only';
import { createHash, createHmac, hkdfSync, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

// Passwords, session tokens and keyed hashes (design 4.5). Plain passwords are never stored or logged.

// scrypt N = 2^15, r = 8, p = 3 with a 32-byte key and a 16-byte salt. 128·N·r = 32 MiB is exactly Node's default
// maxmem, which fails ("memory limit exceeded"), so maxmem is always passed: 256·N·r (64 MiB).
const N = 2 ** 15;
const R = 8;
const P = 3;
const KEY_LEN = 32;
const SALT_LEN = 16;

function scryptKey(password: string, salt: Buffer, n: number, r: number, p: number, keyLen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, keyLen, { N: n, r, p, maxmem: 256 * n * r }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

/** `scrypt$32768$8$3$<salt base64url>$<key base64url>`: the parameters travel with the hash. */
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(SALT_LEN);
  const key = await scryptKey(pw, salt, N, R, P, KEY_LEN);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

const HASH_RE = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9_-]{16,})\$([A-Za-z0-9_-]{22,})$/;
/**
 * The hash an unknown username is checked against: the parameters of hashPassword, made once from random bytes that were
 * thrown away. A constant, so that even the first unknown username of a process costs one scrypt run, not two.
 */
const DUMMY_HASH = 'scrypt$32768$8$3$GGIsQPSYDCBQjWU9uAasZQ$stTsAf2OzNaod4EceasgigXMqS5ezWvy08tiXsgsQdE';

/**
 * Constant-time check. Only N = 2^14 to 2^17 (a power of two), r = 8 and p = 1 to 8 are accepted. An unknown username
 * (stored = null) is checked against a dummy hash, so it costs the same time and returns false.
 */
export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  const target = stored ?? DUMMY_HASH;
  const m = HASH_RE.exec(target);
  if (!m) return false;
  const n = Number(m[1]);
  const r = Number(m[2]);
  const p = Number(m[3]);
  if (n < 2 ** 14 || n > 2 ** 17 || (n & (n - 1)) !== 0 || r !== 8 || p < 1 || p > 8) return false;
  const expected = Buffer.from(m[5], 'base64url');
  const actual = await scryptKey(pw, Buffer.from(m[4], 'base64url'), n, r, p, expected.length);
  return timingSafeEqual(actual, expected) && stored !== null;
}

/** A session token: 32 random bytes in base64url (43 characters). */
export const SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function sha256Hex(v: string): string {
  return createHash('sha256').update(v, 'utf8').digest('hex');
}

/** 256-bit random token for the cookie; only a hash of it is stored. */
export function newSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: sha256Hex(token) };
}

/** Constant-time equality for strings of any length (timingSafeEqual itself throws when the lengths differ). */
export function safeEqual(a: string, b: string): boolean {
  const da = createHash('sha256').update(a, 'utf8').digest();
  const db = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(da, db);
}

/** Keyed hash for rate-limit keys (usernames, IP buckets): not reversible without the server secret. */
export function makeKeyHasher(secret: string): (scope: string, value: string) => string {
  const key = Buffer.from(hkdfSync('sha256', secret, 'makex-registration', 'rate-limit-v1', 32));
  return (scope, value) => createHmac('sha256', key).update(`${scope}:${value}`, 'utf8').digest('hex');
}

// No i, l, o, 0 or 1: the organiser reads the password out or sends it on WhatsApp.
const TEMPORARY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** The organiser's one-time password for a school: `xxxx-xxxx-xxxx`, 12 characters of 31 (about 59 bits). */
export function generateTemporaryPassword(): string {
  const groups: string[] = [];
  for (let g = 0; g < 3; g += 1) {
    let group = '';
    for (let i = 0; i < 4; i += 1) group += TEMPORARY_ALPHABET[randomInt(TEMPORARY_ALPHABET.length)];
    groups.push(group);
  }
  return groups.join('-');
}
