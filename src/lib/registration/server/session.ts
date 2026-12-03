import 'server-only';
import type { NextRequest, NextResponse } from 'next/server';
import type { Account, AccountStatus } from '../types';
import { validateAdminConfirm } from '../validate';
import { SESSION_TOKEN_RE, newSessionToken, safeEqual, sha256Hex } from './crypto';
import { adminPassword } from './env';
import { HttpError, clientIpBucket, valid } from './http';
import { LIMITS, attemptKey, beginAttempt } from './rate-limit';
import type { SessionKind, Store } from './store';

// Sessions, cookies and guards (design 4.6). The cookie holds a random token; the database holds only a hash of it.

/** Each cookie is sent only to the API paths that need it (D13). */
export const SESSIONS = {
  school: { cookie: 'makex_reg_school', path: '/api/registration', maxAgeSeconds: 7 * 24 * 60 * 60 },
  admin: { cookie: 'makex_reg_admin', path: '/api/registration/admin', maxAgeSeconds: 12 * 60 * 60 },
} as const satisfies Record<SessionKind, { cookie: string; path: string; maxAgeSeconds: number }>;

const ADMIN_NOT_SET_UP = 'Organiser login is not set up. Set REGISTRATION_ADMIN_PASSWORD (at least 16 characters with at least 10 different ones, not only digits, without the word makex) in Vercel and redeploy.';

const NOT_APPROVED: Record<Exclude<AccountStatus, 'approved'>, string> = {
  pending: 'Your account is waiting for approval.',
  rejected: 'Your sign-up was not accepted.',
  suspended: 'Your account is suspended.',
};

/**
 * The stored hash of a token. School: sha256(token). Organiser: sha256(token + ':' + sha256(password)), so that a change
 * of REGISTRATION_ADMIN_PASSWORD ends every open organiser session at once (D15); null while the password is not set.
 */
function storedHash(kind: SessionKind, token: string): string | null {
  if (kind === 'school') return sha256Hex(token);
  const password = adminPassword();
  return password === null ? null : sha256Hex(`${token}:${sha256Hex(password)}`);
}

/** How many times the Cookie header names this cookie, split as Next splits it (request.cookies keeps only the last). */
function cookieCount(req: NextRequest, name: string): number {
  const pairs = (req.headers.get('cookie') ?? '').split(/; */);
  return pairs.filter((pair) => (pair.includes('=') ? pair.slice(0, pair.indexOf('=')) : pair) === name).length;
}

/**
 * Read from request.cookies: next/headers cookies() throws outside a Next request scope (tests). Two cookies of one name
 * mean that another one was planted with a wider path (a script on the portal's origin can do that, see D16): the
 * browser sends it last, request.cookies would keep it, and the school would work inside the planter's account. Then
 * there is no session at all.
 */
export function readSessionCookie(req: NextRequest, kind: SessionKind): string | null {
  const name = SESSIONS[kind].cookie;
  if (cookieCount(req, name) > 1) return null;
  const value = req.cookies.get(name)?.value;
  return value && SESSION_TOKEN_RE.test(value) ? value : null;
}

export function setSessionCookie(res: NextResponse, kind: SessionKind, token: string): void {
  const s = SESSIONS[kind];
  res.cookies.set(s.cookie, token, { httpOnly: true, secure: true, sameSite: 'lax', path: s.path, maxAge: s.maxAgeSeconds });
}

/** Cleared with the same name, path and attributes: cookies.delete() would drop Secure, HttpOnly and SameSite. */
export function clearSessionCookie(res: NextResponse, kind: SessionKind): void {
  const s = SESSIONS[kind];
  res.cookies.set(s.cookie, '', { httpOnly: true, secure: true, sameSite: 'lax', path: s.path, maxAge: 0 });
}

/** Stores a new session (school 7 days, organiser 12 hours) and returns the token for the cookie. */
export async function startSession(store: Store, kind: SessionKind, accountId: string | null, now: Date = new Date()): Promise<string> {
  const { token } = newSessionToken();
  const tokenHash = storedHash(kind, token);
  if (tokenHash === null) throw new HttpError(503, ADMIN_NOT_SET_UP);
  if (Math.random() < 0.02) await store.sessions.purgeExpired(now);
  const expiresAt = new Date(now.getTime() + SESSIONS[kind].maxAgeSeconds * 1000);
  await store.sessions.insert({ token_hash: tokenHash, kind, account_id: accountId, expires_at: expiresAt.toISOString() });
  return token;
}

/** Log-out: deletes the session row of the cookie, if any. */
export async function endSession(req: NextRequest, store: Store, kind: SessionKind): Promise<void> {
  const token = readSessionCookie(req, kind);
  const tokenHash = token ? storedHash(kind, token) : null;
  if (tokenHash) await store.sessions.remove(tokenHash);
}

/** Every school route starts here. The account comes from the session (live row, any status), never from the body. */
export async function requireSchool(req: NextRequest, store: Store): Promise<Account> {
  const token = readSessionCookie(req, 'school');
  const found = token ? await store.sessions.find(sha256Hex(token), 'school', new Date()) : null;
  if (!found || !found.account) throw new HttpError(401, 'Please log in.');
  return found.account;
}

/** Students and payments need an approved account; status changes apply on the next request. */
export function requireApproved(account: Account): void {
  if (account.status !== 'approved') throw new HttpError(403, NOT_APPROVED[account.status]);
}

export async function requireAdmin(req: NextRequest, store: Store): Promise<void> {
  const token = readSessionCookie(req, 'admin');
  const tokenHash = token ? storedHash('admin', token) : null;
  const found = tokenHash ? await store.sessions.find(tokenHash, 'admin', new Date()) : null;
  if (!found) throw new HttpError(401, 'Please log in as organiser.');
}

/**
 * The organiser password asked again (routes 15 and 18, D16), after requireAdmin. Counted per IP with the organiser
 * log-ins; a wrong password keeps its attempt row.
 */
export async function confirmAdminPassword(req: NextRequest, store: Store, body: Record<string, unknown>, now: Date): Promise<void> {
  const given = valid(validateAdminConfirm(body));
  const expected = adminPassword();
  if (expected === null) throw new HttpError(503, ADMIN_NOT_SET_UP);
  const attempt = await beginAttempt(
    store.attempts,
    [{ limit: LIMITS.admin_ip, keyHash: attemptKey('admin_ip', clientIpBucket(req)) }],
    now,
  );
  if (!safeEqual(given, expected)) {
    await attempt.failed();
    throw new HttpError(400, 'The organiser password is not correct.', { field: 'admin_password' });
  }
  await attempt.succeeded();
}
