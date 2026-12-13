// End to end on the memory store (design 6.2, routes.test.ts): every handler is called as Next calls it.
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { PATCH as accountPATCH } from '@/app/api/registration/admin/accounts/[id]/route';
import { POST as adminClassCodePOST } from '@/app/api/registration/admin/accounts/[id]/class-code/route';
import { POST as resetPOST } from '@/app/api/registration/admin/accounts/[id]/password/route';
import { PATCH as categoryPATCH } from '@/app/api/registration/admin/categories/[id]/route';
import { POST as adminLoginPOST } from '@/app/api/registration/admin/login/route';
import { POST as adminLogoutPOST } from '@/app/api/registration/admin/logout/route';
import { POST as classCodePOST } from '@/app/api/registration/class-code/route';
import { GET as overviewGET } from '@/app/api/registration/admin/overview/route';
import { DELETE as recordedDELETE, PATCH as reviewPATCH } from '@/app/api/registration/admin/payments/[id]/route';
import { GET as adminReceiptGET } from '@/app/api/registration/admin/payments/[id]/receipt/route';
import { POST as adminPaymentsPOST } from '@/app/api/registration/admin/payments/route';
import { PATCH as settingsPATCH } from '@/app/api/registration/admin/settings/route';
import { POST as adminStudentsPOST } from '@/app/api/registration/admin/students/route';
import { DELETE as adminStudentDELETE, PATCH as adminStudentPATCH } from '@/app/api/registration/admin/students/[id]/route';
import { GET as demoReceiptGET } from '@/app/api/registration/demo-receipt/route';
import { GET as infoGET } from '@/app/api/registration/info/route';
import { POST as loginPOST } from '@/app/api/registration/login/route';
import { POST as logoutPOST } from '@/app/api/registration/logout/route';
import { POST as passwordPOST } from '@/app/api/registration/password/route';
import { POST as paymentsPOST } from '@/app/api/registration/payments/route';
import { GET as receiptGET } from '@/app/api/registration/payments/[id]/receipt/route';
import { GET as schoolGET } from '@/app/api/registration/school/route';
import { POST as signupPOST } from '@/app/api/registration/signup/route';
import { POST as simulatorCheckPOST } from '@/app/api/registration/simulator/check/route';
import { POST as studentsPOST } from '@/app/api/registration/students/route';
import { DELETE as studentDELETE, PATCH as studentPATCH } from '@/app/api/registration/students/[id]/route';
import { computeStatement, simFeeCovered, simFeeStopOn, todayIn } from '@/lib/registration/logic';
import { DuplicateError } from '@/lib/registration/server/errors';
import { resetDemoStore } from '@/lib/registration/server/get-store';
import { HttpError } from '@/lib/registration/server/http';
import { attemptKey } from '@/lib/registration/server/rate-limit';
import { confirmAdminPassword, startSession } from '@/lib/registration/server/session';
import type { NewPayment } from '@/lib/registration/server/store';
import { RECEIPT_MAX_BYTES, RECEIPT_REQUEST_MAX_BYTES } from '@/lib/registration/types';
import type { AdminOverview, Category, Payment, SchoolDashboard, Student } from '@/lib/registration/types';
import { centsToInput } from '@/lib/registration/validate';
import {
  adminCookie, approve, cookieOf, ctx, deleteReq, demo, formReq, freshIp, getReq, jsonReq, ORIGIN, quietly, resetRouteEnv,
  runtimeAdminPassword, runtimeSimulatorSecret, SCHOOL_PASSWORD, setCookieLine, setStatus, signUp, signupBody, simulatorReq, type ReqOptions,
  type SignedUp,
} from './helpers';
import { jpeg, png } from './images';

beforeEach(() => resetRouteEnv());

const adminPw = (): string => process.env.REGISTRATION_ADMIN_PASSWORD ?? '';

// ---------------------------------------------------------------- calls, as the pages make them

const signup = (body: Record<string, unknown>, ip = freshIp()) =>
  signupPOST(jsonReq('/api/registration/signup', body, { headers: { 'x-real-ip': ip } }));
const login = (username: string, password: string, ip = freshIp()) =>
  loginPOST(jsonReq('/api/registration/login', { username, password }, { headers: { 'x-real-ip': ip } }));
const adminLogin = (password: unknown, ip = freshIp()) =>
  adminLoginPOST(jsonReq('/api/registration/admin/login', { password }, { headers: { 'x-real-ip': ip } }));
const getSchool = (cookie?: string) => schoolGET(getReq('/api/registration/school', { cookie }));
const getOverview = (cookie?: string) => overviewGET(getReq('/api/registration/admin/overview', { cookie }));
const addStudent = (cookie: string, body: Record<string, unknown>) => studentsPOST(jsonReq('/api/registration/students', body, { cookie }));
const editStudent = (cookie: string, id: string, body: Record<string, unknown>) =>
  studentPATCH(jsonReq(`/api/registration/students/${id}`, body, { method: 'PATCH', cookie }), ctx(id));
const removeStudent = (cookie: string, id: string) => studentDELETE(deleteReq(`/api/registration/students/${id}`, { cookie }), ctx(id));
const sendPayment = (cookie: string, form: FormData) => paymentsPOST(formReq('/api/registration/payments', form, { cookie }));
const openReceipt = (cookie: string, id: string) => receiptGET(getReq(`/api/registration/payments/${id}/receipt`, { cookie }), ctx(id));
const changePassword = (cookie: string, body: Record<string, unknown>) =>
  passwordPOST(jsonReq('/api/registration/password', body, { cookie, headers: { 'x-real-ip': freshIp() } }));
const adminAdd = (admin: string, body: Record<string, unknown>) => adminStudentsPOST(jsonReq('/api/registration/admin/students', body, { cookie: admin }));
const adminEdit = (admin: string, id: string, body: Record<string, unknown>) =>
  adminStudentPATCH(jsonReq(`/api/registration/admin/students/${id}`, body, { method: 'PATCH', cookie: admin }), ctx(id));
const adminRemove = (admin: string, id: string) => adminStudentDELETE(deleteReq(`/api/registration/admin/students/${id}`, { cookie: admin }), ctx(id));
const review = (admin: string, id: string, body: Record<string, unknown>) =>
  reviewPATCH(jsonReq(`/api/registration/admin/payments/${id}`, body, { method: 'PATCH', cookie: admin }), ctx(id));
const recordPayment = (admin: string | undefined, body: Record<string, unknown>) =>
  adminPaymentsPOST(jsonReq('/api/registration/admin/payments', body, { cookie: admin }));
const removeRecorded = (admin: string | undefined, id: string) =>
  recordedDELETE(deleteReq(`/api/registration/admin/payments/${id}`, { cookie: admin }), ctx(id));
const resetPassword = (admin: string, id: string, body: Record<string, unknown>) =>
  resetPOST(jsonReq(`/api/registration/admin/accounts/${id}/password`, body, { cookie: admin, headers: { 'x-real-ip': freshIp() } }), ctx(id));

async function dashboard(cookie: string): Promise<SchoolDashboard> {
  const res = await getSchool(cookie);
  assert.equal(res.status, 200);
  return (await res.json()) as SchoolDashboard;
}
async function overview(admin: string): Promise<AdminOverview> {
  const res = await getOverview(admin);
  assert.equal(res.status, 200);
  return (await res.json()) as AdminOverview;
}
async function approvedSchool(admin?: string, over: Record<string, unknown> = {}): Promise<SignedUp> {
  const s = await signUp(over);
  await approve(s.id, admin);
  return s;
}
async function category(code: string): Promise<Category> {
  const c = (await demo().categories.list()).find((x) => x.code === code);
  if (!c) throw new Error(`no category ${code}`);
  return c;
}

/** Ali Haddad, born 5 March 2018: 8 years old on 1 January 2027. */
function studentBody(categoryId: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return { first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05', category_id: categoryId, team_name: '', parent_phone: '', ...over };
}
async function added(cookie: string, body: Record<string, unknown>): Promise<Student> {
  const res = await addStudent(cookie, body);
  assert.equal(res.status, 201, await res.clone().text());
  return ((await res.json()) as { student: Student }).student;
}

/** All fields of the settings form, with the organiser password (route 18). */
function settingsBody(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    registration_open: true, closing_date: '', reference_date: '2027-01-01', currency: 'USD', allow_multi_category: true,
    bank_details: '', omt_details: '', whish_details: '', contact_details: 'WhatsApp +961 3 123 456', admin_password: adminPw(), ...over,
  };
}
const saveSettings = (admin: string, over: Record<string, unknown> = {}) =>
  settingsPATCH(jsonReq('/api/registration/admin/settings', settingsBody(over), { method: 'PATCH', cookie: admin, headers: { 'x-real-ip': freshIp() } }));

/** All fields of the category form, from the stored category. */
async function saveCategory(admin: string, code: string, over: Record<string, unknown> = {}): Promise<Response> {
  const c = await category(code);
  const body = { name: c.name, min_age: c.min_age, max_age: c.max_age, price: centsToInput(c.price_cents), active: c.active, sort_order: c.sort_order, ...over };
  return categoryPATCH(jsonReq(`/api/registration/admin/categories/${c.id}`, body, { method: 'PATCH', cookie: admin }), ctx(c.id));
}

const PDF = () => new Uint8Array(Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\n'));
const PNG = () => png(1, 1); // a header the pixel check reads (security review of the pages, finding 2)
const pdfFile = () => new File([PDF()], 'receipt.pdf', { type: 'application/pdf' });

/** The payment form: method, amount, paid_on (today), reference and the receipt; `over` replaces or adds fields. */
function paymentForm(over: Record<string, string> = {}, receipt: File | null = pdfFile()): FormData {
  const form = new FormData();
  form.set('method', 'omt');
  form.set('amount', '120.50');
  form.set('paid_on', todayIn(new Date()));
  form.set('reference', 'OMT-123');
  if (receipt) form.set('receipt', receipt);
  for (const [k, v] of Object.entries(over)) form.set(k, v);
  return form;
}
const WAITING = 'You have 20 payment receipts that are not verified yet. Please wait until MakeX Lebanon verifies them.';
/** Data review, finding 9: a refusal caused by uploads sent at the same moment, while fewer than 20 receipts wait. */
const RECEIPTS_BUSY = 'Other receipts were being sent at the same moment. Please try again.';
const CAP = 'A school or club can have at most 500 registrations. Please contact MakeX Lebanon.';
const STUDENTS_BUSY = 'Other registrations were being saved at the same moment. Please try again.';
const SAME_CHILD = 'This child was being registered in another category at the same moment. Reload the list and try again.';

/**
 * Holds the first `n` calls of a store method until all of them have been made (or 2 seconds passed), so that requests
 * sent at once read the same state before any of them writes. Returns the function that puts the method back.
 */
function holdFirstCalls<T extends object, K extends keyof T>(obj: T, key: K, n: number): () => void {
  const original = obj[key] as unknown as (...args: unknown[]) => Promise<unknown>;
  const waiting: (() => void)[] = [];
  let calls = 0;
  (obj as Record<K, unknown>)[key] = async (...args: unknown[]) => {
    const result = await original.apply(obj, args);
    calls += 1;
    if (calls <= n) {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
        if (waiting.length === n) waiting.forEach((w) => w());
        setTimeout(resolve, 2000);
      });
    }
    return result;
  };
  return () => { (obj as Record<K, unknown>)[key] = original as unknown as T[K]; };
}
/** The row an upload holds in reg_login_attempts while it runs (route 9, payments/route.ts: at most 20 receipts wait). */
const receiptSlotKey = (accountId: string) => attemptKey('account', `receipt:${accountId}`);

async function sent(cookie: string, form: FormData = paymentForm()): Promise<Payment> {
  const res = await sendPayment(cookie, form);
  assert.equal(res.status, 201, await res.clone().text());
  return ((await res.json()) as { payment: Payment }).payment;
}

/** A payment written straight into the store (its receipt file too, as Storage would hold it). */
async function storedPayment(accountId: string, over: Partial<NewPayment> = {}): Promise<Payment> {
  const id = randomUUID();
  const path = `${accountId}/${id}/${randomUUID()}.pdf`;
  await demo().receipts.put(path, Buffer.from(PDF()), 'application/pdf');
  return demo().payments.insert({
    id, account_id: accountId, method: 'cash', amount_cents: 1000, paid_on: '2026-06-01', reference: '', receipt_path: path,
    receipt_type: 'application/pdf', ...over,
  }, new Date());
}

/** The "Record a payment" form of the organiser (route 28): USD 20.00 in cash, paid today. */
function recordBody(accountId: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return { account_id: accountId, method: 'cash', amount: '20.00', paid_on: todayIn(new Date()), reference: 'Cash received at the training', ...over };
}
async function recorded(admin: string, accountId: string, over: Record<string, unknown> = {}): Promise<Payment> {
  const res = await recordPayment(admin, recordBody(accountId, over));
  assert.equal(res.status, 201, await res.clone().text());
  return ((await res.json()) as { payment: Payment }).payment;
}

/** Registrations written straight into the store (letters only in the names, all different). */
async function storedStudents(accountId: string, categoryId: string, n: number): Promise<void> {
  const letters = (i: number) => {
    let s = '';
    let k = i;
    do { s = String.fromCharCode(97 + (k % 26)) + s; k = Math.floor(k / 26) - 1; } while (k >= 0);
    return s;
  };
  for (let i = 0; i < n; i += 1) {
    await demo().students.insert(accountId, { category_id: categoryId, first_name: `Child ${letters(i)}`, last_name: 'Test',
      date_of_birth: '2015-05-05', team_name: null, parent_phone: null }, new Date());
  }
}

async function bodyOf(res: Response): Promise<unknown> {
  return res.json();
}

// ---------------------------------------------------------------- 1

