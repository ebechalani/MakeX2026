// supabaseStore against a fake fetch: supabase-js builds the real REST and Storage requests, the fake records them and
// answers like PostgREST / Storage would. Nothing leaves the process.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { DuplicateError, NotSetUpError } from '@/lib/registration/server/errors';
import { supabaseStore } from '@/lib/registration/server/supabase-store';

type Call = { method: string; path: string; query: string; params: URLSearchParams; headers: Headers; body: unknown };
type Responder = (c: Call) => Response | undefined;

const BASE = 'https://proj.supabase.co';
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });

function fake(respond: Responder = () => undefined) {
  const calls: Call[] = [];
  const fakeFetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    let body: unknown;
    if (typeof init.body === 'string') {
      try { body = JSON.parse(init.body); } catch { body = init.body; }
    } else if (init.body instanceof Uint8Array) body = Buffer.from(init.body);
    const call: Call = { method: (init.method ?? 'GET').toUpperCase(), path: url.pathname, query: decodeURIComponent(url.search),
      params: url.searchParams, headers: new Headers(init.headers), body };
    calls.push(call);
    return respond(call) ?? new Response(null, { status: 204 });
  };
  const db = createClient(BASE, 'service-role-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fakeFetch },
  });
  return { store: supabaseStore(db), calls };
}

const ACC = randomUUID();
const OTHER = randomUUID();
const CAT = randomUUID();
const accountJson = (p: Record<string, unknown> = {}) => ({ id: ACC, username: 'demo-school', org_name: 'Demo School', org_type: 'school',
  contact_name: 'Sam Coach', phone: '+9613123456', email: 'coach@example.org', consent_at: '2026-12-02T10:00:00+00:00', status: 'pending',
  status_changed_at: null, created_at: '2026-12-02T10:00:00+00:00', sim_fee_stop_on: null, sim_fee_waived: false, sim_consent_at: null, ...p });
const studentJson = (i: number) => ({ id: randomUUID(), account_id: ACC, category_id: CAT, first_name: `Student${i}`, last_name: 'Test',
  date_of_birth: '2018-03-05', team_name: null, parent_phone: null, created_at: '2026-12-02T10:00:00+00:00',
  updated_at: '2026-12-02T10:00:00+00:00', sim_code: 'TESTAB23' });
const paymentJson = (p: Record<string, unknown> = {}) => ({ id: randomUUID(), account_id: ACC, method: 'omt', amount_cents: 12050,
  paid_on: '2026-12-01', reference: 'OMT-1', receipt_type: 'application/pdf', status: 'pending', review_note: null, reviewed_at: null,
  created_at: '2026-12-02T10:00:00+00:00', ...p });
const categoryJson = { id: CAT, code: 'drone', name: 'Drone', min_age: null, max_age: null, price_cents: 5000, active: true, sort_order: 100 };
const settingsJson = { registration_open: true, closing_date: null, reference_date: '2027-01-01', currency: 'USD', allow_multi_category: true,
  bank_details: '', omt_details: '', whish_details: '', contact_details: 'WhatsApp', updated_at: '2026-12-02T10:00:00+00:00' };
