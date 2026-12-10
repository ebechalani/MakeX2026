// Helpers for routes.test.ts: requests as the browser sends them, cookies, and the usual set-up steps (design 6.1).
// Every organiser password is made at run time; the repository holds none, not even a test one.
import { randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import { PATCH as accountStatusPATCH } from '@/app/api/registration/admin/accounts/[id]/route';
import { POST as adminLoginPOST } from '@/app/api/registration/admin/login/route';
import { POST as signupPOST } from '@/app/api/registration/signup/route';
import { getDemoStore, resetDemoStore } from '@/lib/registration/server/get-store';
import type { MemoryStore } from '@/lib/registration/server/memory-store';

export const ORIGIN = 'https://make-x2026.vercel.app';
/** The headers a browser adds to a same-origin fetch of the portal. */
export const SAME_ORIGIN: Readonly<Record<string, string>> = { origin: ORIGIN, host: 'make-x2026.vercel.app', 'sec-fetch-site': 'same-origin' };

/** `headers` adds or replaces headers; a null value removes one (for example `{ origin: null }`). */
export interface ReqOptions {
  cookie?: string;
  headers?: Record<string, string | null>;
}

function buildHeaders(opts: ReqOptions, base: Record<string, string> = {}): Headers {
  const h = new Headers({ ...SAME_ORIGIN, ...base });
  for (const [name, value] of Object.entries(opts.headers ?? {})) {
    if (value === null) h.delete(name);
    else h.set(name, value);
  }
  if (opts.cookie) h.set('cookie', opts.cookie);
  return h;
}

/** A JSON request (POST by default). */
export function jsonReq(path: string, body: unknown, opts: ReqOptions & { method?: 'POST' | 'PATCH' | 'DELETE' } = {}): NextRequest {
  return new NextRequest(`${ORIGIN}${path}`, {
    method: opts.method ?? 'POST',
    headers: buildHeaders(opts, { 'content-type': 'application/json' }),
    body: JSON.stringify(body),
  });
}

/** A multipart POST (the browser sets the boundary). */
export function formReq(path: string, form: FormData, opts: ReqOptions = {}): NextRequest {
  return new NextRequest(`${ORIGIN}${path}`, { method: 'POST', headers: buildHeaders(opts), body: form });
}

export function getReq(path: string, opts: ReqOptions = {}): NextRequest {
  return new NextRequest(`${ORIGIN}${path}`, { method: 'GET', headers: buildHeaders(opts) });
}

/** A DELETE carries no body. */
export function deleteReq(path: string, opts: ReqOptions = {}): NextRequest {
  return new NextRequest(`${ORIGIN}${path}`, { method: 'DELETE', headers: buildHeaders(opts) });
}

/** The context Next passes to a handler of a dynamic segment. */
export function ctx(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

/** The whole Set-Cookie line of a cookie, attributes included. */
export function setCookieLine(res: Response, name: string): string | undefined {
  return res.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
}

/** `name=value` of a cookie the answer sets, ready for a `cookie` request header. */
export function cookieOf(res: Response, name: string): string {
  const line = setCookieLine(res, name);
  if (!line) throw new Error(`the answer sets no ${name} cookie`);
  return line.split(';')[0];
}

let ipCount = 0;
/** A new IPv4 address on each call, so that only the tests that aim at a limit hit one. */
export function freshIp(): string {
  ipCount += 1;
  return `10.${(ipCount >> 16) & 255}.${(ipCount >> 8) & 255}.${ipCount & 255}`;
}

/** 24 base64url characters made at run time, never containing "makex". */
export function runtimeAdminPassword(): string {
  for (;;) {
    const value = randomBytes(18).toString('base64url');
    if (!value.toLowerCase().includes('makex') && new Set(value).size >= 10) return value;
  }
}

/** Before each route test (6.1): demo mode on, no Vercel, service-key or simulator secret variable, a fresh organiser password and store. */
export function resetRouteEnv(): void {
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SIMULATOR_CHECK_SECRET; // the simulator check tests set their own, made at run time
  process.env.REGISTRATION_DEMO_STORE = 'memory';
  process.env.REGISTRATION_ADMIN_PASSWORD = runtimeAdminPassword();
  resetDemoStore();
}

/** The demo memory store, for writing rows straight into it. */
export function demo(): MemoryStore {
  const store = getDemoStore();
  if (!store) throw new Error('demo mode is off');
  return store;
}

/** Runs fn with console.error silenced (routes that answer 500 or 503 log one line); returns what was logged. */
export async function quietly<T>(fn: () => Promise<T>): Promise<{ value: T; logged: string[] }> {
  const logged: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
  try {
    return { value: await fn(), logged };
  } finally {
    console.error = original;
  }
}

/** A password that the sign-up rules accept (made up for the tests). */
export const SCHOOL_PASSWORD = 'quiet-harbour-lamp-58';

let schoolCount = 0;
/** A complete sign-up body with a new username; `over` replaces or adds keys. */
export function signupBody(over: Record<string, unknown> = {}): Record<string, unknown> {
  schoolCount += 1;
  const base: Record<string, unknown> = {
    org_name: `Cedar School ${schoolCount}`, org_type: 'school', contact_name: 'Sam Coach', phone: '+961 3 123 456',
    email: `coach${schoolCount}@example.org`, username: `school-${schoolCount}-${randomBytes(2).toString('hex')}`,
    password: SCHOOL_PASSWORD, consent: true,
  };
  return { ...base, ...over };
}

export interface SignedUp {
  id: string;
  username: string;
  password: string;
  cookie: string; // makex_reg_school=<token>
  res: Response;
}

/** Signs a school up through route 1, from a fresh IP. */
export async function signUp(over: Record<string, unknown> = {}): Promise<SignedUp> {
  const body = signupBody(over);
  const res = await signupPOST(jsonReq('/api/registration/signup', body, { headers: { 'x-real-ip': freshIp() } }));
  if (res.status !== 201) throw new Error(`sign-up failed: ${res.status} ${await res.text()}`);
  const username = String(body.username).trim().toLowerCase();
  const account = await demo().accounts.byUsername(username);
  if (!account) throw new Error('the account was not stored');
  return { id: account.id, username, password: String(body.password), cookie: cookieOf(res, 'makex_reg_school'), res };
}

/** Logs the organiser in through route 12, from a fresh IP: `makex_reg_admin=<token>`. */
export async function adminCookie(): Promise<string> {
  const res = await adminLoginPOST(jsonReq('/api/registration/admin/login', { password: process.env.REGISTRATION_ADMIN_PASSWORD },
    { headers: { 'x-real-ip': freshIp() } }));
  if (res.status !== 200) throw new Error(`organiser log-in failed: ${res.status} ${await res.text()}`);
  return cookieOf(res, 'makex_reg_admin');
}

/** Sets an account's status through route 16. */
export async function setStatus(id: string, status: 'approved' | 'rejected' | 'suspended', admin?: string): Promise<Response> {
  const cookie = admin ?? (await adminCookie());
  return accountStatusPATCH(jsonReq(`/api/registration/admin/accounts/${id}`, { status }, { method: 'PATCH', cookie }), ctx(id));
}

/** Approves an account through route 16. */
export async function approve(id: string, admin?: string): Promise<Response> {
  const res = await setStatus(id, 'approved', admin);
  if (res.status !== 200) throw new Error(`approval failed: ${res.status}`);
  return res;
}

/** A simulator check secret made at run time: 40 base64url characters, 12 or more different, never containing "makex". */
export function runtimeSimulatorSecret(): string {
  for (;;) {
    const value = randomBytes(30).toString('base64url');
    if (!value.toLowerCase().includes('makex') && new Set(value).size >= 12) return value;
  }
}

/** A call of the simulator check as the server of www.makexlebanon.com sends it: no Origin, no cookie. */
export function simulatorReq(body: unknown, auth: string | null, headers: Record<string, string> = {}): NextRequest {
  const h = new Headers({ 'content-type': 'application/json', ...headers });
  if (auth !== null) h.set('authorization', auth);
  return new NextRequest(`${ORIGIN}/api/registration/simulator/check`, {
    method: 'POST', headers: h, body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