describe('1. sign-up', () => {
  test('201, the school cookie on /api/registration for 7 days, not cached, status pending', async () => {
    const s = await signUp();
    assert.equal(s.res.status, 201);
    assert.match(setCookieLine(s.res, 'makex_reg_school') ?? '',
      /^makex_reg_school=[A-Za-z0-9_-]{43}; Path=\/api\/registration; Expires=.+; Max-Age=604800; Secure; HttpOnly; SameSite=lax$/);
    assert.equal(s.res.headers.get('cache-control'), 'private, no-store');
    assert.equal(s.res.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(await bodyOf(s.res), { ok: true, status: 'pending' });
    const d = await dashboard(s.cookie);
    assert.equal(d.account.status, 'pending');
    assert.equal(d.account.username, s.username);
    assert.equal(d.account.phone, '+9613123456', 'stored cleaned');
  });

  test('a username already taken, in any letter case → 409 with field username', async () => {
    const a = await signUp();
    const res = await signup(signupBody({ username: ` ${a.username.toUpperCase()} ` }));
    assert.equal(res.status, 409);
    assert.deepEqual(await bodyOf(res), {
      error: 'This username is already taken. Choose another one, or log in if this account is yours.', field: 'username',
    });
    assert.equal((await demo().accounts.list()).length, 1);
  });

  test('field errors (e-mail, consent, the password 12345678) → 400 with the field; they count against no limit', async () => {
    const cases: [Record<string, unknown>, string, string][] = [
      [{ email: 'a@b' }, 'email', 'Enter a valid e-mail address, for example name@example.com.'],
      [{ consent: false }, 'consent', 'Please confirm that the parents or guardians agreed.'],
      [{ consent: 'true' }, 'consent', 'Please confirm that the parents or guardians agreed.'],
      [{ password: '12345678' }, 'password', 'This password is too easy to guess. Choose another one.'],
      [{ org_type: 'company' }, 'org_type', 'Choose School or Club.'],
    ];
    const ip = freshIp();
    for (const [over, field, error] of cases) {
      const res = await signup(signupBody(over), ip);
      assert.equal(res.status, 400);
      assert.deepEqual(await bodyOf(res), { error, field });
    }
    assert.equal((await demo().accounts.list()).length, 0);
    assert.deepEqual(await demo().attempts.since([attemptKey('signup_ip', ip), attemptKey('signup_all', 'all')], new Date(0)), []);
  });

  test('a lone UTF-16 surrogate, which Postgres refuses (500), → 400 with the field; an emoji is fine', async () => {
    const res = await signup(signupBody({ org_name: 'Cedar \uD800 School' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await bodyOf(res), {
      error: 'The name of the school or club contains a hidden character (often copied with the text). Type it again.', field: 'org_name',
    }, 'lead decision E5');
    assert.equal((await demo().accounts.list()).length, 0);
    const emoji = await signUp({ org_name: 'Cedar \u{1F332} School' });
    assert.equal((await dashboard(emoji.cookie)).account.org_name, 'Cedar \u{1F332} School');
  });

  test('a filled website → 400 "The request is not valid." without field, before validation; no account, no attempt row', async () => {
    const ip = freshIp();
    for (const website of ['http://spam.example', ' ', null, 0]) {
      const res = await signup(signupBody({ website, email: 'not-an-email' }), ip);
      assert.equal(res.status, 400);
      assert.deepEqual(await bodyOf(res), { error: 'The request is not valid.' });
    }
    assert.equal((await demo().accounts.list()).length, 0);
    assert.deepEqual(await demo().attempts.since([attemptKey('signup_ip', ip), attemptKey('signup_all', 'all')], new Date(0)), []);
    assert.equal((await signup(signupBody({ website: '' }), ip)).status, 201, 'an empty honeypot is the normal case');
  });

  test('mass assignment: status, id, created_at and consent_at in the body change nothing', async () => {
    const before = Date.now();
    const forcedId = randomUUID();
    const s = await signUp({ status: 'approved', id: forcedId, created_at: '2000-01-01T00:00:00Z', consent_at: '2000-01-01T00:00:00Z',
      status_changed_at: '2000-01-01T00:00:00Z', password_hash: 'scrypt$1$1$1$x$y' });
    const after = Date.now();
    const a = await demo().accounts.byId(s.id);
    assert.ok(a);
    assert.equal(a.status, 'pending');
    assert.notEqual(a.id, forcedId);
    assert.equal(a.status_changed_at, null);
    assert.ok(Date.parse(a.consent_at) >= before && Date.parse(a.consent_at) <= after, 'consent_at is the request time');
    assert.ok(Date.parse(a.created_at) >= before);
    assert.equal((await login(s.username, s.password)).status, 200, 'the hash is made by the server');
  });

  test('the 11th sign-up from one IP within an hour → 429', async () => {
    const ip = freshIp();
    await demo().attempts.record(Array.from({ length: 9 }, () => ({ scope: 'signup_ip' as const, key_hash: attemptKey('signup_ip', ip) })));
    assert.equal((await signup(signupBody(), ip)).status, 201, 'the 10th passes');
    const res = await signup(signupBody(), ip);
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '3600');
    assert.deepEqual(await bodyOf(res), { error: 'Too many attempts. Please wait 60 minutes and try again.' });
    assert.equal((await demo().accounts.list()).length, 1);
    assert.equal((await signup(signupBody(), freshIp())).status, 201, 'another IP still signs up');
  });

  test('with 60 signup_all rows in the store, a sign-up from a new IP → 429', async () => {
    await demo().attempts.record(Array.from({ length: 60 }, () => ({ scope: 'signup_all' as const, key_hash: attemptKey('signup_all', 'all') })));
    const res = await signup(signupBody(), freshIp());
    assert.equal(res.status, 429);
    assert.equal((await demo().accounts.list()).length, 0);
  });
});

// ---------------------------------------------------------------- 2

describe('2. log-in', () => {
  test('wrong → 401; an unknown name → the same 401; right → 200 with a new cookie and the status', async () => {
    const s = await signUp();
    for (const res of [await login(s.username, 'not-the-password'), await login('nobody-here', SCHOOL_PASSWORD)]) {
      assert.equal(res.status, 401);
      assert.deepEqual(await bodyOf(res), { error: 'Wrong username or password.' });
      assert.equal(setCookieLine(res, 'makex_reg_school'), undefined);
    }
    const right = await login(s.username.toUpperCase(), s.password);
    assert.equal(right.status, 200);
    assert.deepEqual(await bodyOf(right), { ok: true, status: 'pending' });
    const cookie = cookieOf(right, 'makex_reg_school');
    assert.notEqual(cookie, s.cookie);
    assert.equal((await getSchool(cookie)).status, 200);
  });

  test('a malformed username or no password → 400 with one sentence and no field', async () => {
    const short = await loginPOST(jsonReq('/api/registration/login', { username: 'ab', password: 'x' }, { headers: { 'x-real-ip': freshIp() } }));
    assert.equal(short.status, 400);
    assert.match(((await bodyOf(short)) as { error: string }).error, /^This is not a username\./);
    for (const body of [{ username: 'school-1', password: '' }, { username: 5, password: 'x' }, {}]) {
      const res = await loginPOST(jsonReq('/api/registration/login', body, { headers: { 'x-real-ip': freshIp() } }));
      assert.equal(res.status, 400);
      assert.deepEqual(await bodyOf(res), { error: 'Enter your username and password.' });
    }
    const form = await loginPOST(new NextRequest(`${ORIGIN}/api/registration/login`, {
      method: 'POST', headers: { origin: ORIGIN, host: 'make-x2026.vercel.app', 'content-type': 'application/x-www-form-urlencoded' },
      body: 'username=a&password=b',
    }));
    assert.equal(form.status, 415);
    const big = await loginPOST(jsonReq('/api/registration/login', { username: 'school-1', password: 'x'.repeat(5000) }));
    assert.equal(big.status, 413, 'log-ins are capped at 4 KB');
  });

  test('after 10 wrong passwords for school1 from 10 IPs, " SCHOOL1 " with the right password → 429 with Retry-After 900', async () => {
    const s = await signUp({ username: 'school1' });
    for (let i = 0; i < 10; i += 1) {
      const res = await login(i % 2 === 0 ? 'school1' : 'School1', `wrong-${i}`);
      assert.equal(res.status, 401);
    }
    const locked = await login(' SCHOOL1 ', s.password);
    assert.equal(locked.status, 429, 'the 11th attempt in 15 minutes, even with the right password');
    assert.equal(locked.headers.get('retry-after'), '900');
    assert.deepEqual(await bodyOf(locked), { error: 'Too many attempts. Please wait 15 minutes and try again.' });
  });

  test('a successful log-in forgets the account\'s failures but not the IP\'s', async () => {
    const s = await signUp();
    const ip = freshIp();
    const accountKey = attemptKey('account', s.username);
    await demo().attempts.record(Array.from({ length: 9 }, () => ({ scope: 'account' as const, key_hash: accountKey })));
    await demo().attempts.record(Array.from({ length: 3 }, () => ({ scope: 'ip' as const, key_hash: attemptKey('ip', ip) })));
    assert.equal((await login(s.username, s.password, ip)).status, 200);
    assert.equal((await demo().attempts.since([accountKey], new Date(0))).length, 0);
    assert.equal((await demo().attempts.since([attemptKey('ip', ip)], new Date(0))).length, 3);
  });

  test('a suspended account logs in and gets status suspended', async () => {
    const s = await signUp();
    assert.equal((await setStatus(s.id, 'suspended')).status, 200);
    const res = await login(s.username, s.password);
    assert.equal(res.status, 200);
    assert.deepEqual(await bodyOf(res), { ok: true, status: 'suspended' });
  });
});

// ---------------------------------------------------------------- 3

describe('3. a pending school', () => {
  test('GET school: the ten categories, no students, no statement, no payment details although they are filled in', async () => {
    const admin = await adminCookie();
    const saved = await saveSettings(admin, {
      bank_details: 'Bank of Example\nIBAN LB00 0000 0000', omt_details: 'OMT to the organiser', whish_details: 'Whish 70 000 000',
      contact_details: 'WhatsApp +961 70 000 000',
    });
    assert.equal(saved.status, 200);
    const s = await signUp();
    const d = await dashboard(s.cookie);
    assert.equal(d.categories.length, 10);
    assert.deepEqual(d.students, []);
    assert.deepEqual(d.payments, []);
    assert.equal(d.statement, null);
    assert.equal(d.settings.bank_details, '');
    assert.equal(d.settings.omt_details, '');
    assert.equal(d.settings.whish_details, '');
    assert.equal(d.settings.contact_details, 'WhatsApp +961 70 000 000');
    await approve(s.id, admin);
    const approved = await dashboard(s.cookie);
    assert.equal(approved.settings.bank_details, 'Bank of Example\nIBAN LB00 0000 0000');
    assert.ok(approved.statement);
  });

  test('POST students and POST payments → 403 "Your account is waiting for approval."', async () => {
    const s = await signUp();
    const drone = await category('drone');
    for (const res of [await addStudent(s.cookie, studentBody(drone.id)), await sendPayment(s.cookie, paymentForm())]) {
      assert.equal(res.status, 403);
      assert.deepEqual(await bodyOf(res), { error: 'Your account is waiting for approval.' });
    }
    assert.deepEqual(await demo().students.list(), []);
    assert.equal(demo().files.size, 0);
  });
});

// ---------------------------------------------------------------- 4

describe('4. organiser log-in', () => {
  const NOT_SET_UP = 'Organiser login is not set up. Set REGISTRATION_ADMIN_PASSWORD (at least 16 characters with at least 10 different ones, not only digits, without the word makex) in Vercel and redeploy.';

  test('REGISTRATION_ADMIN_PASSWORD unset, of 10 characters or containing MakeX → 503; the legacy ADMIN_PASSWORD is never used', async () => {
    const legacy = process.env.ADMIN_PASSWORD;
    const typedLegacy = runtimeAdminPassword();
    process.env.ADMIN_PASSWORD = typedLegacy;
    try {
      for (const value of [undefined, 'short-pass', 'MakeX' + 'a'.repeat(11)]) {
        if (value === undefined) delete process.env.REGISTRATION_ADMIN_PASSWORD;
        else process.env.REGISTRATION_ADMIN_PASSWORD = value;
        for (const typed of [value ?? 'anything', typedLegacy]) {
          const { value: res } = await quietly(() => adminLogin(typed));
          assert.equal(res.status, 503);
          assert.deepEqual(await bodyOf(res), { error: NOT_SET_UP });
          assert.equal(setCookieLine(res, 'makex_reg_admin'), undefined);
        }
      }
    } finally {
      if (legacy === undefined) delete process.env.ADMIN_PASSWORD;
      else process.env.ADMIN_PASSWORD = legacy;
    }
  });

  test('an empty password → 400; wrong → 401; the 6th attempt from one IP → 429, even when right', async () => {
    for (const password of ['', undefined, 5, 'x'.repeat(201)]) {
      const res = await adminLogin(password);
      assert.equal(res.status, 400);
      assert.deepEqual(await bodyOf(res), { error: 'Enter the organiser password.' });
    }
    const ip = freshIp();
    for (let i = 0; i < 5; i += 1) {
      const res = await adminLogin(`wrong-${i}`, ip);
      assert.equal(res.status, 401);
      assert.deepEqual(await bodyOf(res), { error: 'Wrong password.' });
    }
    const sixth = await adminLogin(adminPw(), ip);
    assert.equal(sixth.status, 429);
    assert.equal(sixth.headers.get('retry-after'), '900');
    assert.equal((await adminLogin(adminPw())).status, 200, 'another IP is not locked');
  });

  test('right → 200 with the cookie on /api/registration/admin for 12 hours; the overview needs it', async () => {
    const res = await adminLogin(adminPw());
    assert.equal(res.status, 200);
    assert.deepEqual(await bodyOf(res), { ok: true });
    assert.match(setCookieLine(res, 'makex_reg_admin') ?? '',
      /^makex_reg_admin=[A-Za-z0-9_-]{43}; Path=\/api\/registration\/admin; Expires=.+; Max-Age=43200; Secure; HttpOnly; SameSite=lax$/);
    const none = await getOverview();
    assert.equal(none.status, 401);
    assert.deepEqual(await bodyOf(none), { error: 'Please log in as organiser.' });
    assert.equal((await getOverview(cookieOf(res, 'makex_reg_admin'))).status, 200);
  });

  test('a new REGISTRATION_ADMIN_PASSWORD ends the open organiser sessions at once (D15)', async () => {
    const admin = await adminCookie();
    assert.equal((await getOverview(admin)).status, 200);
    process.env.REGISTRATION_ADMIN_PASSWORD = runtimeAdminPassword();
    assert.equal((await getOverview(admin)).status, 401);
    assert.equal((await getOverview(await adminCookie())).status, 200);
  });

  test('right passwords do not count: 6 log-ins, then 6 settings saves (password asked again) from one IP → 200 each', async () => {
    const ip = freshIp();
    for (let i = 1; i <= 6; i += 1) assert.equal((await adminLogin(adminPw(), ip)).status, 200, `log-in ${i}`);
    const admin = await adminCookie();
    for (let i = 1; i <= 6; i += 1) {
      const res = await settingsPATCH(jsonReq('/api/registration/admin/settings', settingsBody({ contact_details: `WhatsApp ${i}` }),
        { method: 'PATCH', cookie: admin, headers: { 'x-real-ip': ip } }));
      assert.equal(res.status, 200, `save ${i}`);
    }
    assert.deepEqual(await demo().attempts.since([attemptKey('admin_ip', ip)], new Date(0)), [], 'no row is left for that IP');
  });
});

// ---------------------------------------------------------------- 5

describe('5. an approved school adds students', () => {
  test('an eligible student → 201 (cleaned fields); an ineligible age → 400 date_of_birth with the exact sentence', async () => {
    const s = await approvedSchool();
    const ff = await category('fire-fighter-8-9');
    const student = await added(s.cookie, studentBody(ff.id, { first_name: '  Ali ', team_name: ' Red   Team ', parent_phone: '03 123 456' }));
    assert.equal(student.account_id, s.id);
    assert.equal(student.first_name, 'Ali');
    assert.equal(student.team_name, 'Red Team');
    assert.equal(student.parent_phone, '03123456');
    const cadet = await category('fire-cadet-4-5');
    const young = await addStudent(s.cookie, studentBody(cadet.id, { date_of_birth: '2021-01-01' }));
    assert.equal(young.status, 400);
    assert.deepEqual(await bodyOf(young), {
      error: 'Ali Haddad is 6 years old on 1 January 2027, so cannot be registered in Fire Cadet 4–5.', field: 'date_of_birth',
    });
    const noCategory = await addStudent(s.cookie, studentBody(randomUUID()));
    assert.equal(noCategory.status, 400);
    assert.deepEqual(await bodyOf(noCategory), { error: 'Choose a category.', field: 'category_id' });
    const badName = await addStudent(s.cookie, studentBody(ff.id, { first_name: 'Ali2' }));
    assert.equal(badName.status, 400);
    assert.equal(((await bodyOf(badName)) as { field: string }).field, 'first_name');
  });

  test('a category switched off by the organiser: 400 for the school, 201 for the organiser', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const drone = await category('drone');
    const kept = await added(s.cookie, studentBody(drone.id, { first_name: 'Rami' }));
    assert.equal((await saveCategory(admin, 'drone', { active: false })).status, 200);
    const res = await addStudent(s.cookie, studentBody(drone.id));
    assert.equal(res.status, 400);
    assert.deepEqual(await bodyOf(res), { error: 'This category is not open for registration.', field: 'category_id' });
    assert.equal((await adminAdd(admin, { ...studentBody(drone.id), account_id: s.id })).status, 201);
    const ff = await category('fire-fighter-8-9');
    const into = await editStudent(s.cookie, (await added(s.cookie, studentBody(ff.id, { first_name: 'Sara' }))).id, studentBody(drone.id, { first_name: 'Sara' }));
    assert.equal(into.status, 400, 'a school cannot move a student into it either');
    assert.equal((await editStudent(s.cookie, kept.id, studentBody(drone.id, { first_name: 'Rami', team_name: 'Blue' }))).status, 200,
      'a student already in it can still be edited');
  });

  test('a same-category duplicate written in another letter case → 409', async () => {
    const s = await approvedSchool();
    const ff = await category('fire-fighter-8-9');
    await added(s.cookie, studentBody(ff.id));
    const dup = await addStudent(s.cookie, studentBody(ff.id, { first_name: 'ALI', last_name: ' haddad ' }));
    assert.equal(dup.status, 409);
    assert.deepEqual(await bodyOf(dup), { error: 'ALI haddad, born 5 March 2018, is already registered in Fire Fighter 8–9.' });
  });

  test('a second category is allowed; with allow_multi_category off, a third → 409 "one category only"', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    await added(s.cookie, studentBody((await category('fire-fighter-8-9')).id));
    await added(s.cookie, studentBody((await category('inspire-code-courier')).id));
    assert.equal((await saveSettings(admin, { allow_multi_category: false })).status, 200);
    const third = await addStudent(s.cookie, studentBody((await category('capelli-soccer')).id));
    assert.equal(third.status, 409);
    // It names one of the two registrations: two adds in the same millisecond share created_at, and the list order then
    // falls back to the random id.
    const { error } = (await bodyOf(third)) as { error: string };
    assert.ok(['Fire Fighter 8–9', 'MakeX Inspire — Code Courier 8–12'].some((label) =>
      error === `Ali Haddad, born 5 March 2018, is already registered in ${label}. A student can be registered in one category only.`), error);
    const byOrganiser = await adminAdd(admin, { ...studentBody((await category('capelli-soccer')).id), account_id: s.id });
    assert.equal(byOrganiser.status, 409, 'the duplicate rules apply to the organiser too');
  });

  test('with 499 registrations the school adds one more; with 500 → 400 with the cap sentence, while the organiser → 201', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const drone = await category('drone');
    await storedStudents(s.id, drone.id, 499);
    await added(s.cookie, studentBody(drone.id));
    const res = await addStudent(s.cookie, studentBody(drone.id, { first_name: 'Sara' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await bodyOf(res), { error: 'A school or club can have at most 500 registrations. Please contact MakeX Lebanon.' });
    assert.equal((await adminAdd(admin, { ...studentBody(drone.id, { first_name: 'Sara' }), account_id: s.id })).status, 201);
  });

  test('40 adds sent at once with 490 registrations: never more than 500 are kept (insert, then count)', async () => {
    const s = await approvedSchool();
    const drone = await category('drone');
    await storedStudents(s.id, drone.id, 490);
    const names = Array.from({ length: 40 }, (_, i) => `Race ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`);
    const results = await Promise.all(names.map((first) => addStudent(s.cookie, studentBody(drone.id, { first_name: first }))));
    const kept = results.filter((r) => r.status === 201).length;
    for (const r of results.filter((x) => x.status !== 201)) {
      assert.equal(r.status, 400);
      const { error } = (await bodyOf(r)) as { error: string };
      assert.ok(error === CAP || error === STUDENTS_BUSY, error);
    }
    assert.ok(kept <= 10, `${kept} of 40 adds kept`);
    assert.equal((await demo().students.list({ accountId: s.id })).length, 490 + kept);
  });

  test('a change of the date of birth alone is age-checked again → 400 date_of_birth with the sentence', async () => {
    const s = await approvedSchool();
    const st = await added(s.cookie, studentBody((await category('fire-fighter-8-9')).id));
    const res = await editStudent(s.cookie, st.id, studentBody(st.category_id, { date_of_birth: '2021-01-01' }));
    assert.equal(res.status, 400);
    assert.deepEqual(await bodyOf(res), {
      error: 'Ali Haddad is 6 years old on 1 January 2027, so cannot be registered in Fire Fighter 8–9.', field: 'date_of_birth',
    });
  });

  test('allow_multi_category off: a child already in two categories can still be edited; becoming a child of another category → 409', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const ff = await category('fire-fighter-8-9');
    const ali = await added(s.cookie, studentBody(ff.id));
    await added(s.cookie, studentBody((await category('inspire-code-courier')).id));
    const sami = await added(s.cookie, studentBody((await category('drone')).id, { first_name: 'Sami' }));
    assert.equal((await saveSettings(admin, { allow_multi_category: false })).status, 200);
    // Same child, same category: only the team or the phone changes (D11: the organiser can always edit).
    const bySchool = await editStudent(s.cookie, ali.id, studentBody(ff.id, { team_name: 'Red' }));
    assert.equal(bySchool.status, 200, await bySchool.clone().text());
    const byOrganiser = await adminEdit(admin, ali.id, studentBody(ff.id, { team_name: 'Red', parent_phone: '03 123 456' }));
    assert.equal(byOrganiser.status, 200, await byOrganiser.clone().text());
    // Sami renamed Ali Haddad, who is registered in other categories, or Ali moved to a third category: refused.
    for (const res of [
      await editStudent(s.cookie, sami.id, studentBody(sami.category_id)),
      await editStudent(s.cookie, ali.id, studentBody((await category('capelli-soccer')).id)),
      await adminEdit(admin, sami.id, studentBody(sami.category_id)),
    ]) {
      assert.equal(res.status, 409);
      assert.match(((await bodyOf(res)) as { error: string }).error, /^Ali Haddad, born 5 March 2018, is already registered in .+\. A student can be registered in one category only\.$/);
    }
  });

  test('the school dashboard lists its students in the shared order (category, team, last name, first name)', async () => {
    const s = await approvedSchool();
    const ff = await category('fire-fighter-8-9');
    const drone = await category('drone');
    await added(s.cookie, studentBody(drone.id, { first_name: 'Zed' }));
    await added(s.cookie, studentBody(ff.id, { first_name: 'Yara', last_name: 'Bitar' }));
    await added(s.cookie, studentBody(ff.id, { first_name: 'Adam', last_name: 'Aoun' }));
    assert.deepEqual((await dashboard(s.cookie)).students.map((x) => x.first_name), ['Adam', 'Yara', 'Zed']);
  });
});