const NOW = new Date('2026-12-02T10:00:00.000Z');
const ISO = NOW.toISOString();
const keys = (v: unknown) => Object.keys(v as object).sort();
const FIELDS = { category_id: CAT, first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05', team_name: null, parent_phone: null };

describe('supabase store: the verified REST and Storage calls', () => {
  test('attempts, session lookup with the embed, upload as raw bytes, sign, remove', async () => {
    const path = `${ACC}/${randomUUID()}/${randomUUID()}.pdf`;
    const { store, calls } = fake((c) => {
      if (c.path === '/rest/v1/reg_login_attempts' && c.method === 'POST') return json([{ id: 'a1' }, { id: 'a2' }], 201);
      if (c.path === '/rest/v1/reg_login_attempts' && c.method === 'GET') return json([{ key_hash: 'k1', created_at: '2026-12-02T10:00:00+00:00' }]);
      if (c.path === '/rest/v1/reg_sessions' && c.method === 'GET') {
        return json([{ token_hash: 'h', kind: 'school', account_id: ACC, expires_at: '2026-12-09T00:00:00+00:00', account: accountJson({ status: 'approved' }) }]);
      }
      if (c.path.startsWith('/storage/v1/object/sign/')) return json({ signedURL: `/object/sign/registration-receipts/${path}?token=T` });
      if (c.path === '/storage/v1/object/registration-receipts' && c.method === 'DELETE') return json([]);
      if (c.path.startsWith('/storage/v1/object/')) return json({ Id: 'x', Key: `registration-receipts/${path}` });
      return undefined;
    });

    assert.deepEqual(await store.attempts.record([{ scope: 'account', key_hash: 'k1' }, { scope: 'ip', key_hash: 'k2' }]), ['a1', 'a2']);
    assert.deepEqual(await store.attempts.since(['k1', 'k2'], new Date('2026-12-02T09:45:00Z')),
      [{ key_hash: 'k1', created_at: '2026-12-02T10:00:00+00:00' }]);
    await store.attempts.remove(['a1', 'a2']);
    await store.attempts.clearKey('k1');
    await store.attempts.purge(new Date('2026-12-01T10:00:00Z'));
    const session = await store.sessions.find('h', 'school', NOW);
    assert.equal(session?.account?.status, 'approved');
    assert.equal(session?.account && 'password_hash' in session.account, false);
    const bytes = Buffer.from('%PDF-1.7 receipt');
    await store.receipts.put(path, bytes, 'application/pdf');
    assert.equal(await store.receipts.link(path, 120), `${BASE}/storage/v1/object/sign/registration-receipts/${path}?token=T`);
    await store.receipts.remove([path]);
    await store.receipts.remove([]);

    const lines = calls.map((c) => `${c.method} ${c.path}${c.query}`);
    assert.deepEqual(lines, [
      'POST /rest/v1/reg_login_attempts?columns="scope","key_hash"&select=id',
      'GET /rest/v1/reg_login_attempts?select=key_hash,created_at&key_hash=in.(k1,k2)&created_at=gte.2026-12-02T09:45:00.000Z'
        + '&order=created_at.asc,id.asc&offset=0&limit=1000',
      'DELETE /rest/v1/reg_login_attempts?id=in.(a1,a2)',
      'DELETE /rest/v1/reg_login_attempts?key_hash=eq.k1',
      'DELETE /rest/v1/reg_login_attempts?created_at=lt.2026-12-01T10:00:00.000Z',
      'GET /rest/v1/reg_sessions?select=token_hash,kind,account_id,expires_at,account:reg_accounts(id,username,org_name,org_type,'
        // Simulator sign-up: the school's session reads the three simulator columns too (on purpose, design 3.2).
        + 'contact_name,phone,email,consent_at,status,status_changed_at,created_at,sim_fee_stop_on,sim_fee_waived,sim_consent_at)'
        + '&token_hash=eq.h&kind=eq.school'
        + `&expires_at=gt.${ISO}`,
      `POST /storage/v1/object/registration-receipts/${path}`,
      `POST /storage/v1/object/sign/registration-receipts/${path}`,
      'DELETE /storage/v1/object/registration-receipts',
    ]);
    assert.deepEqual(calls[0].body, [{ scope: 'account', key_hash: 'k1' }, { scope: 'ip', key_hash: 'k2' }]);
    assert.match(calls[0].headers.get('prefer') ?? '', /return=representation/);
    const upload = calls[6];
    assert.equal(upload.headers.get('content-type'), 'application/pdf');
    assert.equal(upload.headers.get('x-upsert'), 'false');
    assert.equal(upload.headers.get('cache-control'), 'max-age=60');
    assert.ok(Buffer.isBuffer(upload.body) && upload.body.equals(bytes), 'raw bytes, not multipart');
    assert.deepEqual(calls[7].body, { expiresIn: 120 });
    assert.deepEqual(calls[8].body, { prefixes: [path] });
    assert.ok(calls.every((c) => c.headers.get('authorization') === 'Bearer service-role-key'));
  });
});

describe('supabase store: columns read', () => {
  test('accounts.list, accounts.byId and payments.list never select password_hash or receipt_path', async () => {
    const { store, calls } = fake((c) => {
      if (c.path === '/rest/v1/reg_accounts') return json([accountJson()]);
      if (c.path === '/rest/v1/reg_payments') return json([paymentJson()]);
      return undefined;
    });
    const list = await store.accounts.list();
    const one = await store.accounts.byId(ACC);
    const payments = await store.payments.list({ accountId: ACC });
    assert.equal(list.length, 1);
    assert.equal(one?.id, ACC);
    assert.equal(payments.length, 1);
    assert.equal(calls.length, 3);
    for (const c of calls) {
      const select = c.params.get('select') ?? '';
      assert.ok(select.length > 0);
      assert.equal(select.includes('password_hash'), false, select);
      assert.equal(select.includes('receipt_path'), false, select);
    }
    assert.equal(calls[0].params.get('order'), 'org_name.asc,id.asc');
    assert.equal(calls[2].params.get('account_id'), `eq.${ACC}`);
    assert.equal(calls[2].params.get('order'), 'created_at.desc,id.desc');
  });
  test('rows are rebuilt field by field: an extra column never comes through', async () => {
    const { store } = fake((c) => (c.path === '/rest/v1/reg_accounts' ? json([{ ...accountJson(), password_hash: 'scrypt$leak', extra: 1 }]) : undefined));
    const [a] = await store.accounts.list();
    assert.deepEqual(keys(a), ['consent_at', 'contact_name', 'created_at', 'email', 'id', 'org_name', 'org_type', 'phone', 'sim_consent_at',
      'sim_fee_stop_on', 'sim_fee_waived', 'status', 'status_changed_at', 'username']);
  });
  test('only byUsername selects the hash, and only payments.byId the receipt path', async () => {
    const { store, calls } = fake((c) => {
      if (c.path === '/rest/v1/reg_accounts') return json([{ ...accountJson(), password_hash: 'scrypt$x' }]);
      if (c.path === '/rest/v1/reg_payments') return json([{ ...paymentJson(), receipt_path: 'a/b/c.pdf' }]);
      return undefined;
    });
    assert.equal((await store.accounts.byUsername('demo-school'))?.password_hash, 'scrypt$x');
    assert.equal((await store.payments.byId(ACC))?.receipt_path, 'a/b/c.pdf');
    assert.match(calls[0].params.get('select') ?? '', /,password_hash$/);
    assert.equal(calls[0].params.get('username'), 'eq.demo-school');
    assert.match(calls[1].params.get('select') ?? '', /,receipt_path$/);
  });
  test('malformed ids and usernames are never sent', async () => {
    const { store, calls } = fake();
    assert.equal(await store.accounts.byId('abc'), null);
    assert.equal(await store.accounts.byUsername('Bad Name'), null);
    assert.equal(await store.students.byId('1 or 1=1'), null);
    assert.equal(await store.students.remove('abc'), false);
    assert.equal(await store.payments.review('abc', 'verified', null, NOW), null);
    assert.equal(await store.categories.update('abc', { name: 'X', min_age: null, max_age: null, price_cents: null, active: true, sort_order: 1 }, NOW), null);
    await assert.rejects(store.students.list({ accountId: 'abc' }), /accountId must be a UUID/);
    await assert.rejects(store.payments.list({ accountId: undefined as never }), /accountId must be a UUID/);
    assert.equal(calls.length, 0);
  });
});

describe('supabase store: columns written (D17)', () => {
  const echo: Responder = (c) => {
    if (c.method === 'GET') return undefined;
    const row = Array.isArray(c.body) ? c.body[0] : c.body;
    if (c.path === '/rest/v1/reg_accounts') return json(c.method === 'POST' ? accountJson() : [accountJson()], c.method === 'POST' ? 201 : 200);
    if (c.path === '/rest/v1/reg_students') return json(c.method === 'POST' ? studentJson(1) : [studentJson(1)], c.method === 'POST' ? 201 : 200);
    if (c.path === '/rest/v1/reg_payments') return json(c.method === 'POST' ? paymentJson() : [paymentJson()], c.method === 'POST' ? 201 : 200);
    if (c.path === '/rest/v1/reg_categories') return json([categoryJson]);
    if (c.path === '/rest/v1/reg_settings') return json([settingsJson]);
    return row === undefined ? undefined : json([], 201);
  };

  test('accounts.insert, also with extra keys', async () => {
    const { store, calls } = fake(echo);
    const row = { username: 'demo-school', password_hash: 'scrypt$x', org_name: 'Demo School', org_type: 'school' as const,
      contact_name: 'Sam Coach', phone: '+9613123456', email: 'coach@example.org', consent_at: ISO };
    await store.accounts.insert(row, NOW);
    await store.accounts.insert({ ...row, id: OTHER, status: 'approved', status_changed_at: ISO, extra: 1 } as never, NOW);
    for (const c of calls) {
      // Simulator sign-up: a new sign-up agrees to the simulator use too, so the store writes sim_consent_at (design 3.3).
      assert.deepEqual(keys(c.body), ['consent_at', 'contact_name', 'created_at', 'email', 'org_name', 'org_type', 'password_hash', 'phone',
        'sim_consent_at', 'updated_at', 'username']);
      assert.equal((c.body as { created_at: string }).created_at, ISO);
      assert.equal((c.body as { sim_consent_at: string }).sim_consent_at, ISO, 'the agreement time is the sign-up agreement time');
    }
    assert.equal(calls[0].headers.get('accept'), 'application/vnd.pgrst.object+json');
  });
  test('students.insert and students.update, also with extra keys; the account never changes on update', async () => {
    const { store, calls } = fake(echo);
    await store.students.insert(ACC, FIELDS, NOW);
    await store.students.insert(ACC, { ...FIELDS, account_id: OTHER, id: OTHER, created_at: '2000-01-01' } as never, NOW);
    await store.students.update(OTHER, FIELDS, NOW);
    await store.students.update(OTHER, { ...FIELDS, account_id: OTHER, id: ACC } as never, NOW);
    const insertKeys = ['account_id', 'category_id', 'created_at', 'date_of_birth', 'first_name', 'last_name', 'parent_phone', 'team_name', 'updated_at'];
    const updateKeys = ['category_id', 'date_of_birth', 'first_name', 'last_name', 'parent_phone', 'team_name', 'updated_at'];
    assert.deepEqual(keys(calls[0].body), insertKeys);
    assert.deepEqual(keys(calls[1].body), insertKeys);
    assert.equal((calls[1].body as { account_id: string }).account_id, ACC);
    assert.equal((calls[1].body as { created_at: string }).created_at, ISO);
    assert.deepEqual(keys(calls[2].body), updateKeys);
    assert.deepEqual(keys(calls[3].body), updateKeys);
    assert.equal(calls[3].params.get('id'), `eq.${OTHER}`);
  });
  test('payments.insert and review, also with extra keys', async () => {
    const { store, calls } = fake(echo);
    const id = randomUUID();
    const row = { id, account_id: ACC, method: 'omt' as const, amount_cents: 12050, paid_on: '2026-12-01', reference: 'OMT-1',
      receipt_path: `${ACC}/${id}/${randomUUID()}.pdf`, receipt_type: 'application/pdf' as const };
    await store.payments.insert(row, NOW);
    await store.payments.insert({ ...row, status: 'verified', review_note: 'x', reviewed_at: ISO } as never, NOW);
    await store.payments.review(id, 'rejected', 'Wrong amount', NOW);
    const insertKeys = ['account_id', 'amount_cents', 'created_at', 'id', 'method', 'paid_on', 'receipt_path', 'receipt_type', 'reference'];
    assert.deepEqual(keys(calls[0].body), insertKeys);
    assert.deepEqual(keys(calls[1].body), insertKeys);
    assert.deepEqual(calls[2].body, { status: 'rejected', review_note: 'Wrong amount', reviewed_at: ISO });
  });
  test('categories.update, also with extra keys', async () => {
    const { store, calls } = fake(echo);
    const patch = { name: 'Drone', min_age: null, max_age: null, price_cents: 5000, active: true, sort_order: 100 };
    await store.categories.update(CAT, patch, NOW);
    await store.categories.update(CAT, { ...patch, code: 'x', id: OTHER } as never, NOW);
    for (const c of calls) {
      assert.deepEqual(keys(c.body), ['active', 'max_age', 'min_age', 'name', 'price_cents', 'sort_order', 'updated_at']);
      assert.equal(c.params.get('id'), `eq.${CAT}`);
    }
  });
  test('the other writes name their columns too', async () => {
    const { store, calls } = fake(echo);
    await store.accounts.setStatus(ACC, 'approved', NOW);
    await store.accounts.setPasswordHash(ACC, 'scrypt$new', NOW);
    await store.sessions.insert({ token_hash: 'a'.repeat(64), kind: 'school', account_id: ACC, expires_at: ISO, extra: 1 } as never);
    await store.settings.update({ ...settingsJson, id: 9, updated_at: '2000-01-01' } as never, NOW);
    assert.deepEqual(calls[0].body, { status: 'approved', status_changed_at: ISO, updated_at: ISO });
    assert.deepEqual(calls[1].body, { password_hash: 'scrypt$new', updated_at: ISO });
    assert.deepEqual(keys(calls[2].body), ['account_id', 'created_at', 'expires_at', 'kind', 'token_hash']);
    assert.deepEqual(keys(calls[3].body), ['allow_multi_category', 'bank_details', 'closing_date', 'contact_details', 'currency',
      'omt_details', 'reference_date', 'registration_open', 'updated_at', 'whish_details']);
    assert.equal((calls[3].body as { updated_at: string }).updated_at, ISO);
    assert.equal(calls[3].params.get('id'), 'eq.1');
  });
});

describe('supabase store: simulator calls (simulator sign-up, step 1)', () => {
  test('startSimFee writes only an empty date and reads the account back', async () => {
    const { store, calls } = fake((c) => (c.path === '/rest/v1/reg_accounts'
      ? json(accountJson({ status: 'approved', sim_fee_stop_on: '2026-12-19' })) : undefined));
    const a = await store.accounts.startSimFee(ACC, '2026-12-19');
    assert.equal(a?.sim_fee_stop_on, '2026-12-19');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'PATCH');
    assert.deepEqual(calls[0].body, { sim_fee_stop_on: '2026-12-19' });
    assert.equal(calls[0].params.get('id'), `eq.${ACC}`);
    assert.equal(calls[0].params.get('sim_fee_stop_on'), 'is.null');
    assert.equal(calls[0].params.get('select'), 'id,username,org_name,org_type,contact_name,phone,email,consent_at,status,status_changed_at,'
      + 'created_at,sim_fee_stop_on,sim_fee_waived,sim_consent_at');
    assert.equal(await store.accounts.startSimFee('abc', '2026-12-19'), null);
    assert.equal(calls.length, 1, 'a malformed id is never sent');
  });
  test('startSimFee: no row matched (the date was set already) gives null', async () => {
    const { store } = fake((c) => (c.path === '/rest/v1/reg_accounts' ? json([]) : undefined));
    assert.equal(await store.accounts.startSimFee(ACC, '2026-12-19'), null);
  });
  test('bySimCode asks for exactly the owner columns and the account fields; a malformed code is never sent', async () => {
    const id = randomUUID();
    const { store, calls } = fake((c) => (c.path === '/rest/v1/reg_students' ? json({ id, account_id: ACC, first_name: 'Leak',
      account: { status: 'approved', status_changed_at: '2026-12-02T10:00:00+00:00', created_at: '2026-12-01T10:00:00+00:00',
        sim_fee_stop_on: '2026-12-19', sim_fee_waived: false, sim_consent_at: '2026-12-01T10:00:00+00:00', org_name: 'Leak' } }) : undefined));
    const owner = await store.students.bySimCode('TESTAB23');
    assert.deepEqual(owner, { id, account_id: ACC, account: { status: 'approved', status_changed_at: '2026-12-02T10:00:00+00:00',
      created_at: '2026-12-01T10:00:00+00:00', sim_fee_stop_on: '2026-12-19', sim_fee_waived: false, sim_consent_at: '2026-12-01T10:00:00+00:00' } });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].params.get('select'), 'id,account_id,account:reg_accounts(status,status_changed_at,created_at,sim_fee_stop_on,'
      + 'sim_fee_waived,sim_consent_at)');
    assert.equal(calls[0].params.get('sim_code'), 'eq.TESTAB23');
    for (const bad of ['', 'testab23', 'TESTAB2', 'TESTAB234', 'TESTAB2O', 'TEST-B23', "' or 1=1"]) {
      assert.equal(await store.students.bySimCode(bad), null, bad);
    }
    assert.equal(calls.length, 1, 'no request for a malformed code');
  });
  test('bySimCode: no student with the code gives null', async () => {
    const { store } = fake((c) => (c.path === '/rest/v1/reg_students' ? json(null) : undefined));
    assert.equal(await store.students.bySimCode('TESTAB23'), null);
  });
  test('simUse.record is one upsert that ignores a row already there (one row per student, game and day)', async () => {
    const { store, calls } = fake();
    const sid = randomUUID();
    await store.simUse.record({ student_id: sid, account_id: ACC, game: 'fire-rescue', used_on: '2026-12-10', extra: 1 } as never);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].path, '/rest/v1/reg_sim_use');
    assert.equal(calls[0].params.get('on_conflict'), 'student_id,game,used_on');
    assert.match(calls[0].headers.get('prefer') ?? '', /resolution=ignore-duplicates/);
    assert.deepEqual(calls[0].body, { student_id: sid, account_id: ACC, game: 'fire-rescue', used_on: '2026-12-10' });
  });
  test('a failing use write throws (the route answers ok anyway)', async () => {
    const { store } = fake((c) => (c.path === '/rest/v1/reg_sim_use' ? json({ code: '23503', message: 'fk' }, 409) : undefined));
    await assert.rejects(store.simUse.record({ student_id: randomUUID(), account_id: ACC, game: 'fire-rescue', used_on: '2026-12-10' }));
  });
});