// ---------------------------------------------------------------- 6

describe('6. registration window', () => {
  const CLOSED = { error: 'Registration is closed: students can no longer be added, changed or removed.' };

  test('closed: the school cannot add, change or remove (403); its payments and the organiser still work', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const ff = await category('fire-fighter-8-9');
    const student = await added(s.cookie, studentBody(ff.id));
    assert.equal((await saveSettings(admin, { registration_open: false })).status, 200);
    for (const res of [
      await addStudent(s.cookie, studentBody(ff.id, { first_name: 'Sara' })),
      await editStudent(s.cookie, student.id, studentBody(ff.id, { team_name: 'Late' })),
      await removeStudent(s.cookie, student.id),
    ]) {
      assert.equal(res.status, 403);
      assert.deepEqual(await bodyOf(res), CLOSED);
    }
    assert.equal((await sendPayment(s.cookie, paymentForm())).status, 201);
    const byOrganiser = await adminAdd(admin, { ...studentBody(ff.id, { first_name: 'Sara' }), account_id: s.id });
    assert.equal(byOrganiser.status, 201);
    const other = ((await bodyOf(byOrganiser)) as { student: Student }).student;
    assert.equal((await adminEdit(admin, other.id, studentBody(ff.id, { first_name: 'Sara', team_name: 'Late' }))).status, 200);
    assert.equal((await adminRemove(admin, other.id)).status, 200);
    const d = await dashboard(s.cookie);
    assert.deepEqual([d.window.open, d.window.reason], [false, 'closed']);
    assert.equal(d.students.length, 1);
  });

  test('a closing date in the past blocks the school (past_closing_date); the closing day itself is still open', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const drone = await category('drone');
    assert.equal((await saveSettings(admin, { registration_open: true, closing_date: '2020-01-01' })).status, 200);
    const res = await addStudent(s.cookie, studentBody(drone.id));
    assert.equal(res.status, 403);
    assert.deepEqual(await bodyOf(res), CLOSED);
    const d = await dashboard(s.cookie);
    assert.deepEqual([d.window.open, d.window.reason, d.window.closing_date], [false, 'past_closing_date', '2020-01-01']);
    assert.equal((await saveSettings(admin, { closing_date: todayIn(new Date()) })).status, 200);
    await added(s.cookie, studentBody(drone.id));
  });
});

// ---------------------------------------------------------------- 7

describe('7. ownership and mass assignment between two schools', () => {
  test("school B gets 404 on school A's student (PATCH, DELETE) and receipt; A's rows are untouched", async () => {
    const admin = await adminCookie();
    const a = await approvedSchool(admin);
    const b = await approvedSchool(admin);
    const ff = await category('fire-fighter-8-9');
    const student = await added(a.cookie, studentBody(ff.id));
    const payment = await sent(a.cookie);
    for (const res of [await editStudent(b.cookie, student.id, studentBody(ff.id, { first_name: 'Changed' })), await removeStudent(b.cookie, student.id)]) {
      assert.equal(res.status, 404);
      assert.deepEqual(await bodyOf(res), { error: 'This student was not found.' });
    }
    const receipt = await openReceipt(b.cookie, payment.id);
    assert.equal(receipt.status, 404);
    assert.deepEqual(await bodyOf(receipt), { error: 'This payment was not found.' });
    assert.deepEqual(await demo().students.byId(student.id), student);
    for (const id of [randomUUID(), 'abc', `${student.id}'--`]) {
      assert.equal((await removeStudent(a.cookie, id)).status, 404);
      assert.equal((await openReceipt(a.cookie, id)).status, 404);
    }
  });

  test("A's POST that also sends account_id = B, id and created_at: the student is A's, with a new id and the request time", async () => {
    const admin = await adminCookie();
    const a = await approvedSchool(admin);
    const b = await approvedSchool(admin);
    const before = Date.now();
    const forcedId = randomUUID();
    const student = await added(a.cookie, {
      ...studentBody((await category('drone')).id), account_id: b.id, id: forcedId, created_at: '2000-01-01T00:00:00Z',
      updated_at: '2000-01-01T00:00:00Z',
    });
    assert.equal(student.account_id, a.id);
    assert.notEqual(student.id, forcedId);
    assert.ok(Date.parse(student.created_at) >= before);
    assert.deepEqual((await dashboard(b.cookie)).students, []);
    assert.equal((await dashboard(a.cookie)).students.length, 1);
  });

  test("A's PATCH that sends account_id = B: the student stays A's", async () => {
    const admin = await adminCookie();
    const a = await approvedSchool(admin);
    const b = await approvedSchool(admin);
    const drone = await category('drone');
    const student = await added(a.cookie, studentBody(drone.id));
    const res = await editStudent(a.cookie, student.id, { ...studentBody(drone.id, { first_name: 'Sami' }), account_id: b.id, id: randomUUID() });
    assert.equal(res.status, 200);
    const changed = ((await bodyOf(res)) as { student: Student }).student;
    assert.equal(changed.id, student.id);
    assert.equal(changed.account_id, a.id);
    assert.equal(changed.first_name, 'Sami');
    assert.deepEqual((await dashboard(b.cookie)).students, []);
    const organiserMove = await adminEdit(admin, student.id, { ...studentBody(drone.id, { first_name: 'Sami' }), account_id: b.id });
    assert.equal(((await bodyOf(organiserMove)) as { student: Student }).student.account_id, a.id, 'the organiser cannot move it either');
  });

  test('the organiser adds a student to an unknown or malformed account → 400 account_id', async () => {
    const admin = await adminCookie();
    const drone = await category('drone');
    for (const accountId of [randomUUID(), 'abc', undefined, 5]) {
      const res = await adminAdd(admin, { ...studentBody(drone.id), account_id: accountId });
      assert.equal(res.status, 400);
      assert.deepEqual(await bodyOf(res), { error: 'Choose the school or club.', field: 'account_id' });
    }
  });
});

// ---------------------------------------------------------------- 8

describe('8. payments', () => {
  test('a PDF declared as image/png is stored as application/pdf under <account>/<payment>/<uuid>.pdf', async () => {
    const s = await approvedSchool();
    const payment = await sent(s.cookie, paymentForm({}, new File([PDF()], 'photo.png', { type: 'image/png' })));
    assert.equal(payment.receipt_type, 'application/pdf');
    assert.equal(payment.status, 'pending');
    assert.equal(payment.amount_cents, 12050);
    assert.equal(payment.account_id, s.id);
    assert.equal(payment.reference, 'OMT-123');
    assert.equal('receipt_path' in payment, false);
    const record = await demo().payments.byId(payment.id);
    assert.ok(record);
    assert.match(record.receipt_path ?? 'none', new RegExp(`^${s.id}/${payment.id}/[0-9a-f-]{36}\\.pdf$`));
    const stored = demo().files.get(record.receipt_path ?? 'none');
    assert.equal(stored?.type, 'application/pdf');
    assert.deepEqual(new Uint8Array(stored?.bytes ?? []), PDF());
  });

  test('HTML named .pdf → 415; 4 MB + 1 byte → 413; a body over the request cap → 413 receipt; no file → 400 receipt; no session → 401', async () => {
    const s = await approvedSchool();
    const html = await sendPayment(s.cookie, paymentForm({}, new File([new TextEncoder().encode('<html><script>alert(1)</script>')], 'r.pdf', { type: 'application/pdf' })));
    assert.equal(html.status, 415);
    assert.deepEqual(await bodyOf(html), { error: 'The receipt must be a JPEG, PNG or WebP photo, or a PDF.', field: 'receipt' });
    const gif = await sendPayment(s.cookie, paymentForm({}, new File([new TextEncoder().encode('GIF89a....')], 'r.jpg', { type: 'image/jpeg' })));
    assert.equal(gif.status, 415);
    const big = await sendPayment(s.cookie, paymentForm({}, new File([new Uint8Array(4 * 1024 * 1024 + 1).fill(0xff)], 'big.jpg', { type: 'image/jpeg' })));
    assert.equal(big.status, 413);
    assert.deepEqual(await bodyOf(big), { error: 'The receipt must be 4 MB or smaller.', field: 'receipt' });
    // Over the request cap (a large PDF, which the browser does not make smaller): the receipt sentence of route 9 too.
    const huge = await sendPayment(s.cookie, paymentForm({}, new File([new Uint8Array(RECEIPT_REQUEST_MAX_BYTES + 1)], 'huge.jpg')));
    assert.equal(huge.status, 413);
    assert.deepEqual(await bodyOf(huge), { error: 'The receipt must be 4 MB or smaller.', field: 'receipt' });
    const declared = await paymentsPOST(new NextRequest(`${ORIGIN}/api/registration/payments`, {
      method: 'POST', body: new Uint8Array(16),
      headers: { origin: ORIGIN, host: 'make-x2026.vercel.app', 'sec-fetch-site': 'same-origin', cookie: s.cookie,
        'content-type': 'multipart/form-data; boundary=x', 'content-length': String(5 * 1024 * 1024) },
    }));
    assert.equal(declared.status, 413, 'a declared length over the cap');
    assert.deepEqual(await bodyOf(declared), { error: 'The receipt must be 4 MB or smaller.', field: 'receipt' });
    for (const form of [paymentForm({}, null), paymentForm({}, new File([], 'empty.pdf')), paymentForm({ receipt: 'just text' }, null)]) {
      const res = await sendPayment(s.cookie, form);
      assert.equal(res.status, 400);
      assert.deepEqual(await bodyOf(res), { error: 'Attach the receipt (photo or PDF).', field: 'receipt' });
    }
    const asJson = await paymentsPOST(jsonReq('/api/registration/payments', { method: 'omt' }, { cookie: s.cookie }));
    assert.equal(asJson.status, 415);
    const anonymous = await sendPayment('', paymentForm());
    assert.equal(anonymous.status, 401);
    assert.deepEqual(await bodyOf(anonymous), { error: 'Please log in.' });
    assert.equal(demo().files.size, 0, 'nothing was stored');
    assert.deepEqual(await demo().payments.list(), []);
  });

  test('the text fields are validated: method, amount, date, reference', async () => {
    const s = await approvedSchool();
    const tomorrow = todayIn(new Date(Date.now() + 2 * 24 * 3600 * 1000));
    const cases: [Record<string, string>, string][] = [
      [{ method: 'bitcoin' }, 'method'], [{ amount: '0' }, 'amount'], [{ amount: '1,200' }, 'amount'], [{ amount: '-5' }, 'amount'],
      [{ paid_on: tomorrow }, 'paid_on'], [{ paid_on: '2025-12-31' }, 'paid_on'], [{ reference: 'r'.repeat(101) }, 'reference'],
    ];
    for (const [over, field] of cases) {
      const res = await sendPayment(s.cookie, paymentForm(over));
      assert.equal(res.status, 400, JSON.stringify(over));
      assert.equal(((await bodyOf(res)) as { field: string }).field, field);
    }
    const arabic = await sent(s.cookie, paymentForm({ amount: '١٢٠٫٥', method: 'whish', reference: '' }));
    assert.equal(arabic.amount_cents, 12050);
    assert.equal(arabic.reference, '');
  });

  test('extra form fields status, account_id, receipt_path and review_note are ignored', async () => {
    const admin = await adminCookie();
    const a = await approvedSchool(admin);
    const b = await approvedSchool(admin);
    const payment = await sent(a.cookie, paymentForm({ status: 'verified', account_id: b.id, receipt_path: 'x/y.pdf', review_note: 'ok', id: randomUUID(), receipt_type: 'image/png' }));
    assert.equal(payment.status, 'pending');
    assert.equal(payment.account_id, a.id);
    assert.equal(payment.review_note, null);
    assert.equal(payment.receipt_type, 'application/pdf');
    const record = await demo().payments.byId(payment.id);
    assert.match(record?.receipt_path ?? '', new RegExp(`^${a.id}/${payment.id}/[0-9a-f-]{36}\\.pdf$`));
    assert.deepEqual((await dashboard(b.cookie)).payments, []);
  });

  test('with 20 pending payments in the store → 429 with the sentence; after the organiser verifies one, 201', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const stored: Payment[] = [];
    for (let i = 0; i < 20; i += 1) stored.push(await storedPayment(s.id));
    const res = await sendPayment(s.cookie, paymentForm());
    assert.equal(res.status, 429);
    assert.deepEqual(await bodyOf(res), { error: 'You have 20 payment receipts that are not verified yet. Please wait until MakeX Lebanon verifies them.' });
    assert.equal((await review(admin, stored[0].id, { status: 'verified', note: '' })).status, 200);
    await sent(s.cookie);
  });

  test('a receipt of exactly 4 MB is accepted', async () => {
    const s = await approvedSchool();
    const bytes = new Uint8Array(RECEIPT_MAX_BYTES);
    bytes.set(jpeg(2400, 1800).subarray(0, -2)); // the header with its size; the rest of the 4 MB is never decoded
    const payment = await sent(s.cookie, paymentForm({}, new File([bytes], 'receipt.jpg', { type: 'image/jpeg' })));
    assert.equal(payment.receipt_type, 'image/jpeg');
  });

  test('a photo over 6000 px on a side or 25 million pixels → 415 receipt; a header that cannot be read → 415 receipt (security review, finding 2)', async () => {
    const s = await approvedSchool();
    const TOO_LARGE = 'The photo is too large: at most 6000 pixels on a side and 25 million pixels in all. Send a smaller photo or a PDF.';
    const UNREADABLE = 'The photo cannot be read. Send another photo or a PDF.';
    const refused: [Uint8Array<ArrayBuffer>, string, string][] = [
      [png(20000, 20000), 'bomb.png', TOO_LARGE], [png(40000, 40000), 'bomb.png', TOO_LARGE], [png(6001, 10), 'wide.png', TOO_LARGE],
      [png(5001, 5001), 'square.png', TOO_LARGE], [jpeg(7000, 10, 0xc2), 'wide.jpg', TOO_LARGE],
      [new Uint8Array([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 'broken.jpg', UNREADABLE], [png(0, 0), 'empty.png', UNREADABLE],
    ];
    for (const [b, name, error] of refused) {
      const res = await sendPayment(s.cookie, paymentForm({}, new File([b], name, { type: 'image/png' })));
      assert.equal(res.status, 415, name);
      assert.deepEqual(await bodyOf(res), { error, field: 'receipt' }, name);
    }
    assert.equal(demo().files.size, 0, 'nothing was stored');
    // 6000 × 4000 (24 million pixels), a phone photo and a PDF are kept.
    for (const f of [new File([png(6000, 4000)], 'r.png'), new File([jpeg(2400, 1800)], 'r.jpg'), pdfFile()]) await sent(s.cookie, paymentForm({}, f));
  });

  test('40 receipts sent at once with none waiting: at most 20 are kept, every stored file has its payment, every slot is given back', async () => {
    const s = await approvedSchool();
    const results = await Promise.all(Array.from({ length: 40 }, () => sendPayment(s.cookie, paymentForm())));
    const kept = results.filter((r) => r.status === 201).length;
    for (const r of results.filter((x) => x.status !== 201)) {
      assert.equal(r.status, 429);
      const { error } = (await bodyOf(r)) as { error: string };
      assert.ok(error === WAITING || error === RECEIPTS_BUSY, error);
    }
    assert.ok(kept <= 20, `${kept} of 40 receipts kept`);
    assert.equal((await demo().payments.list({ accountId: s.id })).filter((p) => p.status === 'pending').length, kept);
    assert.equal(demo().files.size, kept, 'no file without its payment');
    assert.deepEqual(await demo().attempts.since([receiptSlotKey(s.id)], new Date(0)), []);
  });

  test('an upload in progress holds a slot: with 19 waiting and one slot taken, the next receipt → 429; slots are given back', async () => {
    const s = await approvedSchool();
    for (let i = 0; i < 19; i += 1) await storedPayment(s.id);
    const slot = receiptSlotKey(s.id);
    const [inProgress] = await demo().attempts.record([{ scope: 'account', key_hash: slot }]);
    const res = await sendPayment(s.cookie, paymentForm());
    assert.equal(res.status, 429);
    assert.deepEqual(await bodyOf(res), { error: RECEIPTS_BUSY }, '19 wait: another upload is the reason');
    assert.equal((await demo().attempts.since([slot], new Date(0))).length, 1, 'only the slot of the upload in progress is left');
    assert.equal(demo().files.size, 19, 'the refused receipt was not stored');
    await demo().attempts.remove([inProgress]);
    // A failed insert gives back its slot and its file.
    const store = demo();
    const insert = store.payments.insert;
    store.payments.insert = async () => { throw new Error('payment insert: the connection was lost'); };
    try {
      const { value: failed } = await quietly(() => sendPayment(s.cookie, paymentForm()));
      assert.equal(failed.status, 500);
    } finally {
      store.payments.insert = insert;
    }
    assert.equal(store.files.size, 19);
    assert.deepEqual(await store.attempts.since([slot], new Date(0)), []);
    await sent(s.cookie); // the 20th
    assert.deepEqual(await store.attempts.since([slot], new Date(0)), []);
    assert.equal((await sendPayment(s.cookie, paymentForm())).status, 429, 'now 20 are waiting');
  });
});

// ---------------------------------------------------------------- 9

describe('9. review', () => {
  test('verify, reject (a note is needed), change the decision; the amount never changes', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    assert.equal((await saveCategory(admin, 'drone', { price: '50' })).status, 200);
    await added(s.cookie, studentBody((await category('drone')).id));
    const payment = await sent(s.cookie, paymentForm({ amount: '20' }));
    let st = (await dashboard(s.cookie)).statement;
    assert.deepEqual([st?.due_cents, st?.verified_cents, st?.pending_cents, st?.balance_cents], [5000, 0, 2000, 5000]);

    const verified = await review(admin, payment.id, { status: 'verified', note: '' });
    assert.equal(verified.status, 200);
    const v = ((await bodyOf(verified)) as { payment: Payment }).payment;
    assert.deepEqual([v.status, v.review_note, typeof v.reviewed_at], ['verified', null, 'string']);
    st = (await dashboard(s.cookie)).statement;
    assert.deepEqual([st?.verified_cents, st?.pending_cents, st?.balance_cents], [2000, 0, 3000], 'verified up, balance down');

    const noNote = await review(admin, payment.id, { status: 'rejected', note: '   ' });
    assert.equal(noNote.status, 400);
    assert.deepEqual(await bodyOf(noNote), { error: 'Write why the payment is rejected.', field: 'note' });
    // Lead decision C8: a hidden character in the note has its own sentence, for both decisions; nothing is saved.
    for (const status of ['verified', 'rejected']) {
      const hidden = await review(admin, payment.id, { status, note: 'Wrong\u200B amount' });
      assert.deepEqual([hidden.status, await bodyOf(hidden)],
        [400, { error: 'The note contains a hidden character (often copied with the text). Type it again.', field: 'note' }], status);
    }
    assert.equal((await dashboard(s.cookie)).payments[0].status, 'verified', 'the refused decisions changed nothing');
    const badStatus = await review(admin, payment.id, { status: 'pending', note: '' });
    assert.deepEqual([badStatus.status, await bodyOf(badStatus)], [400, { error: 'Choose verify or reject.', field: 'status' }]);

    const rejected = await review(admin, payment.id, { status: 'rejected', note: 'Wrong amount' });
    assert.equal(rejected.status, 200);
    const d = await dashboard(s.cookie);
    assert.deepEqual([d.payments[0].status, d.payments[0].review_note], ['rejected', 'Wrong amount']);
    assert.deepEqual([d.statement?.verified_cents, d.statement?.rejected_cents, d.statement?.balance_cents], [0, 2000, 5000], 'not counted');

    const changed = await review(admin, payment.id, { status: 'verified', note: '', amount_cents: 1, account_id: randomUUID(), reviewed_at: null });
    assert.equal(changed.status, 200);
    const c = ((await bodyOf(changed)) as { payment: Payment }).payment;
    assert.deepEqual([c.status, c.amount_cents, c.account_id, c.review_note], ['verified', 2000, s.id, null]);
    assert.equal((await dashboard(s.cookie)).statement?.verified_cents, 2000);

    const unknown = await review(admin, randomUUID(), { status: 'verified', note: '' });
    assert.deepEqual([unknown.status, await bodyOf(unknown)], [404, { error: 'This payment was not found.' }]);
  });
});

// ---------------------------------------------------------------- 10

describe('10. receipt links', () => {
  test('GET receipt → 303 to the absolute demo link; the demo route returns the bytes with the stored type', async () => {
    const s = await approvedSchool();
    const payment = await sent(s.cookie, paymentForm({}, new File([PNG()], 'r.png', { type: 'image/png' })));
    const res = await openReceipt(s.cookie, payment.id);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    const location = res.headers.get('location') ?? '';
    assert.match(location, /^https:\/\/make-x2026\.vercel\.app\/api\/registration\/demo-receipt\?token=[A-Za-z0-9_-]{43}$/);
    const file = await demoReceiptGET(getReq(location.slice(ORIGIN.length)));
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'image/png');
    assert.equal(file.headers.get('content-disposition'), 'inline');
    assert.equal(file.headers.get('cache-control'), 'private, no-store');
    assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(new Uint8Array(await file.arrayBuffer()), PNG());
  });

  test('an unknown token or none → 404; with REGISTRATION_DEMO_STORE deleted → 404', async () => {
    const s = await approvedSchool();
    const payment = await sent(s.cookie);
    const location = (await openReceipt(s.cookie, payment.id)).headers.get('location') ?? '';
    for (const path of ['/api/registration/demo-receipt?token=x', '/api/registration/demo-receipt', `/api/registration/demo-receipt?token=${'A'.repeat(43)}`]) {
      const res = await demoReceiptGET(getReq(path));
      assert.equal(res.status, 404);
      assert.deepEqual(await bodyOf(res), { error: 'Not found.' });
    }
    delete process.env.REGISTRATION_DEMO_STORE;
    const off = await demoReceiptGET(getReq(location.slice(ORIGIN.length)));
    assert.equal(off.status, 404);
  });

  test('after the school is suspended, its GET on its own receipt → 403', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const payment = await sent(s.cookie);
    assert.equal((await setStatus(s.id, 'suspended', admin)).status, 200);
    const res = await openReceipt(s.cookie, payment.id);
    assert.equal(res.status, 403);
    assert.deepEqual(await bodyOf(res), { error: 'Your account is suspended.' });
  });

  test('the organiser opens any receipt (303); an unknown payment → 404', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const payment = await sent(s.cookie);
    const res = await adminReceiptGET(getReq(`/api/registration/admin/payments/${payment.id}/receipt`, { cookie: admin }), ctx(payment.id));
    assert.equal(res.status, 303);
    assert.match(res.headers.get('location') ?? '', /^https:\/\/make-x2026\.vercel\.app\/api\/registration\/demo-receipt\?token=/);
    const id = randomUUID();
    const missing = await adminReceiptGET(getReq(`/api/registration/admin/payments/${id}/receipt`, { cookie: admin }), ctx(id));
    assert.deepEqual([missing.status, await bodyOf(missing)], [404, { error: 'This payment was not found.' }]);
  });
});

// ---------------------------------------------------------------- 11

describe('11. passwords', () => {
  test('organiser reset: without admin_password → 400; wrong → 400; right → { password, account } shown once', async () => {
    const admin = await adminCookie();
    const s = await signUp();
    const missing = await resetPassword(admin, s.id, {});
    assert.equal(missing.status, 400);
    assert.deepEqual(await bodyOf(missing), { error: 'Enter your organiser password.', field: 'admin_password' });
    const wrong = await resetPassword(admin, s.id, { admin_password: 'not-the-organiser-password' });
    assert.equal(wrong.status, 400);
    assert.deepEqual(await bodyOf(wrong), { error: 'The organiser password is not correct.', field: 'admin_password' });
    const right = await resetPassword(admin, s.id, { admin_password: adminPw() });
    assert.equal(right.status, 200);
    const text = await right.text();
    const body = JSON.parse(text) as { password: string; account: { id: string } };
    assert.match(body.password, /^[a-hjkmnp-z2-9]{4}(-[a-hjkmnp-z2-9]{4}){2}$/);
    assert.equal(body.account.id, s.id);
    assert.equal(text.includes('password_hash'), false);
    const id = randomUUID();
    const unknown = await resetPassword(admin, id, { admin_password: adminPw() });
    assert.deepEqual([unknown.status, await bodyOf(unknown)], [404, { error: 'This account was not found.' }]);
  });

  test('the organiser password is limited per IP: the 6th confirmation in 15 minutes → 429', async () => {
    const admin = await adminCookie();
    const s = await signUp();
    const ip = freshIp();
    const confirm = (pw: string) => resetPOST(jsonReq(`/api/registration/admin/accounts/${s.id}/password`, { admin_password: pw },
      { cookie: admin, headers: { 'x-real-ip': ip } }), ctx(s.id));
    for (let i = 0; i < 5; i += 1) assert.equal((await confirm(`wrong-${i}`)).status, 400);
    const sixth = await confirm(adminPw());
    assert.equal(sixth.status, 429);
    assert.equal(sixth.headers.get('retry-after'), '900');
  });

  test('without a usable REGISTRATION_ADMIN_PASSWORD, confirmAdminPassword and an organiser startSession answer 503 (no fallback)', async () => {
    const notSetUp = (e: unknown) => e instanceof HttpError && e.status === 503 && e.message.startsWith('Organiser login is not set up.');
    for (const value of [undefined, 'short-pass', 'MakeX' + 'a'.repeat(11)]) {
      if (value === undefined) delete process.env.REGISTRATION_ADMIN_PASSWORD;
      else process.env.REGISTRATION_ADMIN_PASSWORD = value;
      const req = jsonReq('/api/registration/admin/settings', {}, { method: 'PATCH', headers: { 'x-real-ip': freshIp() } });
      await assert.rejects(confirmAdminPassword(req, demo(), { admin_password: value ?? 'anything' }, new Date()), notSetUp);
      await assert.rejects(startSession(demo(), 'admin', null), notSetUp);
    }
    assert.deepEqual(await demo().attempts.since([attemptKey('admin_ip', 'unknown')], new Date(0)), []);
  });

  test('after the reset: the old password → 401, the new one → 200, old sessions → 401', async () => {
    const admin = await adminCookie();
    const s = await signUp();
    const second = cookieOf(await login(s.username, s.password), 'makex_reg_school');
    const { password } = (await bodyOf(await resetPassword(admin, s.id, { admin_password: adminPw() }))) as { password: string };
    assert.equal((await getSchool(s.cookie)).status, 401);
    assert.equal((await getSchool(second)).status, 401);
    assert.equal((await login(s.username, s.password)).status, 401);
    const fresh = await login(s.username, password);
    assert.equal(fresh.status, 200);
    assert.equal((await getSchool(cookieOf(fresh, 'makex_reg_school'))).status, 200);
  });

  test('the reset lifts a lock: after 10 failures it allows log-in', async () => {
    const admin = await adminCookie();
    const s = await signUp();
    await demo().attempts.record(Array.from({ length: 10 }, () => ({ scope: 'account' as const, key_hash: attemptKey('account', s.username) })));
    assert.equal((await login(s.username, s.password)).status, 429);
    const { password } = (await bodyOf(await resetPassword(admin, s.id, { admin_password: adminPw() }))) as { password: string };
    assert.equal((await login(s.username, password)).status, 200);
  });

  test("the school's own change: the other sessions end, this browser gets a new cookie that works", async () => {
    const s = await signUp();
    const other = cookieOf(await login(s.username, s.password), 'makex_reg_school');
    const res = await changePassword(s.cookie, { current_password: s.password, new_password: 'brand-new-river-77' });
    assert.equal(res.status, 200);
    assert.deepEqual(await bodyOf(res), { ok: true });
    const fresh = cookieOf(res, 'makex_reg_school');
    assert.equal((await getSchool(other)).status, 401);
    assert.equal((await getSchool(s.cookie)).status, 401);
    assert.equal((await getSchool(fresh)).status, 200);
    assert.equal((await login(s.username, s.password)).status, 401);
    assert.equal((await login(s.username, 'brand-new-river-77')).status, 200);
  });

  test('a wrong current password → 400 current_password; the new-password rules → 400 new_password', async () => {
    const s = await signUp();
    const cases: [Record<string, unknown>, Record<string, string>][] = [
      [{ current_password: 'not-my-password', new_password: 'brand-new-river-77' }, { error: 'The current password is not correct.', field: 'current_password' }],
      [{ current_password: '', new_password: 'brand-new-river-77' }, { error: 'Enter your current password.', field: 'current_password' }],
      [{ current_password: s.password, new_password: 'password1' }, { error: 'This password is too easy to guess. Choose another one.', field: 'new_password' }],
      [{ current_password: s.password, new_password: `x${s.username}x` }, { error: 'The password must not contain the username.', field: 'new_password' }],
      [{ current_password: s.password, new_password: 'short' }, { error: 'Choose a password of at least 8 characters.', field: 'new_password' }],
    ];
    for (const [body, expected] of cases) {
      const res = await changePassword(s.cookie, body);
      assert.equal(res.status, 400);
      assert.deepEqual(await bodyOf(res), expected);
    }
    assert.equal((await getSchool(s.cookie)).status, 200, 'the session survives the refusals');
    assert.equal((await login(s.username, s.password)).status, 200, 'and the password is unchanged');
  });
});

// ---------------------------------------------------------------- 12

describe('12. log-out', () => {
  test('school: 200, the cookie is cleared with its attributes, and the session ends; also without a session', async () => {
    const s = await signUp();
    const res = await logoutPOST(jsonReq('/api/registration/logout', {}, { cookie: s.cookie }));
    assert.equal(res.status, 200);
    assert.deepEqual(await bodyOf(res), { ok: true });
    assert.match(setCookieLine(res, 'makex_reg_school') ?? '', /^makex_reg_school=; Path=\/api\/registration; (Expires=[^;]+; )?Max-Age=0; Secure; HttpOnly; SameSite=lax$/);
    assert.equal((await getSchool(s.cookie)).status, 401);
    assert.equal((await logoutPOST(jsonReq('/api/registration/logout', {}))).status, 200);
  });

  test('organiser: 200, the cookie is cleared, the overview → 401', async () => {
    const admin = await adminCookie();
    const res = await adminLogoutPOST(jsonReq('/api/registration/admin/logout', {}, { cookie: admin }));
    assert.equal(res.status, 200);
    assert.match(setCookieLine(res, 'makex_reg_admin') ?? '', /^makex_reg_admin=; Path=\/api\/registration\/admin; (Expires=[^;]+; )?Max-Age=0; Secure; HttpOnly; SameSite=lax$/);
    assert.equal((await getOverview(admin)).status, 401);
  });

  test('a store error while ending the session: the answer is the error, and the cookie is still cleared (both log-outs)', async () => {
    const s = await signUp();
    const admin = await adminCookie();
    const sessions = demo().sessions;
    const remove = sessions.remove;
    sessions.remove = async () => { throw new Error('the store is down'); };
    try {
      const school = (await quietly(() => logoutPOST(jsonReq('/api/registration/logout', {}, { cookie: s.cookie })))).value;
      assert.equal(school.status, 500);
      assert.match(setCookieLine(school, 'makex_reg_school') ?? '', /^makex_reg_school=; Path=\/api\/registration; (Expires=[^;]+; )?Max-Age=0; Secure; HttpOnly; SameSite=lax$/);
      const organiser = (await quietly(() => adminLogoutPOST(jsonReq('/api/registration/admin/logout', {}, { cookie: admin })))).value;
      assert.equal(organiser.status, 500);
      assert.match(setCookieLine(organiser, 'makex_reg_admin') ?? '', /^makex_reg_admin=; Path=\/api\/registration\/admin; (Expires=[^;]+; )?Max-Age=0; Secure; HttpOnly; SameSite=lax$/);
    } finally {
      sessions.remove = remove;
    }
    // A refused request (foreign Origin) still changes nothing, and sets no cookie.
    const foreign = await logoutPOST(jsonReq('/api/registration/logout', {}, { cookie: s.cookie, headers: { origin: 'https://evil.example' } }));
    assert.deepEqual([foreign.status, setCookieLine(foreign, 'makex_reg_school')], [403, undefined]);
  });
});

// ---------------------------------------------------------------- 13