/**
 * One page as PostgREST answers it: the rows from `offset`, at most `maxRows` (the project's API "Max rows" setting), and,
 * when `withCount`, the exact count in Content-Range (asked with Prefer: count=exact).
 */
function page(all: unknown[], c: Call, maxRows = 1000, withCount = true): Response {
  const offset = Number(c.params.get('offset') ?? 0);
  const rows = all.slice(offset, offset + Math.min(Number(c.params.get('limit') ?? maxRows), maxRows));
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (withCount) headers['content-range'] = `${rows.length ? `${offset}-${offset + rows.length - 1}` : '*'}/${all.length}`;
  return new Response(JSON.stringify(rows), { status: 200, headers });
}

describe('supabase store: pagination', () => {
  test('students.list asks for 0-999, then 1000-1999 when the first page holds 1000 rows', async () => {
    const all = Array.from({ length: 1003 }, (_, i) => studentJson(i));
    const { store, calls } = fake((c) => (c.path === '/rest/v1/reg_students' ? page(all, c) : undefined));
    const list = await store.students.list({ accountId: ACC });
    assert.equal(list.length, 1003);
    assert.deepEqual(calls.map((c) => [c.params.get('offset'), c.params.get('limit')]), [['0', '1000'], ['1000', '1000']]);
    assert.ok(calls.every((c) => c.params.get('order') === 'created_at.asc,id.asc' && c.params.get('account_id') === `eq.${ACC}`));
    assert.ok(calls.every((c) => /count=exact/.test(c.headers.get('prefer') ?? '')), 'each page asks for the exact count');
  });
  test('a first page under 1000 rows needs one request', async () => {
    const { store, calls } = fake((c) => (c.path === '/rest/v1/reg_students' ? page([studentJson(1)], c) : undefined));
    assert.equal((await store.students.list()).length, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].params.get('account_id'), null);
  });
  test('a project "Max rows" of 500: every row still comes back, the next page starting after the rows returned (data review, finding 4)', async () => {
    const all = Array.from({ length: 1234 }, (_, i) => studentJson(i));
    const { store, calls } = fake((c) => (c.path === '/rest/v1/reg_students' ? page(all, c, 500) : undefined));
    const list = await store.students.list({ accountId: ACC });
    assert.equal(list.length, 1234);
    assert.deepEqual(list.map((s) => s.first_name), all.map((s) => s.first_name), 'in order, without a gap');
    assert.deepEqual(calls.map((c) => c.params.get('offset')), ['0', '500', '1000']);
  });
  test('without a count in the answer (PostgREST always sends one when asked), a short page ends the list as before', async () => {
    const all = Array.from({ length: 1700 }, (_, i) => studentJson(i));
    const { store, calls } = fake((c) => (c.path === '/rest/v1/reg_students' ? page(all, c, 1000, false) : undefined));
    assert.equal((await store.students.list()).length, 1700);
    assert.deepEqual(calls.map((c) => c.params.get('offset')), ['0', '1000']);
  });
  test('a payment met twice (a new one moved the rows down between two pages) is listed once (data review, finding 5)', async () => {
    const all = Array.from({ length: 1001 }, (_, i) => paymentJson({ amount_cents: 100 + i }));
    let pages = 0;
    const { store } = fake((c) => {
      if (c.path !== '/rest/v1/reg_payments') return undefined;
      pages += 1;
      return page(pages === 1 ? all : [paymentJson({ amount_cents: 99 }), ...all], c); // newest first: the new one comes on top
    });
    const list = await store.payments.list();
    assert.equal(new Set(list.map((p) => p.id)).size, list.length, 'no payment twice');
    assert.equal(list.length, 1001);
    assert.equal(list.reduce((sum, p) => sum + p.amount_cents, 0), all.reduce((sum, p) => sum + p.amount_cents, 0));
  });
});