describe('13. CSRF sweep', () => {
  // 18, the two "New class code" routes (26, 27) and the two routes of the payments received outside the portal (28, 29).
  // Route 25, the simulator check, is called by the server of www.makexlebanon.com, which sends no Origin; its guard is
  // the shared secret (design 3.5), tested in 19.
  test('all 22 POST, PATCH and DELETE handlers refuse a foreign Origin, a missing Origin and a cross-site fetch (403)', async () => {
    const s = await approvedSchool();
    const admin = await adminCookie();
    const drone = await category('drone');
    const student = await added(s.cookie, studentBody(drone.id));
    const payment = await sent(s.cookie);
    const own = await recorded(admin, s.id);
    const cookie = `${s.cookie}; ${admin}`; // valid sessions: the Origin check comes first
    const patch = (path: string, body: unknown, o: ReqOptions) => jsonReq(path, body, { ...o, method: 'PATCH' });
    const handlers: [number, (o: ReqOptions) => Promise<Response>][] = [
      [1, (o) => signupPOST(jsonReq('/api/registration/signup', signupBody(), o))],
      [2, (o) => loginPOST(jsonReq('/api/registration/login', { username: s.username, password: s.password }, o))],
      [3, (o) => logoutPOST(jsonReq('/api/registration/logout', {}, o))],
      [5, (o) => passwordPOST(jsonReq('/api/registration/password', { current_password: s.password, new_password: 'brand-new-river-77' }, o))],
      [6, (o) => studentsPOST(jsonReq('/api/registration/students', studentBody(drone.id, { first_name: 'Sara' }), o))],
      [7, (o) => studentPATCH(patch(`/api/registration/students/${student.id}`, studentBody(drone.id, { first_name: 'Evil' }), o), ctx(student.id))],
      [8, (o) => studentDELETE(deleteReq(`/api/registration/students/${student.id}`, o), ctx(student.id))],
      [9, (o) => paymentsPOST(formReq('/api/registration/payments', paymentForm(), o))],
      [12, (o) => adminLoginPOST(jsonReq('/api/registration/admin/login', { password: adminPw() }, o))],
      [13, (o) => adminLogoutPOST(jsonReq('/api/registration/admin/logout', {}, o))],
      [15, (o) => resetPOST(jsonReq(`/api/registration/admin/accounts/${s.id}/password`, { admin_password: adminPw() }, o), ctx(s.id))],
      [16, (o) => accountPATCH(patch(`/api/registration/admin/accounts/${s.id}`, { status: 'suspended' }, o), ctx(s.id))],
      [17, (o) => categoryPATCH(patch(`/api/registration/admin/categories/${drone.id}`, { name: 'Evil', min_age: null, max_age: null, price: '1', active: false, sort_order: 1 }, o), ctx(drone.id))],
      [18, (o) => settingsPATCH(patch('/api/registration/admin/settings', settingsBody({ bank_details: 'Evil bank' }), o))],
      [19, (o) => adminStudentsPOST(jsonReq('/api/registration/admin/students', { ...studentBody(drone.id, { first_name: 'Evil' }), account_id: s.id }, o))],
      [20, (o) => adminStudentPATCH(patch(`/api/registration/admin/students/${student.id}`, studentBody(drone.id, { first_name: 'Evil' }), o), ctx(student.id))],
      [21, (o) => adminStudentDELETE(deleteReq(`/api/registration/admin/students/${student.id}`, o), ctx(student.id))],
      [22, (o) => reviewPATCH(patch(`/api/registration/admin/payments/${payment.id}`, { status: 'verified', note: '' }, o), ctx(payment.id))],
      // Class code per club: "New class code" for the club (26) and for the organiser (27).
      [26, (o) => classCodePOST(jsonReq('/api/registration/class-code', {}, o))],
      [27, (o) => adminClassCodePOST(jsonReq(`/api/registration/admin/accounts/${s.id}/class-code`, {}, o), ctx(s.id))],
      // Payments received outside the portal: "Record a payment" (28) and "Remove" (29).
      [28, (o) => adminPaymentsPOST(jsonReq('/api/registration/admin/payments', recordBody(s.id), o))],
      [29, (o) => recordedDELETE(deleteReq(`/api/registration/admin/payments/${own.id}`, o), ctx(own.id))],
    ];
    assert.deepEqual(handlers.map(([n]) => n), [1, 2, 3, 5, 6, 7, 8, 9, 12, 13, 15, 16, 17, 18, 19, 20, 21, 22, 26, 27, 28, 29]);
    const classCodeBefore = await demo().classCodes.get(s.id);
    for (const [n, call] of handlers) {
      const variants: Record<string, string | null>[] = [{ origin: 'https://evil.example' }, { origin: null }, { 'sec-fetch-site': 'cross-site' }];
      for (const headers of variants) {
        const res = await call({ cookie, headers: { ...headers, 'x-real-ip': freshIp() } });
        assert.equal(res.status, 403, `route ${n} with ${JSON.stringify(headers)}`);
        assert.deepEqual(await bodyOf(res), { error: 'This request was refused.' });
      }
    }
    // Nothing changed.
    assert.equal((await demo().accounts.list()).length, 1);
    assert.deepEqual(await demo().students.list(), [student]);
    assert.equal((await demo().payments.byId(payment.id))?.status, 'pending');
    assert.deepEqual((await demo().payments.list()).map((p) => p.id).sort(), [payment.id, own.id].sort(), 'none recorded, none removed');
    assert.equal((await category('drone')).active, true);
    assert.equal((await demo().settings.get()).bank_details, '');
    assert.equal(await demo().classCodes.get(s.id), classCodeBefore);
    assert.equal((await getSchool(s.cookie)).status, 200);
    assert.equal((await getOverview(admin)).status, 200);
  });
});

// ---------------------------------------------------------------- 14

describe('14. no leaks', () => {
  test('GET school, the overview and GET info hold no hash and no receipt path; GET info has only contact_details', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    await added(s.cookie, studentBody((await category('drone')).id));
    const payment = await sent(s.cookie);
    const path = (await demo().payments.byId(payment.id))?.receipt_path ?? 'missing';
    const texts = [await (await getSchool(s.cookie)).text(), await (await getOverview(admin)).text(), await (await infoGET()).text()];
    for (const text of texts) {
      for (const word of ['password_hash', 'receipt_path', 'scrypt$', path]) assert.equal(text.includes(word), false, word);
    }
    assert.deepEqual(Object.keys(JSON.parse(texts[2]) as object), ['contact_details']);
    const info = await infoGET();
    assert.equal(info.headers.get('cache-control'), 'private, no-store');
  });
});

// ---------------------------------------------------------------- 15

describe('15. categories and settings', () => {
  test('category price: "" → null, "50" → 5000, "50,5" → 5050; min above max → 400; code and id never change', async () => {
    const admin = await adminCookie();
    for (const [price, cents] of [['50', 5000], ['50,5', 5050], ['', null], ['0', 0]] as const) {
      const res = await saveCategory(admin, 'drone', { price });
      assert.equal(res.status, 200);
      assert.equal(((await bodyOf(res)) as { category: Category }).category.price_cents, cents);
    }
    const bad = await saveCategory(admin, 'fire-cadet-4-5', { min_age: 9, max_age: 5 });
    assert.equal(bad.status, 400);
    assert.deepEqual(await bodyOf(bad), { error: 'The youngest age must not be above the oldest age.', field: 'min_age' });
    const drone = await category('drone');
    const extra = await saveCategory(admin, 'drone', { name: 'Drone Racing', code: 'hacked', id: randomUUID(), created_at: '2000-01-01' });
    const c = ((await bodyOf(extra)) as { category: Category }).category;
    assert.deepEqual([c.id, c.code, c.name], [drone.id, 'drone', 'Drone Racing']);
    const id = randomUUID();
    const unknown = await categoryPATCH(jsonReq(`/api/registration/admin/categories/${id}`, { name: 'X Y', min_age: null, max_age: null, price: '', active: true, sort_order: 1 },
      { method: 'PATCH', cookie: admin }), ctx(id));
    assert.deepEqual([unknown.status, await bodyOf(unknown)], [404, { error: 'This category was not found.' }]);
  });

  test('settings: a round trip with the organiser password, contact_details included; GET info returns it', async () => {
    const admin = await adminCookie();
    const res = await saveSettings(admin, {
      contact_details: '  WhatsApp +961 70 123 456\r\n  or the club office ', bank_details: 'Bank of Example\nIBAN LB00', closing_date: '2027-03-01',
      allow_multi_category: false, currency: ' eur ', id: 7, updated_at: '2000-01-01T00:00:00Z',
    });
    assert.equal(res.status, 200);
    const { settings } = (await bodyOf(res)) as { settings: Record<string, unknown> };
    assert.equal(settings.contact_details, 'WhatsApp +961 70 123 456\nor the club office');
    assert.equal(settings.bank_details, 'Bank of Example\nIBAN LB00');
    assert.equal(settings.closing_date, '2027-03-01');
    assert.equal(settings.currency, 'EUR');
    assert.equal(settings.allow_multi_category, false);
    assert.notEqual(settings.updated_at, '2000-01-01T00:00:00Z');
    assert.equal('id' in settings, false);
    assert.deepEqual(await bodyOf(await infoGET()), { contact_details: 'WhatsApp +961 70 123 456\nor the club office' });
    assert.deepEqual((await overview(admin)).settings, settings);
  });

  test('settings without admin_password → 400 field admin_password; with a wrong one → 400; nothing is saved', async () => {
    const admin = await adminCookie();
    const without = await settingsPATCH(jsonReq('/api/registration/admin/settings', { ...settingsBody({ bank_details: 'Changed' }), admin_password: undefined },
      { method: 'PATCH', cookie: admin, headers: { 'x-real-ip': freshIp() } }));
    assert.equal(without.status, 400);
    assert.deepEqual(await bodyOf(without), { error: 'Enter your organiser password.', field: 'admin_password' });
    const wrong = await saveSettings(admin, { bank_details: 'Changed', admin_password: 'not-the-organiser-password' });
    assert.equal(wrong.status, 400);
    assert.deepEqual(await bodyOf(wrong), { error: 'The organiser password is not correct.', field: 'admin_password' });
    const invalid = await saveSettings(admin, { contact_details: '', admin_password: 'not-the-organiser-password' });
    assert.equal(((await bodyOf(invalid)) as { field: string }).field, 'contact_details', 'validation first: no password attempt is used');
    assert.equal((await demo().settings.get()).bank_details, '');
  });

  test('currency: changed freely with no price and no payment; refused once a price or a payment exists', async () => {
    const admin = await adminCookie();
    assert.equal((await saveSettings(admin, { currency: 'EUR' })).status, 200);
    assert.equal((await saveSettings(admin, { currency: 'USD' })).status, 200);
    assert.equal((await saveCategory(admin, 'drone', { price: '50' })).status, 200);
    const refused = await saveSettings(admin, { currency: 'EUR' });
    assert.equal(refused.status, 400);
    assert.deepEqual(await bodyOf(refused), { error: 'The currency cannot be changed once prices or payments exist.', field: 'currency' });
    assert.equal((await saveSettings(admin, { currency: 'USD', bank_details: 'Same currency' })).status, 200, 'other settings still save');
    assert.equal((await saveCategory(admin, 'drone', { price: '0' })).status, 200);
    assert.equal((await saveSettings(admin, { currency: 'EUR' })).status, 400, 'a price of 0 is a price too');
    assert.equal((await saveCategory(admin, 'drone', { price: '' })).status, 200);
    const s = await approvedSchool(admin);
    await sent(s.cookie);
    assert.equal((await saveSettings(admin, { currency: 'EUR' })).status, 400, 'a payment exists');
    assert.equal((await demo().settings.get()).currency, 'USD');
  });

  test('the overview totals equal computeStatement for a scenario with known numbers', async () => {
    const admin = await adminCookie();
    const a = await approvedSchool(admin, { org_name: 'Alpha School' });
    const b = await approvedSchool(admin, { org_name: 'Beta Club', org_type: 'club' });
    const waiting = await signUp({ org_name: 'Gamma School' });
    assert.equal((await saveCategory(admin, 'fire-fighter-8-9', { price: '50' })).status, 200);
    assert.equal((await saveCategory(admin, 'inspire-code-courier', { price: '80' })).status, 200);
    const ff = await category('fire-fighter-8-9');
    const inspire = await category('inspire-code-courier');
    const capelli = await category('capelli-soccer');
    await added(a.cookie, studentBody(ff.id));
    await added(a.cookie, studentBody(ff.id, { first_name: 'Sara' }));
    await added(a.cookie, studentBody(inspire.id));
    await added(b.cookie, studentBody(capelli.id, { first_name: 'Omar' }));
    await added(b.cookie, studentBody(ff.id, { first_name: 'Omar' }));
    const p1 = await sent(a.cookie, paymentForm({ amount: '100' }));
    await sent(a.cookie, paymentForm({ amount: '50' }));
    const p3 = await sent(b.cookie, paymentForm({ amount: '70' }));
    await review(admin, p1.id, { status: 'verified', note: '' });
    await review(admin, p3.id, { status: 'rejected', note: 'Unreadable receipt' });

    const o = await overview(admin);
    const expected = { ...computeStatement(o.students, o.categories, o.payments), approved_accounts: 2, pending_accounts: 1 };
    assert.deepEqual(o.totals, expected);
    assert.deepEqual(
      [o.totals.students, o.totals.due_cents, o.totals.unpriced_students, o.totals.unpriced_categories, o.totals.verified_cents,
        o.totals.pending_cents, o.totals.rejected_cents, o.totals.balance_cents],
      [5, 23000, 1, 1, 10000, 5000, 7000, 13000],
    );
    assert.deepEqual(o.schools.map((r) => [r.account.org_name, r.statement.due_cents, r.statement.balance_cents]),
      [['Alpha School', 18000, 8000], ['Beta Club', 5000, 5000]], 'the waiting school has no student or payment yet');
    assert.equal(o.accounts.length, 3);
    assert.ok(o.accounts.some((x) => x.id === waiting.id));
    const row = (code: string) => o.byCategory.find((r) => r.category.code === code);
    assert.deepEqual([row('fire-fighter-8-9')?.students, row('fire-fighter-8-9')?.schools, row('fire-fighter-8-9')?.amount_cents], [3, 2, 15000]);
    assert.deepEqual([row('inspire-code-courier')?.students, row('inspire-code-courier')?.amount_cents], [1, 8000]);
    assert.deepEqual([row('capelli-soccer')?.students, row('capelli-soccer')?.amount_cents, row('capelli-soccer')?.label], [1, null, 'Capelli Soccer (all ages)']);
    assert.deepEqual([row('drone')?.students, row('drone')?.schools], [0, 0]);
    assert.equal(o.byCategory.length, 10);
    assert.deepEqual(o.students.map((x) => [x.first_name, x.category_id]),
      [['Ali', ff.id], ['Sara', ff.id], ['Ali', inspire.id], ['Omar', ff.id], ['Omar', capelli.id]], 'school, then category order');
  });

  test('the overview keeps a school that is no longer approved but has a student; pending_accounts counts pending ones only', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    await added(s.cookie, studentBody((await category('drone')).id));
    assert.equal((await setStatus(s.id, 'suspended', admin)).status, 200);
    await signUp();
    const rejected = await signUp();
    assert.equal((await setStatus(rejected.id, 'rejected', admin)).status, 200);
    const o = await overview(admin);
    assert.deepEqual(o.schools.map((x) => [x.account.id, x.account.status, x.statement.students]), [[s.id, 'suspended', 1]]);
    assert.deepEqual([o.totals.approved_accounts, o.totals.pending_accounts], [0, 1]);
  });
});

// ---------------------------------------------------------------- 16