describe('supabase store: error mapping', () => {
  test('409 23505 on insert → DuplicateError, without the details', async () => {
    const { store } = fake(() => json({ code: '23505', message: 'duplicate key value violates unique constraint "reg_accounts_username_key"',
      details: 'Key (username)=(demo-school) already exists.', hint: null }, 409));
    const err = await store.accounts.insert({ username: 'demo-school', password_hash: 'scrypt$x', org_name: 'Demo School', org_type: 'school',
      contact_name: 'Sam Coach', phone: '+9613123456', email: 'coach@example.org', consent_at: ISO }, NOW).catch((e: unknown) => e);
    assert.ok(err instanceof DuplicateError);
    assert.equal(err.message.includes('Key (username)'), false);
  });
  test('PGRST205, PGRST204, 42P01 and 42703 (a missing column on a read, data review finding 7) → NotSetUpError', async () => {
    for (const [code, status] of [['PGRST205', 404], ['PGRST204', 400], ['42P01', 404], ['42703', 400]] as const) {
      const { store } = fake(() => json({ code, message: 'Could not find the table in the schema cache', details: null, hint: null }, status));
      await assert.rejects(store.categories.list(), NotSetUpError, code);
    }
  });
  test('23514 and data errors keep the failing row out of the message', async () => {
    const { store } = fake(() => json({ code: '23514', message: 'new row violates check constraint',
      details: 'Failing row contains (scrypt$secret, Ali, 2019-01-01)', hint: 'Ali' }, 400));
    const err = await store.students.insert(ACC, FIELDS, NOW).catch((e: unknown) => e);
    assert.ok(err instanceof Error);
    assert.equal(err instanceof DuplicateError || err instanceof NotSetUpError, false);
    assert.equal(err.message.includes('scrypt$secret'), false);
    assert.equal(err.message.includes('Ali'), false);
    assert.match(err.message, /^student insert: new row violates check constraint$/);
    const { store: s2 } = fake(() => json({ code: '22P02', message: 'invalid input syntax for type date: "Ali 2019"', details: null, hint: null }, 400));
    const err2 = await s2.students.insert(ACC, FIELDS, NOW).catch((e: unknown) => e);
    assert.ok(err2 instanceof Error);
    assert.equal(err2.message, 'student insert: invalid value (22P02)');
  });
  test('an empty settings answer → NotSetUpError', async () => {
    const { store } = fake((c) => (c.path === '/rest/v1/reg_settings' ? json([]) : undefined));
    await assert.rejects(store.settings.get(), NotSetUpError);
    await assert.rejects(store.settings.update({ ...settingsJson, currency: 'USD' } as never, NOW), NotSetUpError);
  });
  test('the settings row is read with id = 1 and mapped', async () => {
    const { store, calls } = fake((c) => (c.path === '/rest/v1/reg_settings' ? json([settingsJson]) : undefined));
    assert.deepEqual(await store.settings.get(), settingsJson);
    assert.equal(calls[0].params.get('id'), 'eq.1');
  });
  test('remove and setPasswordHash report whether a row matched', async () => {
    let rows: unknown[] = [{ id: ACC }];
    const { store } = fake((c) => (c.method === 'DELETE' || c.method === 'PATCH' ? json(rows) : undefined));
    assert.equal(await store.students.remove(ACC), true);
    assert.equal(await store.accounts.setPasswordHash(ACC, 'scrypt$x', NOW), true);
    rows = [];
    assert.equal(await store.students.remove(ACC), false);
    assert.equal(await store.accounts.setPasswordHash(ACC, 'scrypt$x', NOW), false);
  });
});