describe('16. production guard', () => {
  test('demo mode with VERCEL_ENV=production, VERCEL=1 or a service key → 500 with the generic sentence on every route', async () => {
    const id = randomUUID();
    const calls: [string, () => Promise<Response>][] = [
      ['1', () => signupPOST(jsonReq('/api/registration/signup', signupBody(), { headers: { 'x-real-ip': freshIp() } }))],
      ['2', () => login('school-1', 'pass-word-1')],
      ['3', () => logoutPOST(jsonReq('/api/registration/logout', {}))],
      ['4', () => getSchool()],
      ['5', () => passwordPOST(jsonReq('/api/registration/password', {}))],
      ['6', () => studentsPOST(jsonReq('/api/registration/students', {}))],
      ['7', () => studentPATCH(jsonReq(`/api/registration/students/${id}`, {}, { method: 'PATCH' }), ctx(id))],
      ['8', () => studentDELETE(deleteReq(`/api/registration/students/${id}`), ctx(id))],
      ['9', () => paymentsPOST(formReq('/api/registration/payments', paymentForm()))],
      ['10', () => receiptGET(getReq(`/api/registration/payments/${id}/receipt`), ctx(id))],
      ['11', () => demoReceiptGET(getReq('/api/registration/demo-receipt?token=x'))],
      ['12', () => adminLogin(adminPw())],
      ['13', () => adminLogoutPOST(jsonReq('/api/registration/admin/logout', {}))],
      ['14', () => getOverview()],
      ['15', () => resetPOST(jsonReq(`/api/registration/admin/accounts/${id}/password`, {}), ctx(id))],
      ['16', () => accountPATCH(jsonReq(`/api/registration/admin/accounts/${id}`, {}, { method: 'PATCH' }), ctx(id))],
      ['17', () => categoryPATCH(jsonReq(`/api/registration/admin/categories/${id}`, {}, { method: 'PATCH' }), ctx(id))],
      ['18', () => settingsPATCH(jsonReq('/api/registration/admin/settings', {}, { method: 'PATCH' }))],
      ['19', () => adminStudentsPOST(jsonReq('/api/registration/admin/students', {}))],
      ['20', () => adminStudentPATCH(jsonReq(`/api/registration/admin/students/${id}`, {}, { method: 'PATCH' }), ctx(id))],
      ['21', () => adminStudentDELETE(deleteReq(`/api/registration/admin/students/${id}`), ctx(id))],
      ['22', () => reviewPATCH(jsonReq(`/api/registration/admin/payments/${id}`, {}, { method: 'PATCH' }), ctx(id))],
      ['23', () => adminReceiptGET(getReq(`/api/registration/admin/payments/${id}/receipt`), ctx(id))],
      ['24', () => infoGET()],
      // Route 25 with a good secret and body reaches the store, which refuses demo mode here too.
      ['25', () => simulatorCheckPOST(simulatorReq({ code: 'TESTAB23', game: 'fire-rescue' }, `Bearer ${process.env.SIMULATOR_CHECK_SECRET}`))],
      ['26', () => classCodePOST(jsonReq('/api/registration/class-code', {}))],
      ['27', () => adminClassCodePOST(jsonReq(`/api/registration/admin/accounts/${id}/class-code`, {}), ctx(id))],
    ];
    const variants: [string, Record<string, string>][] = [
      ['VERCEL_ENV=production', { VERCEL_ENV: 'production' }], ['VERCEL=1', { VERCEL: '1' }], ['SUPABASE_SERVICE_ROLE_KEY', { SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test' }],
    ];
    try {
      for (const [label, env] of variants) {
        resetRouteEnv();
        process.env.SIMULATOR_CHECK_SECRET = runtimeSimulatorSecret();
        for (const [name, v] of Object.entries(env)) process.env[name] = v;
        for (const [route, call] of calls) {
          const { value: res, logged } = await quietly(call);
          assert.equal(res.status, 500, `route ${route} with ${label}`);
          assert.deepEqual(await bodyOf(res), { error: 'Something went wrong. Please try again.' });
          assert.ok(logged.every((line) => line.startsWith('[registration] ')));
        }
      }
    } finally {
      resetRouteEnv();
    }
    assert.equal(process.env.VERCEL, undefined);
    assert.equal(process.env.SUPABASE_SERVICE_ROLE_KEY, undefined);
  });
});

// ---------------------------------------------------------------- 17

describe('17. auth sweep', () => {
  test('routes 14–23, 28 and 29: no cookie → 401; a valid school token in makex_reg_admin → 401', async () => {
    const s = await approvedSchool();
    const drone = await category('drone');
    const student = await added(s.cookie, studentBody(drone.id));
    const payment = await sent(s.cookie);
    const own = await recorded(await adminCookie(), s.id);
    const schoolToken = s.cookie.split('=')[1];
    const calls: [number, (cookie?: string) => Promise<Response>][] = [
      [14, (c) => getOverview(c)],
      [15, (c) => resetPOST(jsonReq(`/api/registration/admin/accounts/${s.id}/password`, { admin_password: adminPw() }, { cookie: c }), ctx(s.id))],
      [16, (c) => accountPATCH(jsonReq(`/api/registration/admin/accounts/${s.id}`, { status: 'suspended' }, { method: 'PATCH', cookie: c }), ctx(s.id))],
      [17, (c) => categoryPATCH(jsonReq(`/api/registration/admin/categories/${drone.id}`, { name: 'X Y', min_age: null, max_age: null, price: '', active: true, sort_order: 1 },
        { method: 'PATCH', cookie: c }), ctx(drone.id))],
      [18, (c) => settingsPATCH(jsonReq('/api/registration/admin/settings', settingsBody(), { method: 'PATCH', cookie: c }))],
      [19, (c) => adminStudentsPOST(jsonReq('/api/registration/admin/students', { ...studentBody(drone.id, { first_name: 'Sara' }), account_id: s.id }, { cookie: c }))],
      [20, (c) => adminStudentPATCH(jsonReq(`/api/registration/admin/students/${student.id}`, studentBody(drone.id), { method: 'PATCH', cookie: c }), ctx(student.id))],
      [21, (c) => adminStudentDELETE(deleteReq(`/api/registration/admin/students/${student.id}`, { cookie: c }), ctx(student.id))],
      [22, (c) => reviewPATCH(jsonReq(`/api/registration/admin/payments/${payment.id}`, { status: 'verified', note: '' }, { method: 'PATCH', cookie: c }), ctx(payment.id))],
      [23, (c) => adminReceiptGET(getReq(`/api/registration/admin/payments/${payment.id}/receipt`, { cookie: c }), ctx(payment.id))],
      [28, (c) => recordPayment(c, recordBody(s.id))],
      [29, (c) => removeRecorded(c, own.id)],
    ];
    for (const [n, call] of calls) {
      for (const cookie of [undefined, `makex_reg_admin=${schoolToken}`, `${s.cookie}`]) {
        const res = await call(cookie);
        assert.equal(res.status, 401, `route ${n} with ${cookie ? 'a school token' : 'no cookie'}`);
        assert.deepEqual(await bodyOf(res), { error: 'Please log in as organiser.' });
      }
    }
    assert.equal((await demo().payments.byId(payment.id))?.status, 'pending');
    assert.deepEqual((await demo().payments.list()).map((p) => p.id).sort(), [payment.id, own.id].sort(), 'none recorded, none removed');
    assert.equal((await demo().accounts.byId(s.id))?.status, 'approved');
  });

  test('routes 4–10: no cookie → 401; a valid organiser token in makex_reg_school → 401', async () => {
    const s = await approvedSchool();
    const admin = await adminCookie();
    const drone = await category('drone');
    const student = await added(s.cookie, studentBody(drone.id));
    const payment = await sent(s.cookie);
    const organiserToken = admin.split('=')[1];
    const calls: [number, (cookie?: string) => Promise<Response>][] = [
      [4, (c) => getSchool(c)],
      [5, (c) => passwordPOST(jsonReq('/api/registration/password', { current_password: s.password, new_password: 'brand-new-river-77' }, { cookie: c }))],
      [6, (c) => studentsPOST(jsonReq('/api/registration/students', studentBody(drone.id, { first_name: 'Sara' }), { cookie: c }))],
      [7, (c) => studentPATCH(jsonReq(`/api/registration/students/${student.id}`, studentBody(drone.id), { method: 'PATCH', cookie: c }), ctx(student.id))],
      [8, (c) => studentDELETE(deleteReq(`/api/registration/students/${student.id}`, { cookie: c }), ctx(student.id))],
      [9, (c) => paymentsPOST(formReq('/api/registration/payments', paymentForm(), { cookie: c }))],
      [10, (c) => receiptGET(getReq(`/api/registration/payments/${payment.id}/receipt`, { cookie: c }), ctx(payment.id))],
    ];
    for (const [n, call] of calls) {
      for (const cookie of [undefined, `makex_reg_school=${organiserToken}`, admin, 'makex_reg_school=not-a-token']) {
        const res = await call(cookie);
        assert.equal(res.status, 401, `route ${n} with ${cookie ?? 'no cookie'}`);
        assert.deepEqual(await bodyOf(res), { error: 'Please log in.' });
      }
    }
    assert.equal((await demo().students.list()).length, 1);
    assert.equal((await demo().payments.list()).length, 1);
  });

  test('two cookies of one name (one planted with a wider path, which the browser sends last) → 401, never the planted session', async () => {
    const a = await approvedSchool();
    const b = await approvedSchool();
    const planted = `makex_reg_school=${b.cookie.split('=')[1]}`;
    for (const cookie of [`${a.cookie}; ${planted}`, `${planted}; ${a.cookie}`, `${a.cookie};${planted}`]) {
      const res = await getSchool(cookie);
      assert.equal(res.status, 401, cookie);
      assert.deepEqual(await bodyOf(res), { error: 'Please log in.' });
      assert.equal((await addStudent(cookie, studentBody((await category('drone')).id))).status, 401);
    }
    assert.deepEqual(await demo().students.list(), []);
    assert.equal((await dashboard(`theme=dark; ${a.cookie}`)).account.id, a.id, 'one cookie of that name, among others, works');
    const admin = await adminCookie();
    const other = await adminCookie();
    assert.equal((await getOverview(`${admin}; makex_reg_admin=${other.split('=')[1]}`)).status, 401);
    assert.equal((await getOverview(admin)).status, 200);
  });

  test('routes 6–10 for a pending, a rejected and a suspended account → 403 with the status sentence', async () => {
    const admin = await adminCookie();
    const drone = await category('drone');
    const SENTENCES = {
      pending: 'Your account is waiting for approval.', rejected: 'Your sign-up was not accepted.', suspended: 'Your account is suspended.',
    } as const;
    for (const status of ['pending', 'rejected', 'suspended'] as const) {
      const s = await signUp();
      let student: Student;
      let payment: Payment;
      if (status === 'pending') {
        // Never approved: its rows are written straight into the store.
        student = await demo().students.insert(s.id, { category_id: drone.id, first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05',
          team_name: null, parent_phone: null }, new Date());
        payment = await storedPayment(s.id);
      } else {
        await approve(s.id, admin);
        student = await added(s.cookie, studentBody(drone.id)); // made while it was approved
        payment = await sent(s.cookie);
        assert.equal((await setStatus(s.id, status, admin)).status, 200);
      }
      const calls: [number, () => Promise<Response>][] = [
        [6, () => addStudent(s.cookie, studentBody(drone.id, { first_name: 'Sara' }))],
        [7, () => editStudent(s.cookie, student.id, studentBody(drone.id, { first_name: 'Sami' }))],
        [8, () => removeStudent(s.cookie, student.id)],
        [9, () => sendPayment(s.cookie, paymentForm())],
        [10, () => openReceipt(s.cookie, payment.id)],
      ];
      for (const [n, call] of calls) {
        const res = await call();
        assert.equal(res.status, 403, `route ${n}, ${status}`);
        assert.deepEqual(await bodyOf(res), { error: SENTENCES[status] });
      }
      assert.deepEqual(await demo().students.byId(student.id), student);
      const d = await dashboard(s.cookie);
      assert.deepEqual([d.account.status, d.students, d.statement], [status, [], null], 'the status screen data only');
    }
  });
});

// ---------------------------------------------------------------- 18

describe('18. final review: lost answers, requests sent at the same moment, the currency lock', () => {
  test('a payment insert that is saved but whose answer is lost keeps its receipt and answers 201 (data review, finding 1)', async () => {
    const s = await approvedSchool();
    const store = demo();
    const insert = store.payments.insert;
    store.payments.insert = async (row, now) => {
      await insert.call(store.payments, row, now); // saved...
      throw new Error('payment insert: AbortError: This operation was aborted'); // ...but the answer never came back
    };
    let res: Response;
    try {
      ({ value: res } = await quietly(() => sendPayment(s.cookie, paymentForm())));
    } finally {
      store.payments.insert = insert;
    }
    assert.equal(res.status, 201);
    const { payment } = (await res.json()) as { payment: Payment };
    assert.equal('receipt_path' in payment, false, 'the storage path never goes to the browser');
    const record = await store.payments.byId(payment.id);
    assert.ok(record && store.files.has(record.receipt_path ?? 'none'), 'the saved payment keeps its receipt file');
    assert.equal(store.files.size, 1);
    assert.deepEqual(await store.attempts.since([receiptSlotKey(s.id)], new Date(0)), [], 'the slot is given back');
  });

  test('a receipt upload whose answer is lost leaves no file behind', async () => {
    const s = await approvedSchool();
    const store = demo();
    const put = store.receipts.put;
    store.receipts.put = async (path, bytes, type) => {
      await put.call(store.receipts, path, bytes, type); // stored...
      throw new Error('receipt upload failed: fetch failed'); // ...but the answer never came back
    };
    let res: Response;
    try {
      ({ value: res } = await quietly(() => sendPayment(s.cookie, paymentForm())));
    } finally {
      store.receipts.put = put;
    }
    assert.equal(res.status, 500);
    assert.equal(store.files.size, 0);
    assert.deepEqual(await store.payments.list({ accountId: s.id }), []);
  });

  test('the receipt cap reads the slots, then the payments: an upload that ends between the two reads still counts (data review, finding 2)', async () => {
    const s = await approvedSchool();
    for (let i = 0; i < 19; i += 1) await storedPayment(s.id);
    const store = demo();
    const [other] = await store.attempts.record([{ scope: 'account', key_hash: receiptSlotKey(s.id) }]); // upload X is running
    const since = store.attempts.since;
    const list = store.payments.list;
    let lists = 0;
    store.attempts.since = async (keys, from) => {
      await new Promise((r) => setTimeout(r, 5)); // the slots come back late
      return since.call(store.attempts, keys, from);
    };
    store.payments.list = async (filter) => {
      const rows = await list.call(store.payments, filter);
      lists += 1;
      if (lists === 2) {
        // The read inside the slot check: upload X ends now, its payment saved first, then its slot given back.
        await storedPayment(s.id);
        await store.attempts.remove([other]);
      }
      return rows;
    };
    let res: Response;
    try {
      res = await sendPayment(s.cookie, paymentForm());
    } finally {
      store.attempts.since = since;
      store.payments.list = list;
    }
    assert.equal(res.status, 429);
    assert.deepEqual(await bodyOf(res), { error: RECEIPTS_BUSY });
    assert.equal((await store.payments.list({ accountId: s.id })).filter((p) => p.status === 'pending').length, 20, 'never 21');
  });

  test('the same child added to two categories at the same moment, one category per child: at most one is kept (data review, finding 3)', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    assert.equal((await saveSettings(admin, { allow_multi_category: false })).status, 200);
    const [drone, soccer] = [await category('drone'), await category('capelli-soccer')];
    const restore = holdFirstCalls(demo().students, 'list', 2); // both duplicate checks read the list before either insert
    let results: Response[];
    try {
      results = await Promise.all([addStudent(s.cookie, studentBody(drone.id)), addStudent(s.cookie, studentBody(soccer.id))]);
    } finally {
      restore();
    }
    const kept = await demo().students.list({ accountId: s.id });
    assert.ok(kept.length <= 1, `${kept.length} registrations of one child`);
    assert.equal(results.filter((r) => r.status === 201).length, kept.length);
    for (const r of results.filter((x) => x.status !== 201)) {
      assert.equal(r.status, 409);
      assert.deepEqual(await bodyOf(r), { error: SAME_CHILD });
    }
    // Afterwards one add goes through and the other gets the usual duplicate sentence.
    if (kept.length === 0) await added(s.cookie, studentBody(drone.id));
    const again = await addStudent(s.cookie, studentBody(soccer.id));
    assert.equal(again.status, 409);
  });

  test('two registrations changed into the same child at the same moment: at most one change is kept, the other is put back', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const [drone, soccer] = [await category('drone'), await category('capelli-soccer')];
    const a = await added(s.cookie, studentBody(drone.id, { first_name: 'Rami' }));
    const b = await added(s.cookie, studentBody(soccer.id, { first_name: 'Sami' }));
    assert.equal((await saveSettings(admin, { allow_multi_category: false })).status, 200);
    const restore = holdFirstCalls(demo().students, 'list', 2);
    let results: Response[];
    try {
      results = await Promise.all([editStudent(s.cookie, a.id, studentBody(drone.id)), editStudent(s.cookie, b.id, studentBody(soccer.id))]);
    } finally {
      restore();
    }
    const rows = await demo().students.list({ accountId: s.id });
    assert.equal(rows.length, 2, 'no registration is lost');
    assert.ok(rows.filter((r) => r.first_name === 'Ali').length <= 1, 'the child is in one category only');
    for (const [i, r] of results.entries()) {
      const before = i === 0 ? a : b;
      const now = rows.find((x) => x.id === before.id);
      if (r.status === 200) assert.equal(now?.first_name, 'Ali');
      else {
        assert.equal(r.status, 409);
        assert.deepEqual(await bodyOf(r), { error: SAME_CHILD });
        assert.equal(now?.first_name, before.first_name, 'put back');
      }
    }
  });

  test('with 499 registrations, two adds at the same moment are refused with "try again", not with the cap (data review, finding 9)', async () => {
    const s = await approvedSchool();
    const drone = await category('drone');
    await storedStudents(s.id, drone.id, 499);
    const restore = holdFirstCalls(demo().students, 'list', 2);
    let results: Response[];
    try {
      results = await Promise.all([addStudent(s.cookie, studentBody(drone.id)), addStudent(s.cookie, studentBody(drone.id, { first_name: 'Sara' }))]);
    } finally {
      restore();
    }
    for (const r of results.filter((x) => x.status !== 201)) {
      assert.equal(r.status, 400);
      assert.deepEqual(await bodyOf(r), { error: STUDENTS_BUSY });
    }
    assert.ok((await demo().students.list({ accountId: s.id })).length <= 500);
  });

  test('the currency is checked again after the organiser password, just before the write (data review, finding 6)', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const store = demo();
    const record = store.attempts.record;
    store.attempts.record = async (rows) => {
      if (rows.some((r) => r.scope === 'admin_ip')) await storedPayment(s.id); // a first payment arrives while the password is checked
      return record.call(store.attempts, rows);
    };
    let res: Response;
    try {
      res = await saveSettings(admin, { currency: 'EUR' });
    } finally {
      store.attempts.record = record;
    }
    assert.equal(res.status, 400);
    assert.deepEqual(await bodyOf(res), { error: 'The currency cannot be changed once prices or payments exist.', field: 'currency' });
    assert.equal((await store.settings.get()).currency, 'USD');
  });

  test('log-in with an e-mail address as the username → 400 with the username sentence (phones review, finding 3)', async () => {
    const res = await login('coach@example.org', 'whatever');
    assert.equal(res.status, 400);
    assert.deepEqual(await bodyOf(res), {
      error: 'This is not a username. Use the username you chose when you signed up (letters, digits, dot, dash or underscore, no spaces), not your e-mail address.',
    });
  });
});

// ---------------------------------------------------------------- 19