describe('supabase store: class codes (simulator-class-code.sql)', () => {
  test('the class code is never selected with the account columns (a database without the column keeps working)', async () => {
    const { store, calls } = fake((c) => (c.path === '/rest/v1/reg_accounts' ? json([accountJson()]) : undefined));
    await store.accounts.list();
    await store.accounts.byId(ACC);
    assert.ok(calls.every((c) => !(c.params.get('select') ?? '').includes('sim_class_code')));
  });
  test('get, list, setIfEmpty, replace and owner: the requests', async () => {
    let answer: unknown = [{ id: ACC, sim_class_code: 'TESTC2AS' }];
    const { store, calls } = fake((c) => (c.path === '/rest/v1/reg_accounts' ? json(answer) : undefined));
    assert.equal(await store.classCodes.get(ACC), 'TESTC2AS');
    assert.deepEqual(await store.classCodes.list(), [{ account_id: ACC, code: 'TESTC2AS' }]);
    assert.equal(await store.classCodes.setIfEmpty(ACC, 'TESTC2AS'), 'TESTC2AS');
    assert.equal(await store.classCodes.replace(ACC, 'TESTC2AS'), 'TESTC2AS');
    answer = [{ id: ACC, status: 'approved', status_changed_at: null, created_at: '2026-12-01T10:00:00+00:00', sim_fee_stop_on: null,
      sim_fee_waived: false, sim_consent_at: null, org_name: 'Leak' }];
    assert.deepEqual(await store.classCodes.owner('TESTC2AS'), { account_id: ACC, account: { status: 'approved', status_changed_at: null,
      created_at: '2026-12-01T10:00:00+00:00', sim_fee_stop_on: null, sim_fee_waived: false, sim_consent_at: null } });
    const lines = calls.map((c) => `${c.method} ${c.path}${c.query}`);
    assert.deepEqual(lines, [
      `GET /rest/v1/reg_accounts?select=sim_class_code&id=eq.${ACC}`,
      'GET /rest/v1/reg_accounts?select=id,sim_class_code&sim_class_code=not.is.null&order=id.asc&offset=0&limit=1000',
      `PATCH /rest/v1/reg_accounts?id=eq.${ACC}&sim_class_code=is.null&select=sim_class_code`,
      `PATCH /rest/v1/reg_accounts?id=eq.${ACC}&select=sim_class_code`,
      'GET /rest/v1/reg_accounts?select=id,status,status_changed_at,created_at,sim_fee_stop_on,sim_fee_waived,sim_consent_at'
        + '&sim_class_code=eq.TESTC2AS',
    ]);
    assert.deepEqual(calls[2].body, { sim_class_code: 'TESTC2AS' });
    assert.deepEqual(calls[3].body, { sim_class_code: 'TESTC2AS' });
    for (const bad of ['', 'testc2as', 'TESTC2A', "' or 1=1"]) assert.equal(await store.classCodes.owner(bad), null, bad);
    assert.equal(await store.classCodes.get('abc'), null);
    assert.equal(await store.classCodes.replace('abc', 'TESTC2AS'), null);
    assert.equal(calls.length, 5, 'nothing sent for a malformed code or id');
  });
  test('setIfEmpty with a code already there reads it back', async () => {
    const { store, calls } = fake((c) => {
      if (c.path !== '/rest/v1/reg_accounts') return undefined;
      return c.method === 'PATCH' ? json([]) : json([{ sim_class_code: 'TESTC9AS' }]);
    });
    assert.equal(await store.classCodes.setIfEmpty(ACC, 'TESTC2AS'), 'TESTC9AS');
    assert.deepEqual(calls.map((c) => c.method), ['PATCH', 'GET']);
  });
  test('a missing column (42703 on a read, PGRST204 on a write) → NotSetUpError; a clash → DuplicateError', async () => {
    const { store } = fake((c) => (c.method === 'GET'
      ? json({ code: '42703', message: 'column reg_accounts.sim_class_code does not exist', details: null, hint: null }, 400)
      : json({ code: 'PGRST204', message: "Could not find the 'sim_class_code' column", details: null, hint: null }, 400)));
    await assert.rejects(store.classCodes.get(ACC), NotSetUpError);
    await assert.rejects(store.classCodes.list(), NotSetUpError);
    await assert.rejects(store.classCodes.owner('TESTC2AS'), NotSetUpError);
    await assert.rejects(store.classCodes.setIfEmpty(ACC, 'TESTC2AS'), NotSetUpError);
    await assert.rejects(store.classCodes.replace(ACC, 'TESTC2AS'), NotSetUpError);
    const { store: s2 } = fake(() => json({ code: '23505', message: 'duplicate key value violates unique constraint "reg_accounts_sim_class_code"',
      details: 'This code is the code of a student.', hint: null }, 409));
    const err = await s2.classCodes.replace(ACC, 'TESTC2AS').catch((e: unknown) => e);
    assert.ok(err instanceof DuplicateError);
    assert.match(err.message, /reg_accounts_sim_class_code/);
  });
  test('class use: an upsert with no student that ignores a row already there (no ERROR in the database log); another error throws', async () => {
    const { store, calls } = fake();
    await store.simUse.record({ student_id: null, account_id: ACC, game: 'fire-chief', used_on: '2026-12-10', extra: 1 } as never);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'POST');
    // The full unique index reg_sim_use_once_a_day (NULLS NOT DISTINCT) is the arbiter: ON CONFLICT DO NOTHING, as for a student row.
    assert.equal(calls[0].params.get('on_conflict'), 'student_id,account_id,game,used_on');
    assert.match(calls[0].headers.get('prefer') ?? '', /resolution=ignore-duplicates/);
    assert.deepEqual(calls[0].body, { student_id: null, account_id: ACC, game: 'fire-chief', used_on: '2026-12-10' });
    const { store: s2 } = fake((c) => (c.path === '/rest/v1/reg_sim_use' ? json({ code: '23503', message: 'fk' }, 409) : undefined));
    await assert.rejects(s2.simUse.record({ student_id: null, account_id: ACC, game: 'fire-chief', used_on: '2026-12-10' }));
  });
});