describe('19. simulator sign-up: the check (route 25), codes on add, the fee date on approval', () => {
  const REFUSED = { error: 'This request was refused.' };
  const check = (body: unknown, auth: string | null, headers: Record<string, string> = {}) => simulatorCheckPOST(simulatorReq(body, auth, headers));
  /** Counts the store lookups, to show that a refused call never reaches the database. */
  function countLookups(): { count: () => number; restore: () => void } {
    const store = demo();
    const original = store.students.bySimCode;
    let n = 0;
    store.students.bySimCode = async (code) => { n += 1; return original.call(store.students, code); };
    return { count: () => n, restore: () => { store.students.bySimCode = original; } };
  }
  async function studentWithCode(status: 'approved' | 'pending' | 'rejected' | 'suspended' = 'approved'): Promise<{ s: SignedUp; student: Student }> {
    const s = await signUp();
    await approve(s.id);
    const student = await added(s.cookie, studentBody((await category('drone')).id));
    if (status === 'pending') {
      // there is no way back to pending through the routes: a fresh sign-up with a student written straight into the store
      const p = await signUp();
      return { s: p, student: await demo().students.insert(p.id, { category_id: student.category_id, first_name: 'Kid', last_name: 'Echo',
        date_of_birth: '2015-03-05', team_name: null, parent_phone: null }, new Date()) };
    }
    if (status !== 'approved') assert.equal((await setStatus(s.id, status)).status, 200);
    return { s, student };
  }

  test('no secret on the portal, or a weak one → 401 to every call, with no store call', async () => {
    const lookups = countLookups();
    try {
      const { student } = await studentWithCode();
      for (const value of [undefined, 'short-secret', 'ab'.repeat(20), `makex-${runtimeSimulatorSecret()}`]) {
        if (value === undefined) delete process.env.SIMULATOR_CHECK_SECRET;
        else process.env.SIMULATOR_CHECK_SECRET = value;
        const { value: res } = await quietly(() => check({ code: student.sim_code, game: 'fire-rescue' }, `Bearer ${value ?? ''}`));
        assert.equal(res.status, 401, String(value?.length));
        assert.deepEqual(await bodyOf(res), REFUSED);
      }
      assert.equal(lookups.count(), 0);
    } finally {
      lookups.restore();
    }
  });

  test('no header, a wrong secret, the secret without "Bearer " or with another case → 401, with no store call', async () => {
    const secret = runtimeSimulatorSecret();
    process.env.SIMULATOR_CHECK_SECRET = secret;
    const lookups = countLookups();
    try {
      const { student } = await studentWithCode();
      const body = { code: student.sim_code, game: 'fire-rescue' };
      for (const auth of [null, '', `Bearer ${runtimeSimulatorSecret()}`, secret, `bearer ${secret}`, `Bearer  ${secret}`, `Bearer ${secret.slice(0, -1)}`, `Bearer ${secret}x`]) {
        const res = await check(body, auth);
        assert.equal(res.status, 401, String(auth?.length));
        assert.deepEqual(await bodyOf(res), REFUSED);
      }
      assert.equal(lookups.count(), 0);
    } finally {
      lookups.restore();
    }
  });

  test('a good call without Origin → 200 { verdict: "ok" } and nothing else: no name, club, category or code', async () => {
    const secret = runtimeSimulatorSecret();
    process.env.SIMULATOR_CHECK_SECRET = secret;
    const { s, student } = await studentWithCode();
    const res = await check({ code: student.sim_code, game: 'fire-rescue' }, `Bearer ${secret}`);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.equal(text, '{"verdict":"ok"}');
    for (const leak of [student.first_name, student.last_name, student.sim_code, s.username, 'Drone', 'Cedar']) assert.equal(text.includes(leak), false, leak);
    assert.match(res.headers.get('cache-control') ?? '', /no-store/);
    // a browser's foreign Origin changes nothing: the secret is the guard, and no browser holds it
    assert.equal((await check({ code: student.sim_code, game: 'fire-rescue' }, `Bearer ${secret}`, { origin: 'https://www.makexlebanon.com' })).status, 200);
  });

  test('extra or missing key, a bad code, a bad game → 400; over 512 bytes → 413; not JSON → 415; broken JSON → 400', async () => {
    const secret = runtimeSimulatorSecret();
    process.env.SIMULATOR_CHECK_SECRET = secret;
    const lookups = countLookups();
    try {
      const auth = `Bearer ${secret}`;
      const bad: unknown[] = [
        { code: 'TESTAB23', game: 'fire-rescue', name: 'x' }, { code: 'TESTAB23' }, { game: 'fire-rescue' }, {},
        { code: 'testab23', game: 'fire-rescue' }, { code: 'FIRE-TEST-AB23', game: 'fire-rescue' }, { code: 'TESTAB2O', game: 'fire-rescue' },
        { code: 'TESTAB2', game: 'fire-rescue' }, { code: 12345678, game: 'fire-rescue' }, { code: 'TESTAB23', game: 'Fire Rescue' },
        { code: 'TESTAB23', game: 'f' }, { code: 'TESTAB23', game: 'x'.repeat(41) }, { code: 'TESTAB23', game: null }, [], 'null',
      ];
      for (const body of bad) {
        const res = await check(body, auth);
        assert.equal(res.status, 400, JSON.stringify(body));
      }
      assert.deepEqual(await bodyOf(await check({ code: 'TESTAB23', game: 'Fire Rescue' }, auth)), REFUSED);
      assert.equal((await check({ code: 'TESTAB23', game: 'fire-rescue', pad: 'x'.repeat(520) }, auth)).status, 413);
      assert.equal((await check({ code: 'TESTAB23', game: 'fire-rescue' }, auth, { 'content-type': 'text/plain' })).status, 415);
      assert.equal((await check('{"code":', auth)).status, 400);
      assert.equal(lookups.count(), 0);
    } finally {
      lookups.restore();
    }
  });

  test('unknown → "unknown"; pending, rejected and suspended → "paused"; approved → "ok"', async () => {
    const secret = runtimeSimulatorSecret();
    process.env.SIMULATOR_CHECK_SECRET = secret;
    const verdict = async (code: string) => bodyOf(await check({ code, game: 'fire-rescue' }, `Bearer ${secret}`));
    const approved = await studentWithCode('approved');
    const codes = new Set((await demo().students.list()).map((x) => x.sim_code));
    let unused = 'TESTAB23';
    for (let i = 0; codes.has(unused); i += 1) unused = `TESTAB${'23456789'[i % 8]}${'23456789'[(i >> 3) % 8]}`;
    assert.deepEqual(await verdict(unused), { verdict: 'unknown' });
    assert.deepEqual(await verdict(approved.student.sim_code), { verdict: 'ok' });
    for (const status of ['pending', 'rejected', 'suspended'] as const) {
      const { student } = await studentWithCode(status);
      assert.deepEqual(await verdict(student.sim_code), { verdict: 'paused' }, status);
    }
    // reactivated: good again
    const susp = await studentWithCode('suspended');
    await approve(susp.s.id);
    assert.deepEqual(await verdict(susp.student.sim_code), { verdict: 'ok' });
  });

  test('a use row only when the account agreed; one row per student, game and Beirut day; a removed student takes its rows', async () => {
    const secret = runtimeSimulatorSecret();
    process.env.SIMULATOR_CHECK_SECRET = secret;
    const { s, student } = await studentWithCode();
    const call = (game: string) => check({ code: student.sim_code, game }, `Bearer ${secret}`);
    assert.equal((await call('fire-rescue')).status, 200);
    assert.equal((await call('fire-rescue')).status, 200);
    assert.equal((await call('fire-fighter')).status, 200);
    const rows = demo().simUseRows();
    assert.deepEqual(rows.map((r) => r.game).sort(), ['fire-fighter', 'fire-rescue']);
    assert.ok(rows.every((r) => r.student_id === student.id && r.account_id === s.id && r.used_on === todayIn(new Date())));
    assert.deepEqual(Object.keys(rows[0]).sort(), ['account_id', 'game', 'student_id', 'used_on']);
    // an account without the agreement (signed up before the simulator sign-up): ok, and no row
    const other = await studentWithCode();
    const store = demo();
    const original = store.students.bySimCode;
    store.students.bySimCode = async (code) => {
      const owner = await original.call(store.students, code);
      return owner && { ...owner, account: { ...owner.account, sim_consent_at: null } };
    };
    try {
      assert.deepEqual(await bodyOf(await check({ code: other.student.sim_code, game: 'fire-rescue' }, `Bearer ${secret}`)), { verdict: 'ok' });
    } finally {
      store.students.bySimCode = original;
    }
    assert.equal(demo().simUseRows().filter((r) => r.student_id === other.student.id).length, 0);
    assert.equal((await removeStudent(s.cookie, student.id)).status, 200);
    assert.equal(demo().simUseRows().filter((r) => r.student_id === student.id).length, 0);
  });

  test('a failing use write still answers "ok", and the log line never holds the code', async () => {
    const secret = runtimeSimulatorSecret();
    process.env.SIMULATOR_CHECK_SECRET = secret;
    const { student } = await studentWithCode();
    const store = demo();
    const original = store.simUse.record;
    store.simUse.record = async () => { throw new Error('simulator use insert: connection lost'); };
    try {
      const { value: res, logged } = await quietly(() => check({ code: student.sim_code, game: 'fire-rescue' }, `Bearer ${secret}`));
      assert.equal(res.status, 200);
      assert.deepEqual(await bodyOf(res), { verdict: 'ok' });
      assert.deepEqual(logged, ['[registration] simulator use not recorded: simulator use insert: connection lost']);
      assert.ok(logged.every((line) => !line.includes(student.sim_code)));
    } finally {
      store.simUse.record = original;
    }
  });

  test('a store error on the lookup → 500 with the generic sentence (the site then lets the class play)', async () => {
    const secret = runtimeSimulatorSecret();
    process.env.SIMULATOR_CHECK_SECRET = secret;
    const store = demo();
    const original = store.students.bySimCode;
    store.students.bySimCode = async () => { throw new Error('simulator code lookup: timeout'); };
    try {
      const { value: res } = await quietly(() => check({ code: 'TESTAB23', game: 'fire-rescue' }, `Bearer ${secret}`));
      assert.equal(res.status, 500);
      assert.deepEqual(await bodyOf(res), { error: 'Something went wrong. Please try again.' });
    } finally {
      store.students.bySimCode = original;
    }
  });

  test('student add: a code clash is drawn again and never called "already registered"; four clashes → 500; a real duplicate is still 409', async () => {
    const s = await approvedSchool();
    const ff = await category('fire-fighter-8-9');
    const store = demo();
    const original = store.students.insert;
    let clashes = 2;
    let tries = 0;
    store.students.insert = async (...args) => {
      tries += 1;
      if (clashes > 0) {
        clashes -= 1;
        throw new DuplicateError('student insert: duplicate key value violates unique constraint "reg_students_sim_code"');
      }
      return original.apply(store.students, args);
    };
    try {
      const res = await addStudent(s.cookie, studentBody(ff.id));
      assert.equal(res.status, 201);
      assert.equal(tries, 3);
      clashes = 99;
      tries = 0;
      const { value: stuck, logged } = await quietly(() => addStudent(s.cookie, studentBody(ff.id, { first_name: 'Maya' })));
      assert.equal(stuck.status, 500);
      assert.equal(tries, 4, 'the first try and 3 more');
      assert.deepEqual(await bodyOf(stuck), { error: 'Something went wrong. Please try again.' });
      assert.ok(logged.every((line) => !/already registered/.test(line)));
    } finally {
      store.students.insert = original;
    }
    const dup = await addStudent(s.cookie, studentBody(ff.id, { first_name: 'ALI' }));
    assert.equal(dup.status, 409);
    assert.match(((await bodyOf(dup)) as { error: string }).error, /is already registered in Fire Fighter 8–9\.$/);
  });

  test('approval writes the fee date and returns it; approving again or reactivating keeps it; a failing write keeps the approval', async () => {
    const admin = await adminCookie();
    const a = await signUp();
    assert.equal((await demo().accounts.byId(a.id))?.sim_fee_stop_on, null, 'pending: no date');
    const res = await setStatus(a.id, 'approved', admin);
    assert.equal(res.status, 200);
    const expected = simFeeStopOn(todayIn(new Date()));
    assert.equal(((await bodyOf(res)) as { account: { sim_fee_stop_on: string } }).account.sim_fee_stop_on, expected);
    assert.equal((await demo().accounts.byId(a.id))?.sim_fee_stop_on, expected);
    assert.equal((await setStatus(a.id, 'suspended', admin)).status, 200);
    assert.equal((await demo().accounts.byId(a.id))?.sim_fee_stop_on, expected, 'suspending keeps it');
    // a date set earlier (say, an approval weeks ago) is never moved by a reactivation or a second approval
    const b = await signUp();
    await demo().accounts.startSimFee(b.id, '2027-01-04');
    const again = await setStatus(b.id, 'approved', admin);
    assert.equal(((await bodyOf(again)) as { account: { sim_fee_stop_on: string } }).account.sim_fee_stop_on, '2027-01-04');
    assert.equal((await setStatus(b.id, 'approved', admin)).status, 200);
    assert.equal((await demo().accounts.byId(b.id))?.sim_fee_stop_on, '2027-01-04');
    const rejected = await signUp();
    assert.equal((await setStatus(rejected.id, 'rejected', admin)).status, 200);
    assert.equal((await demo().accounts.byId(rejected.id))?.sim_fee_stop_on, null, 'a rejection writes no date');
    // the date write fails: the approval stands, and the log names no code
    const c = await signUp();
    const store = demo();
    const original = store.accounts.startSimFee;
    store.accounts.startSimFee = async () => { throw new Error('account simulator fee: timeout'); };
    try {
      const { value: ok, logged } = await quietly(() => setStatus(c.id, 'approved', admin));
      assert.equal(ok.status, 200);
      const body = (await bodyOf(ok)) as { account: { status: string; sim_fee_stop_on: string | null } };
      assert.equal(body.account.status, 'approved');
      assert.equal(body.account.sim_fee_stop_on, null);
      assert.deepEqual(logged, ['[registration] simulator fee date not written: account simulator fee: timeout']);
    } finally {
      store.accounts.startSimFee = original;
    }
    assert.equal((await demo().accounts.byId(c.id))?.status, 'approved');
  });

  test('a new sign-up agrees to the simulator use: sim_consent_at is the sign-up agreement time', async () => {
    const s = await signUp();
    const a = await demo().accounts.byId(s.id);
    assert.ok(a?.sim_consent_at);
    assert.equal(a?.sim_consent_at, a?.consent_at);
    assert.equal(a?.sim_fee_waived, false);
  });
});

// ---------------------------------------------------------------- 20

describe('20. payments received outside the portal: "Record a payment" (route 28) and "Remove" (route 29)', () => {
  const NOT_READY = 'The database is not ready for payments received outside the portal: run supabase/payments-recorded.sql in '
    + 'Supabase (see the README), then try again.';
  const RECORDED = { error: 'You recorded this payment: it counts as verified. If it was a mistake, remove it.' };
  const NOT_RECORDED = { error: 'Only a payment you recorded can be removed. Reject a payment that a school or club sent, with a note.' };
  const NOT_FOUND = { error: 'This payment was not found.' };
  const REMOVED = { error: 'This payment was removed in the Payments tab, so it was not recorded again. If they paid you, close this window '
    + 'and record it in a new one.' };
  const PAYMENT_KEYS = ['account_id', 'amount_cents', 'created_at', 'id', 'method', 'paid_on', 'receipt_type', 'reference', 'review_note',
    'reviewed_at', 'status'];

  test('an approved club: 201, verified from the start, no receipt; its fees, the overview and the simulator fee count it', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin, { org_type: 'club' });
    const before = await dashboard(s.cookie);
    assert.deepEqual([before.statement?.due_cents, before.statement?.access_cents, before.statement?.verified_cents], [2000, 2000, 0],
      'the simulator fee alone');
    const p = await recorded(admin, s.id);
    assert.deepEqual(Object.keys(p).sort(), PAYMENT_KEYS, 'never the receipt path');
    assert.deepEqual([p.account_id, p.method, p.amount_cents, p.paid_on, p.reference, p.receipt_type, p.status, p.review_note],
      [s.id, 'cash', 2000, todayIn(new Date()), 'Cash received at the training', null, 'verified', null]);
    assert.equal(p.reviewed_at, p.created_at, 'verified when recorded');
    assert.equal((await demo().payments.byId(p.id))?.receipt_path, null);
    const d = await dashboard(s.cookie);
    assert.deepEqual(d.payments, [p], 'the club sees it in Fees & payments');
    assert.deepEqual([d.statement?.verified_cents, d.statement?.pending_cents, d.statement?.balance_cents], [2000, 0, 0]);
    assert.equal(simFeeCovered(d.account, d.statement?.verified_cents ?? 0), true);
    const o = await overview(admin);
    assert.deepEqual(o.payments, [p]);
    assert.equal(o.schools.find((r) => r.account.id === s.id)?.statement.verified_cents, 2000);
    assert.equal(o.totals.verified_cents, 2000);
  });

  test('a suspended account can be recorded too; it adds up with the payments the club sent; USD 5 does not cover the fee', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    await sent(s.cookie); // USD 120.50, waiting for review
    assert.equal((await setStatus(s.id, 'suspended', admin)).status, 200);
    const p = await recorded(admin, s.id, { amount: '5', method: 'whish', reference: '' });
    assert.deepEqual([p.amount_cents, p.method, p.reference, p.status], [500, 'whish', '', 'verified']);
    const row = (await overview(admin)).schools.find((r) => r.account.id === s.id);
    assert.ok(row);
    assert.deepEqual([row.statement.verified_cents, row.statement.pending_cents], [500, 12050]);
    assert.equal(simFeeCovered(row.account, row.statement.verified_cents), false);
  });

  test('the account: unknown, malformed or missing → 400 on account_id; pending or rejected → 400; nothing is stored', async () => {
    const admin = await adminCookie();
    for (const account_id of [randomUUID(), 'not-a-uuid', '', 42, null, undefined, [randomUUID()], { id: randomUUID() }]) {
      const res = await recordPayment(admin, recordBody('', { account_id }));
      assert.equal(res.status, 400, JSON.stringify(account_id));
      assert.deepEqual(await bodyOf(res), { error: 'Choose the school or club.', field: 'account_id' });
    }
    const pending = await signUp();
    const rejected = await signUp();
    assert.equal((await setStatus(rejected.id, 'rejected', admin)).status, 200);
    for (const a of [pending, rejected]) {
      const res = await recordPayment(admin, recordBody(a.id));
      assert.equal(res.status, 400);
      // with field account_id: the window reloads, so the page behind shows the account's status (review finding)
      assert.deepEqual(await bodyOf(res), {
        error: 'Approve this school or club first: only an approved or suspended account has fees to pay.', field: 'account_id',
      });
    }
    assert.deepEqual(await demo().payments.list(), []);
  });

  test('field errors → 400 with the field, as on the payment form; every other key is ignored', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const AMOUNT = 'Enter the amount in numbers only, for example 120 or 120.50 (at most one million).';
    const PAID_ON = 'Enter the date of the payment (from 1 January 2026 to today).';
    const cases: [Record<string, unknown>, string, string][] = [
      [{ method: 'gold' }, 'method', 'Choose how you paid.'],
      [{ method: undefined }, 'method', 'Choose how you paid.'],
      [{ amount: '0' }, 'amount', AMOUNT],
      [{ amount: '-5' }, 'amount', AMOUNT],
      [{ amount: 'twenty' }, 'amount', AMOUNT],
      [{ amount: '1000000.01' }, 'amount', AMOUNT],
      [{ amount: undefined }, 'amount', AMOUNT],
      [{ paid_on: '2099-01-01' }, 'paid_on', PAID_ON],
      [{ paid_on: '2025-12-31' }, 'paid_on', PAID_ON],
      [{ paid_on: '' }, 'paid_on', PAID_ON],
      [{ reference: 'x'.repeat(101) }, 'reference', 'The reference can have at most 100 characters.'],
    ];
    for (const [over, field, error] of cases) {
      const res = await recordPayment(admin, recordBody(s.id, over));
      assert.equal(res.status, 400, JSON.stringify(over));
      assert.deepEqual(await bodyOf(res), { error, field });
    }
    assert.deepEqual(await demo().payments.list(), []);
    const planted = randomUUID();
    const p = await recorded(admin, s.id, { status: 'pending', receipt_path: `${s.id}/${planted}/${planted}.pdf`,
      receipt_type: 'application/pdf', review_note: 'planted', reviewed_at: null, created_at: '2026-01-01T00:00:00.000Z', amount_cents: 1 });
    assert.deepEqual([p.status, p.receipt_type, p.review_note, p.amount_cents], ['verified', null, null, 2000]);
    assert.notEqual(p.created_at, '2026-01-01T00:00:00.000Z');
    assert.equal((await demo().payments.byId(p.id))?.receipt_path, null);
  });

  test('the id from the window: pressed again after a lost answer → the payment already saved, once; the id of any other payment → 409', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const id = randomUUID();
    const first = await recorded(admin, s.id, { id });
    assert.equal(first.id, id, 'the id the window made');
    const again = await recorded(admin, s.id, { id, amount: '25', method: 'omt' }); // pressed again, even after a change
    assert.deepEqual(again, first, 'the payment already saved, not a second one');
    assert.deepEqual((await demo().payments.list()).map((p) => p.id), [id]);
    assert.equal((await dashboard(s.cookie)).statement?.verified_cents, 2000);
    // the id of another account's recorded payment, or of a payment that a club sent: 409, and nothing changes
    const other = await approvedSchool(admin);
    const theirs = await sent(s.cookie);
    for (const [accountId, clashId] of [[other.id, id], [s.id, theirs.id], [other.id, theirs.id]]) {
      const { value: res } = await quietly(() => recordPayment(admin, recordBody(accountId, { id: clashId })));
      assert.equal(res.status, 409, `${accountId === s.id ? 'same' : 'other'} account, ${clashId === id ? 'recorded' : 'sent'} payment`);
      assert.deepEqual(await bodyOf(res), { error: 'This record already exists.' });
    }
    assert.deepEqual((await demo().payments.list()).map((p) => p.id).sort(), [id, theirs.id].sort());
    assert.equal((await demo().payments.byId(theirs.id))?.status, 'pending');
    assert.equal((await demo().payments.byId(id))?.account_id, s.id);
    // an id that is not a UUID in lower case is ignored: a new one is made each time
    const made: string[] = [];
    for (const bad of ['not-a-uuid', id.toUpperCase(), ` ${id}`, 42, null, '']) {
      const p = await recorded(admin, other.id, { id: bad });
      assert.match(p.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, String(bad));
      made.push(p.id);
    }
    assert.equal(new Set([...made, id]).size, made.length + 1);
  });

  test('pressed again after the account was rejected meanwhile: the payment of the first press (201); any other id: 400 (third review, finding W1)', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const id = randomUUID();
    const first = await recorded(admin, s.id, { id });
    const theirs = await sent(s.cookie);
    const other = await approvedSchool(admin);
    const elsewhere = await recorded(admin, other.id);
    assert.equal((await setStatus(s.id, 'rejected', admin)).status, 200);
    const again = await recordPayment(admin, recordBody(s.id, { id, amount: '25' }));
    assert.equal(again.status, 201, 'the first press was saved: its payment, not a refusal');
    assert.deepEqual(await bodyOf(again), { payment: first });
    const STATUS = { error: 'Approve this school or club first: only an approved or suspended account has fees to pay.', field: 'account_id' };
    // a new id, no id, an id that is not a UUID, a payment the club sent, a payment of another club: refused, nothing stored
    for (const over of [{ id: randomUUID() }, {}, { id: 'not-a-uuid' }, { id: theirs.id }, { id: elsewhere.id }]) {
      const res = await recordPayment(admin, recordBody(s.id, over));
      assert.equal(res.status, 400, JSON.stringify(over));
      assert.deepEqual(await bodyOf(res), STATUS);
    }
    assert.deepEqual((await demo().payments.list()).map((p) => p.id).sort(), [id, theirs.id, elsewhere.id].sort());
  });

  test('pressed again while the saved payment cannot be read: 500 (the window says to press again), then the payment, once', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const id = randomUUID();
    const first = await recorded(admin, s.id, { id });
    const store = demo();
    const byId = store.payments.byId;
    store.payments.byId = async () => { throw new Error('read timed out'); };
    try {
      const { value: res, logged } = await quietly(() => recordPayment(admin, recordBody(s.id, { id })));
      assert.equal(res.status, 500);
      assert.deepEqual(await bodyOf(res), { error: 'Something went wrong. Please try again.' });
      assert.ok(logged.some((l) => l.includes('payment record: the payment could not be read after the insert failed')), logged.join('\n'));
      assert.equal(logged.some((l) => l.includes('read timed out')), false, 'the read error itself is not logged');
    } finally {
      store.payments.byId = byId;
    }
    assert.deepEqual(await recorded(admin, s.id, { id }), first);
    assert.deepEqual((await demo().payments.list()).map((p) => p.id), [id]);
  });

  test('a recorded payment has no receipt: both receipt links answer 404 with a sentence that says why', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const p = await recorded(admin, s.id);
    const org = await adminReceiptGET(getReq(`/api/registration/admin/payments/${p.id}/receipt`, { cookie: admin }), ctx(p.id));
    assert.equal(org.status, 404);
    assert.deepEqual(await bodyOf(org), { error: 'This payment has no receipt: you recorded it (paid outside the portal).' });
    const club = await openReceipt(s.cookie, p.id);
    assert.equal(club.status, 404);
    assert.deepEqual(await bodyOf(club), { error: 'This payment has no receipt: MakeX Lebanon recorded it (paid outside the portal).' });
    const other = await approvedSchool(admin);
    const theirs = await openReceipt(other.cookie, p.id);
    assert.equal(theirs.status, 404);
    assert.deepEqual(await bodyOf(theirs), NOT_FOUND, 'another club learns nothing more');
  });

  test('route 22 does not review it: verify or reject → 400 and it stays verified; a payment the club sent is reviewed as before', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const p = await recorded(admin, s.id);
    const stored = await demo().payments.byId(p.id);
    for (const body of [{ status: 'rejected', note: 'No receipt.' }, { status: 'verified', note: '' }]) {
      const res = await review(admin, p.id, body);
      assert.equal(res.status, 400, body.status);
      assert.deepEqual(await bodyOf(res), RECORDED);
    }
    assert.deepEqual(await demo().payments.byId(p.id), stored);
    const theirs = await sent(s.cookie);
    const res = await review(admin, theirs.id, { status: 'verified', note: '' });
    assert.equal(res.status, 200);
    assert.equal((await dashboard(s.cookie)).statement?.verified_cents, 2000 + 12050);
  });

  test('route 29 removes a recorded payment only: 200 and gone; a payment the club sent → 400 and kept; unknown → 404', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const p = await recorded(admin, s.id);
    const theirs = await sent(s.cookie);
    const kept = await removeRecorded(admin, theirs.id);
    assert.equal(kept.status, 400);
    assert.deepEqual(await bodyOf(kept), NOT_RECORDED);
    assert.equal((await demo().payments.byId(theirs.id))?.status, 'pending');
    assert.equal((await review(admin, theirs.id, { status: 'verified', note: '' })).status, 200);
    const verifiedKept = await removeRecorded(admin, theirs.id);
    assert.equal(verifiedKept.status, 400, 'verified or not, a payment the club sent is never removed');
    assert.deepEqual(await bodyOf(verifiedKept), NOT_RECORDED);
    const res = await removeRecorded(admin, p.id);
    assert.equal(res.status, 200);
    assert.deepEqual(await bodyOf(res), { ok: true });
    assert.equal(await demo().payments.byId(p.id), null);
    const d = await dashboard(s.cookie);
    assert.deepEqual(d.payments.map((x) => x.id), [theirs.id]);
    assert.equal(d.statement?.verified_cents, 12050);
    for (const id of [p.id, randomUUID(), 'not-a-uuid']) {
      const gone = await removeRecorded(admin, id);
      assert.equal(gone.status, 404, id);
      assert.deepEqual(await bodyOf(gone), NOT_FOUND);
    }
    // removed by another request between the read and the delete
    const q = await recorded(admin, s.id);
    const store = demo();
    const original = store.payments.removeRecorded;
    store.payments.removeRecorded = async () => false;
    try {
      const raced = await removeRecorded(admin, q.id);
      assert.equal(raced.status, 404);
      assert.deepEqual(await bodyOf(raced), NOT_FOUND);
    } finally {
      store.payments.removeRecorded = original;
    }
  });

  test('a removed payment is never recorded again: its id answers 410, also when the press reached the database during the removal (eighth review, W8-1)', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const id = randomUUID();
    const p = await recorded(admin, s.id, { id, amount: '25.00' });
    assert.equal(p.id, id);
    assert.equal((await removeRecorded(admin, id)).status, 200);
    // a press still on its way, or a window opened before the removal, sends that id again
    for (const amount of ['20.00', '25.00']) {
      const again = await recordPayment(admin, recordBody(s.id, { id, amount }));
      assert.equal(again.status, 410, amount);
      assert.deepEqual(await bodyOf(again), REMOVED);
    }
    assert.deepEqual(await demo().payments.list(), []);
    // route 29 ran between the check of this press and its insert: the insert came after the delete
    const q = await recorded(admin, s.id, { amount: '25.00' });
    const store = demo();
    const { removed, record } = store.payments;
    const looked: boolean[] = [];
    store.payments.removed = async (x) => {
      const answer = looked.length === 0 ? false : await removed.call(store.payments, x);
      looked.push(answer);
      return answer;
    };
    store.payments.record = async (row, now) => {
      assert.equal(await store.payments.removeRecorded(row.id), true, 'route 29 removes the first press');
      return record.call(store.payments, row, now);
    };
    try {
      const raced = await recordPayment(admin, recordBody(s.id, { id: q.id, amount: '20.00' }));
      assert.equal(raced.status, 410);
      assert.deepEqual(await bodyOf(raced), REMOVED);
    } finally {
      store.payments.removed = removed;
      store.payments.record = record;
    }
    assert.deepEqual(looked, [false, true], 'looked before and after the insert');
    assert.deepEqual(await demo().payments.list(), [], 'not brought back');
    assert.equal(await demo().payments.removed(q.id), true);
    // a new id is recorded as usual, and the club's fees count it once
    const fresh = await recorded(admin, s.id, { amount: '20.00' });
    assert.deepEqual((await demo().payments.list()).map((x) => x.id), [fresh.id]);
    assert.equal((await dashboard(s.cookie)).statement?.verified_cents, 2000);
  });

  test('a press that brought a removed payment back and then failed (500) does not keep it: the next press removes it (ninth review, S9-1)', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const store = demo();
    const { removed, record, byId } = store.payments;
    // the press passed its first look before route 29 kept the id and deleted the row; its insert came after the delete
    const racing = () => {
      let looked = 0;
      store.payments.removed = async (x) => (looked++ === 0 ? false : removed.call(store.payments, x));
      store.payments.record = async (row, now) => {
        assert.equal(await store.payments.removeRecorded(row.id), true, 'route 29 removes the first press');
        return record.call(store.payments, row, now);
      };
    };
    const variants: [string, () => void][] = [
      ['its second look fails', () => {
        racing();
        const second = store.payments.removed;
        let calls = 0;
        store.payments.removed = async (x) => {
          if (calls++ === 1) throw new Error('payment removed: timeout');
          return second.call(store.payments, x);
        };
      }],
      ['its answer is lost and the row cannot be read', () => {
        racing();
        const inserting = store.payments.record;
        store.payments.record = async (row, now) => {
          await inserting.call(store.payments, row, now);
          throw new Error('payment record: timeout');
        };
        store.payments.byId = async () => { throw new Error('payment byId: timeout'); };
      }],
    ];
    for (const [what, fail] of variants) {
      const q = await recorded(admin, s.id, { amount: '25.00' });
      fail();
      try {
        const { value: failed } = await quietly(() => recordPayment(admin, recordBody(s.id, { id: q.id, amount: '25.00' })));
        assert.equal(failed.status, 500, what);
      } finally {
        store.payments.removed = removed;
        store.payments.record = record;
        store.payments.byId = byId;
      }
      assert.deepEqual((await demo().payments.list()).map((x) => x.id), [q.id], `${what}: the row came back`);
      assert.equal(await demo().payments.removed(q.id), true, what);
      // the window says to press again: that press answers 410 and removes the row
      const again = await recordPayment(admin, recordBody(s.id, { id: q.id, amount: '25.00' }));
      assert.equal(again.status, 410, what);
      assert.deepEqual(await bodyOf(again), REMOVED);
      assert.deepEqual(await demo().payments.list(), [], `${what}: not kept`);
      assert.equal((await dashboard(s.cookie)).statement?.verified_cents ?? 0, 0, what);
    }
    // a removed id with no row left: 410, nothing else changes
    const gone = await recorded(admin, s.id, { amount: '20.00' });
    assert.equal((await removeRecorded(admin, gone.id)).status, 200);
    const kept = await recorded(admin, s.id, { amount: '30.00' });
    assert.equal((await recordPayment(admin, recordBody(s.id, { id: gone.id }))).status, 410);
    assert.deepEqual((await demo().payments.list()).map((x) => x.id), [kept.id]);
  });

  test('a removed payment that a failed press brought back is removed again by the next page that lists it, with no press after (tenth review, S10-1)', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const store = demo();
    const { removed, record, removedAmong } = store.payments;
    const asked: string[][] = [];
    store.payments.removedAmong = async (ids) => {
      asked.push(ids);
      return removedAmong.call(store.payments, ids);
    };
    try {
      const theirs = await sent(s.cookie);
      await overview(admin);
      await dashboard(s.cookie);
      assert.deepEqual(asked, [], 'no recorded payment: nothing to read');
      for (const page of ['the organiser', 'the club'] as const) {
        const q = await recorded(admin, s.id, { amount: '25.00' });
        // the press passed its first look before route 29 kept the id and deleted the row, inserted it again, and its
        // second look failed (500): the window reloads the page, and the organiser closes it, so no press sends this id again
        let looked = 0;
        store.payments.removed = async (x) => {
          if (looked++ === 0) return false;
          throw new Error('payment removed: timeout');
        };
        store.payments.record = async (row, now) => {
          assert.equal(await store.payments.removeRecorded(row.id), true, 'route 29 removes the first press');
          return record.call(store.payments, row, now);
        };
        try {
          const { value: failed } = await quietly(() => recordPayment(admin, recordBody(s.id, { id: q.id, amount: '25.00' })));
          assert.equal(failed.status, 500, page);
        } finally {
          store.payments.removed = removed;
          store.payments.record = record;
        }
        assert.deepEqual((await demo().payments.list()).map((x) => x.id).sort(), [q.id, theirs.id].sort(), `${page}: the row came back`);
        asked.length = 0;
        if (page === 'the organiser') {
          const o = await overview(admin);
          assert.deepEqual(o.payments.map((x) => x.id), [theirs.id], 'not listed');
          assert.equal(o.schools.find((r) => r.account.id === s.id)?.statement.verified_cents, 0, 'not counted');
          assert.equal(o.totals.verified_cents, 0);
        } else {
          const d = await dashboard(s.cookie);
          assert.deepEqual(d.payments.map((x) => x.id), [theirs.id], 'not listed');
          assert.deepEqual([d.statement?.verified_cents, d.statement?.pending_cents], [0, 12050], 'not counted');
        }
        assert.deepEqual(asked, [[q.id]], 'one read, of the recorded payments only');
        assert.deepEqual((await demo().payments.list()).map((x) => x.id), [theirs.id], `${page}: removed again`);
        assert.equal(await demo().payments.removed(q.id), true, `${page}: still kept`);
        assert.equal((await recordPayment(admin, recordBody(s.id, { id: q.id, amount: '25.00' }))).status, 410, `${page}: never again`);
      }
      // a payment recorded as usual stays listed and counted
      const fresh = await recorded(admin, s.id, { amount: '20.00' });
      const o = await overview(admin);
      assert.deepEqual(o.payments.map((x) => x.id).sort(), [fresh.id, theirs.id].sort());
      assert.equal(o.totals.verified_cents, 2000);
      assert.equal((await dashboard(s.cookie)).statement?.verified_cents, 2000);
    } finally {
      store.payments.removedAmong = removedAmong;
    }
  });

  test('a record that was saved but whose answer was lost → 201 once; one that was not saved → 500 and nothing stored', async () => {
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    const store = demo();
    const original = store.payments.record;
    store.payments.record = async (...args: Parameters<typeof original>) => {
      await original.apply(store.payments, args);
      throw new Error('payment record: timeout');
    };
    try {
      const res = await recordPayment(admin, recordBody(s.id));
      assert.equal(res.status, 201);
      const p = ((await res.json()) as { payment: Payment }).payment;
      assert.deepEqual(Object.keys(p).sort(), PAYMENT_KEYS);
      assert.deepEqual(await demo().payments.list(), [p]);
      store.payments.record = async () => { throw new Error('payment record: timeout'); };
      const { value: lost, logged } = await quietly(() => recordPayment(admin, recordBody(s.id)));
      assert.equal(lost.status, 500);
      assert.deepEqual(await bodyOf(lost), { error: 'Something went wrong. Please try again.' });
      assert.deepEqual(logged, ['[registration] payment record: timeout']);
    } finally {
      store.payments.record = original;
    }
    assert.equal((await demo().payments.list()).length, 1);
  });

  test('before supabase/payments-recorded.sql: 503 with the file to run and nothing stored; the rest works as before', async () => {
    resetDemoStore({ recordedPayments: false });
    const admin = await adminCookie();
    const s = await approvedSchool(admin);
    for (const over of [{}, { id: randomUUID() }]) { // with the id of the window: the table of removed payments is missing too
      const { value: res, logged } = await quietly(() => recordPayment(admin, recordBody(s.id, over)));
      assert.equal(res.status, 503);
      assert.deepEqual(await bodyOf(res), { error: NOT_READY });
      assert.deepEqual(logged, [`[registration] ${NOT_READY}`]);
    }
    assert.deepEqual(await demo().payments.list(), []);
    const theirs = await sent(s.cookie);
    assert.equal((await review(admin, theirs.id, { status: 'verified', note: '' })).status, 200);
    const kept = await removeRecorded(admin, theirs.id);
    assert.equal(kept.status, 400);
    assert.deepEqual(await bodyOf(kept), NOT_RECORDED);
    assert.equal((await dashboard(s.cookie)).statement?.verified_cents, 12050);
    assert.equal((await overview(admin)).totals.verified_cents, 12050);
  });
});