describe('supabase store: payments received outside the portal (payments-recorded.sql)', () => {
  test('record: one insert with no receipt, verified, reviewed and created now; extra keys are never written', async () => {
    const id = randomUUID();
    const answer = paymentJson({ id, method: 'cash', amount_cents: 2000, paid_on: '2026-12-12', reference: '', receipt_type: null,
      status: 'verified', reviewed_at: ISO, created_at: ISO });
    const { store, calls } = fake((c) => (c.path === '/rest/v1/reg_payments' && c.method === 'POST' ? json(answer, 201) : undefined));
    const row = { id, account_id: ACC, method: 'cash' as const, amount_cents: 2000, paid_on: '2026-12-12', reference: '' };
    const p = await store.payments.record(row, NOW);
    await store.payments.record({ ...row, status: 'pending', receipt_path: 'a/b/c.pdf', receipt_type: 'application/pdf', review_note: 'x' } as never, NOW);
    for (const c of calls) {
      assert.equal(c.method, 'POST');
      assert.deepEqual(c.body, { id, account_id: ACC, method: 'cash', amount_cents: 2000, paid_on: '2026-12-12', reference: '',
        receipt_path: null, receipt_type: null, status: 'verified', reviewed_at: ISO, created_at: ISO });
      assert.equal(c.params.get('select')?.includes('receipt_path'), false, 'the answer never carries a receipt path');
      // one row back as an object (.single()), with the row in the answer (return=representation)
      assert.equal(c.headers.get('accept'), 'application/vnd.pgrst.object+json');
      assert.match(c.headers.get('prefer') ?? '', /return=representation/);
    }
    assert.equal(calls.length, 2);
    assert.equal(p.receipt_type, null, 'an empty receipt type stays empty (it is not the text "null")');
    assert.equal(p.status, 'verified');
  });
  test('record before the file was run: 23502 (the receipt columns are NOT NULL) → NotSetUpError; another error stays an error', async () => {
    const { store } = fake(() => json({ code: '23502', message: 'null value in column "receipt_path" of relation "reg_payments" violates not-null constraint',
      details: 'Failing row contains (Ali, 2000)', hint: null }, 400));
    const row = { id: randomUUID(), account_id: ACC, method: 'cash' as const, amount_cents: 2000, paid_on: '2026-12-12', reference: '' };
    const err = await store.payments.record(row, NOW).catch((e: unknown) => e);
    assert.ok(err instanceof NotSetUpError);
    assert.equal(err.message.includes('Failing row'), false);
    const { store: s2 } = fake(() => json({ code: '23514', message: 'new row violates check constraint "reg_payments_recorded"', details: 'x', hint: null }, 400));
    const err2 = await s2.payments.record(row, NOW).catch((e: unknown) => e);
    assert.ok(err2 instanceof Error);
    assert.equal(err2 instanceof NotSetUpError, false);
  });
  test('byId and list read an empty receipt as null', async () => {
    const id = randomUUID();
    const { store } = fake((c) => (c.path === '/rest/v1/reg_payments'
      ? json([{ ...paymentJson({ id, receipt_type: null, status: 'verified', reviewed_at: ISO }), receipt_path: null }])
      : undefined));
    const rec = await store.payments.byId(id);
    assert.equal(rec?.receipt_path, null);
    assert.equal(rec?.receipt_type, null);
    assert.equal((await store.payments.list())[0].receipt_type, null);
  });
  test('removeRecorded: finds the recorded payment, keeps its id, then one DELETE for this id and an empty receipt path only; reports whether a row matched; a malformed id is never sent (W8-1)', async () => {
    // PostgREST answers rows as an array, also for maybeSingle() (ninth review, S9-3: an object would pass without it)
    let found: unknown[] = [{ id: ACC }];
    let rows: unknown[] = [{ id: ACC }];
    let kept: Response | undefined;
    const { store, calls } = fake((c) => {
      if (c.path === '/rest/v1/reg_payments' && c.method === 'GET') return json(found);
      if (c.path === '/rest/v1/reg_removed_payments' && c.method === 'POST') return kept ?? new Response(null, { status: 201 });
      return c.method === 'DELETE' ? json(rows) : undefined;
    });
    assert.equal(await store.payments.removeRecorded(ACC), true);
    assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`),
      ['GET /rest/v1/reg_payments', 'POST /rest/v1/reg_removed_payments', 'DELETE /rest/v1/reg_payments'], 'the id is kept before the row goes');
    for (const c of [calls[0], calls[2]]) {
      assert.equal(c.params.get('id'), `eq.${ACC}`);
      assert.equal(c.params.get('receipt_path'), 'is.null', 'a payment a school sent is never removed');
      assert.equal(c.params.get('select'), 'id');
    }
    assert.deepEqual(calls[1].body, { id: ACC }, 'the id alone');
    // the deleted rows come back (without them PostgREST answers 204 and every removal would read as "not found")
    assert.match(calls[2].headers.get('prefer') ?? '', /return=representation/);
    // kept already (a removal tried before): the row still goes
    kept = json({ code: '23505', message: 'duplicate key value violates unique constraint "reg_removed_payments_pkey"', details: 'x', hint: null }, 409);
    assert.equal(await store.payments.removeRecorded(ACC), true);
    assert.equal(calls.length, 6);
    // the id cannot be kept (another error): nothing is deleted
    kept = json({ code: '42501', message: 'permission denied for table reg_removed_payments', details: 'x', hint: null }, 403);
    await assert.rejects(store.payments.removeRecorded(ACC), /payment remove: permission denied/);
    assert.equal(calls.length, 8);
    kept = undefined;
    rows = [];
    assert.equal(await store.payments.removeRecorded(ACC), false, 'deleted meanwhile');
    found = [];
    const before = calls.length;
    assert.equal(await store.payments.removeRecorded(ACC), false, 'none to remove: nothing is kept');
    assert.equal(calls.length, before + 1);
    assert.equal(await store.payments.removeRecorded('abc'), false);
    assert.equal(calls.length, before + 1);
  });
  test('removed: one read of reg_removed_payments by id; a malformed id is never sent; before the file was run, NotSetUpError (W8-1)', async () => {
    let answer: Response = json([{ id: ACC }]); // an array, as PostgREST answers (S9-3)
    const { store, calls } = fake(() => answer);
    assert.equal(await store.payments.removed(ACC), true);
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].path, '/rest/v1/reg_removed_payments');
    assert.equal(calls[0].params.get('id'), `eq.${ACC}`);
    answer = json([]);
    assert.equal(await store.payments.removed(ACC), false);
    assert.equal(await store.payments.removed('abc'), false);
    assert.equal(calls.length, 2);
    answer = json({ code: 'PGRST205', message: "Could not find the table 'public.reg_removed_payments' in the schema cache", details: null, hint: null }, 404);
    assert.ok(await store.payments.removed(ACC).catch((e: unknown) => e) instanceof NotSetUpError);
  });
  test('removedAmong: the removed ids of a list, read 100 at a time; malformed ids never sent; NotSetUpError before the file (tenth review, S10-1)', async () => {
    const ids = Array.from({ length: 205 }, (_, k) => `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`);
    let failWith: Response | undefined;
    const { store, calls } = fake((c) => {
      if (failWith) return failWith;
      const asked = /^in\.\((.*)\)$/.exec(c.params.get('id') ?? '')?.[1].split(',') ?? [];
      return json(asked.filter((id) => id.endsWith('7')).map((id) => ({ id }))); // an array, as PostgREST answers
    });
    assert.deepEqual(await store.payments.removedAmong([]), []);
    assert.deepEqual(await store.payments.removedAmong(['abc', 'not-a-uuid']), []);
    assert.equal(calls.length, 0, 'nothing to ask');
    const got = await store.payments.removedAmong([...ids, ids[7], 'abc']);
    assert.deepEqual(got, ids.filter((id) => id.endsWith('7')));
    assert.deepEqual(calls.map((c) => [c.method, c.path, c.params.get('select')]), Array(3).fill(['GET', '/rest/v1/reg_removed_payments', 'id']));
    assert.deepEqual(calls.map((c) => c.params.get('id')?.split(',').length), [100, 100, 5], 'each id once, 100 at a time');
    failWith = json({ code: '42P01', message: 'relation "public.reg_removed_payments" does not exist', details: null, hint: null }, 404);
    assert.ok(await store.payments.removedAmong([ACC]).catch((e: unknown) => e) instanceof NotSetUpError);
    failWith = json({ code: '57014', message: 'canceling statement due to statement timeout', details: null, hint: null }, 500);
    const other = await store.payments.removedAmong([ACC]).catch((e: unknown) => e);
    assert.ok(other instanceof Error && !(other instanceof NotSetUpError));
  });
});
