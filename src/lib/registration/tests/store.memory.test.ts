import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getDemoStore, getStore, resetDemoStore } from '@/lib/registration/server/get-store';
import { memoryStore } from '@/lib/registration/server/memory-store';
import { DuplicateError, NotSetUpError } from '@/lib/registration/server/store';
import { storeContract } from './store-contract';

storeContract('memory store', () => memoryStore());

const T0 = new Date('2026-12-02T10:00:00.000Z');
const HASH = 'scrypt$32768$8$3$c2FsdGVkc2FsdA$a2V5a2V5a2V5a2V5a2V5a2V5';
const account = (username: string) => ({ username, password_hash: HASH, org_name: 'Demo School', org_type: 'school' as const,
  contact_name: 'Sam Coach', phone: '+9613123456', email: 'coach@example.org', consent_at: T0.toISOString() });

describe('memory store: parity with the SQL constraints', () => {
  test('seed: false has no categories and no settings row (NotSetUpError, as with a missing row)', async () => {
    const store = memoryStore({ seed: false });
    assert.deepEqual(await store.categories.list(), []);
    await assert.rejects(store.settings.get(), NotSetUpError);
  });
  test('rows that Postgres would refuse are refused', async () => {
    const store = memoryStore();
    await assert.rejects(store.accounts.insert(account('Mixed-Case'), T0), /check constraint/);
    await assert.rejects(store.accounts.insert({ ...account('school1'), password_hash: 'bcrypt$x' }, T0), /check constraint/);
    await assert.rejects(store.accounts.insert({ ...account('school1'), email: 'A@B.CO' }, T0), /check constraint/);
    await assert.rejects(store.accounts.insert({ ...account('school1'), phone: '12-34' }, T0), /check constraint/);
    await assert.rejects(store.accounts.insert({ ...account('school1'), org_name: ' Padded ' }, T0), /check constraint/);
    const a = await store.accounts.insert(account('school1'), T0);
    const [cat] = await store.categories.list();
    const student = { category_id: cat.id, first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05', team_name: null, parent_phone: null };
    await assert.rejects(store.students.insert(randomUUID(), student, T0), /foreign key/);
    await assert.rejects(store.students.insert(a.id, { ...student, category_id: randomUUID() }, T0), /foreign key/);
    await assert.rejects(store.students.insert(a.id, { ...student, date_of_birth: '1919-12-31' }, T0), /check constraint/);
    await assert.rejects(store.sessions.insert({ token_hash: 'x', kind: 'admin', account_id: null, expires_at: T0.toISOString() }), /check constraint/);
    const tokenHash = createHash('sha256').update(randomBytes(8)).digest('hex');
    await assert.rejects(store.sessions.insert({ token_hash: tokenHash, kind: 'admin', account_id: a.id, expires_at: T0.toISOString() }), /check constraint/);
    await assert.rejects(store.sessions.insert({ token_hash: tokenHash, kind: 'school', account_id: null, expires_at: T0.toISOString() }), /check constraint/);
    await assert.rejects(store.attempts.record([{ scope: 'admin' as never, key_hash: tokenHash }]), /check constraint/);
    const id = randomUUID();
    const payment = { id, account_id: a.id, method: 'cash' as const, amount_cents: 100, paid_on: '2026-12-01', reference: '',
      receipt_path: `${a.id}/${id}/${randomUUID()}.jpg`, receipt_type: 'image/jpeg' as const };
    await assert.rejects(store.payments.insert({ ...payment, receipt_path: '../../etc/passwd' }, T0), /check constraint/);
    await assert.rejects(store.payments.insert({ ...payment, amount_cents: 0 }, T0), /check constraint/);
    await assert.rejects(store.payments.insert({ ...payment, paid_on: '2025-12-31' }, T0), /check constraint/);
    await store.payments.insert(payment, T0);
    await assert.rejects(store.payments.insert(payment, T0), DuplicateError);
    await assert.rejects(store.payments.review(id, 'rejected', null, T0), /check constraint/);
    await assert.rejects(store.payments.review(id, 'rejected', '   ', T0), /check constraint/);
    const s = await store.settings.get();
    await assert.rejects(store.settings.update({ ...s, currency: 'LBP' as never }, T0), /check constraint/);
    await assert.rejects(store.settings.update({ ...s, contact_details: 'x'.repeat(301) }, T0), /check constraint/);
    await assert.rejects(store.categories.update(cat.id, { name: 'Cadet', min_age: 9, max_age: 8, price_cents: null, active: true, sort_order: 1 }, T0),
      /check constraint/);
  });
  test('text with a lone UTF-16 surrogate is refused, as Postgres refuses it; an emoji (a surrogate pair) is stored', async () => {
    const store = memoryStore();
    const LONE = /lone UTF-16 surrogate/;
    await assert.rejects(store.accounts.insert({ ...account('school1'), org_name: 'Demo \uD800 School' }, T0), LONE);
    await assert.rejects(store.accounts.insert({ ...account('school1'), contact_name: 'Sam \uDC00' }, T0), LONE);
    const a = await store.accounts.insert({ ...account('school1'), org_name: 'Demo \u{1F332} School' }, T0);
    assert.equal(a.org_name, 'Demo \u{1F332} School');
    const [cat] = await store.categories.list();
    const student = { category_id: cat.id, first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05', team_name: null, parent_phone: null };
    await assert.rejects(store.students.insert(a.id, { ...student, team_name: 'Team \uD800' }, T0), LONE);
    const st = await store.students.insert(a.id, student, T0);
    await assert.rejects(store.students.update(st.id, { ...student, last_name: 'Had\uDBFFdad' }, T0), LONE);
    const id = randomUUID();
    const payment = { id, account_id: a.id, method: 'cash' as const, amount_cents: 100, paid_on: '2026-12-01', reference: 'R \uD800',
      receipt_path: `${a.id}/${id}/${randomUUID()}.jpg`, receipt_type: 'image/jpeg' as const };
    await assert.rejects(store.payments.insert(payment, T0), LONE);
    await store.payments.insert({ ...payment, reference: '' }, T0);
    await assert.rejects(store.payments.review(id, 'rejected', 'Wrong \uDC00', T0), LONE);
    await assert.rejects(store.categories.update(cat.id, { name: 'Cadet \uD800', min_age: null, max_age: null, price_cents: null, active: true,
      sort_order: 1 }, T0), LONE);
    const s = await store.settings.get();
    await assert.rejects(store.settings.update({ ...s, bank_details: 'IBAN \uD800' }, T0), LONE);
    assert.equal((await store.settings.get()).bank_details, '', 'nothing was changed');
    assert.equal((await store.payments.byId(id))?.status, 'pending');
  });
  test('reads are copies: changing a returned object changes nothing in the store', async () => {
    const store = memoryStore();
    const a = await store.accounts.insert(account('school1'), T0);
    a.status = 'approved';
    const list = await store.categories.list();
    list[0].price_cents = 1;
    const s = await store.settings.get();
    s.bank_details = 'changed';
    assert.equal((await store.accounts.byId(a.id))?.status, 'pending');
    assert.equal((await store.categories.list())[0].price_cents, null);
    assert.equal((await store.settings.get()).bank_details, '');
  });
});

describe('get-store', () => {
  const KEYS = ['REGISTRATION_DEMO_STORE', 'VERCEL', 'VERCEL_ENV', 'SUPABASE_SERVICE_ROLE_KEY', 'NEXT_PUBLIC_SUPABASE_URL'] as const;
  function withEnv(values: Partial<Record<(typeof KEYS)[number], string>>, fn: () => void | Promise<void>) {
    return async () => {
      const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
      for (const k of KEYS) delete process.env[k];
      Object.entries(values).forEach(([k, v]) => { process.env[k] = v; });
      resetDemoStore();
      try { await fn(); } finally {
        for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
        resetDemoStore();
      }
    };
  }
  test('demo mode: one memory instance on globalThis until resetDemoStore()', withEnv({ REGISTRATION_DEMO_STORE: 'memory' }, async () => {
    const first = getStore();
    assert.equal(getStore(), first);
    assert.equal(getDemoStore(), first);
    await first.accounts.insert(account('school1'), T0);
    resetDemoStore();
    const second = getStore();
    assert.notEqual(second, first);
    assert.equal(await second.accounts.byUsername('school1'), null);
  }));
  test('demo mode off: getDemoStore() is null and getStore() needs the Supabase environment', withEnv({}, () => {
    assert.equal(getDemoStore(), null);
    assert.throws(() => getStore(), NotSetUpError);
  }));
  test('demo mode next to a service key throws', withEnv({ REGISTRATION_DEMO_STORE: 'memory', SUPABASE_SERVICE_ROLE_KEY: 'k' }, () => {
    assert.throws(() => getStore(), /refused/);
    assert.throws(() => getDemoStore(), /refused/);
  }));
});

describe('memory store: simulator code constraints (simulator-signup.sql)', () => {
  test('a code already used gives DuplicateError naming the index, never the code', async () => {
    const store = memoryStore({ simCode: () => 'TESTAB23' });
    const a = await store.accounts.insert(account('school1'), T0);
    const [cat] = await store.categories.list();
    const student = { category_id: cat.id, first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05', team_name: null, parent_phone: null };
    await store.students.insert(a.id, student, T0);
    const err = await store.students.insert(a.id, { ...student, first_name: 'Maya' }, T0).then(() => null, (e: unknown) => e);
    assert.ok(err instanceof DuplicateError);
    assert.match(err.message, /"reg_students_sim_code"/);
    assert.equal(err.message.includes('TESTAB23'), false);
    assert.equal((await store.students.list()).length, 1);
  });
  test('a code of the wrong form is refused (reg_students_sim_code_form)', async () => {
    for (const bad of ['abc', 'IL0O1234', 'TESTAB2', 'testab23']) {
      const store = memoryStore({ simCode: () => bad });
      const a = await store.accounts.insert(account('school1'), T0);
      const [cat] = await store.categories.list();
      await assert.rejects(store.students.insert(a.id, { category_id: cat.id, first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05',
        team_name: null, parent_phone: null }, T0), /reg_students_sim_code_form/, bad);
    }
  });
  test('use rows that Postgres would refuse are refused', async () => {
    const store = memoryStore();
    const a = await store.accounts.insert(account('school1'), T0);
    const [cat] = await store.categories.list();
    const s = await store.students.insert(a.id, { category_id: cat.id, first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05',
      team_name: null, parent_phone: null }, T0);
    const row = { student_id: s.id, account_id: a.id, game: 'fire-rescue', used_on: '2026-12-10' };
    await assert.rejects(store.simUse.record({ ...row, game: 'Fire Chief' }), /check constraint/);
    await assert.rejects(store.simUse.record({ ...row, used_on: '2026-11-30' }), /check constraint/);
    await assert.rejects(store.simUse.record({ ...row, student_id: randomUUID() }), /foreign key/);
    await assert.rejects(store.simUse.record({ ...row, account_id: randomUUID() }), /foreign key/);
    assert.equal(store.simUseRows().length, 0);
  });
});

describe('memory store: class codes (simulator-class-code.sql)', () => {
  test('a student code that is a class code is refused like a clash of student codes (the guard trigger)', async () => {
    const store = memoryStore({ simCode: () => 'TESTC2AS' });
    const a = await store.accounts.insert(account('school1'), T0);
    await store.classCodes.setIfEmpty(a.id, 'TESTC2AS');
    const [cat] = await store.categories.list();
    const err = await store.students.insert(a.id, { category_id: cat.id, first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05',
      team_name: null, parent_phone: null }, T0).then(() => null, (e: unknown) => e);
    assert.ok(err instanceof DuplicateError);
    assert.match(err.message, /"reg_students_sim_code"/);
    assert.equal(err.message.includes('TESTC2AS'), false);
  });
  test('a class code of the wrong form is refused (reg_accounts_sim_class_code_form)', async () => {
    const store = memoryStore();
    const a = await store.accounts.insert(account('school1'), T0);
    for (const bad of ['abc', 'IL0O1234', 'TESTAB2', 'testab23']) {
      await assert.rejects(store.classCodes.replace(a.id, bad), /reg_accounts_sim_class_code_form/, bad);
    }
    assert.equal(await store.classCodes.get(a.id), null);
  });
  test('classCodes: false is a database without the class code column: every call is NotSetUpError; class use rows are refused', async () => {
    const store = memoryStore({ classCodes: false });
    const a = await store.accounts.insert(account('school1'), T0);
    await assert.rejects(store.classCodes.get(a.id), NotSetUpError);
    await assert.rejects(store.classCodes.list(), NotSetUpError);
    await assert.rejects(store.classCodes.setIfEmpty(a.id, 'TESTC2AS'), NotSetUpError);
    await assert.rejects(store.classCodes.replace(a.id, 'TESTC2AS'), NotSetUpError);
    await assert.rejects(store.classCodes.owner('TESTC2AS'), NotSetUpError);
    await assert.rejects(store.simUse.record({ student_id: null, account_id: a.id, game: 'drone', used_on: '2026-12-10' }), /not-null/);
    // the rest works as before
    const [cat] = await store.categories.list();
    const s = await store.students.insert(a.id, { category_id: cat.id, first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05',
      team_name: null, parent_phone: null }, T0);
    await store.simUse.record({ student_id: s.id, account_id: a.id, game: 'drone', used_on: '2026-12-10' });
    assert.equal(store.simUseRows().length, 1);
  });
  test('class use rows that Postgres would refuse are refused', async () => {
    const store = memoryStore();
    const a = await store.accounts.insert(account('school1'), T0);
    const row = { student_id: null, account_id: a.id, game: 'fire-rescue', used_on: '2026-12-10' };
    await assert.rejects(store.simUse.record({ ...row, game: 'Fire Chief' }), /check constraint/);
    await assert.rejects(store.simUse.record({ ...row, account_id: randomUUID() }), /foreign key/);
    assert.equal(store.simUseRows().length, 0);
  });
});

describe('memory store: payments received outside the portal (payments-recorded.sql)', () => {
  const recorded = (accountId: string, p: Record<string, unknown> = {}) => ({ id: randomUUID(), account_id: accountId, method: 'cash' as const,
    amount_cents: 2000, paid_on: '2026-12-12', reference: '', ...p });

  test('rows that Postgres would refuse are refused; a recorded payment can never be rejected or pending', async () => {
    const store = memoryStore();
    const a = await store.accounts.insert(account('school1'), T0);
    await assert.rejects(store.payments.record(recorded(a.id, { amount_cents: 0 }), T0), /check constraint/);
    await assert.rejects(store.payments.record(recorded(a.id, { paid_on: '2025-12-31' }), T0), /check constraint/);
    await assert.rejects(store.payments.record(recorded(a.id, { method: 'card' }) as never, T0), /check constraint/);
    await assert.rejects(store.payments.record(recorded(a.id, { reference: 'x'.repeat(101) }), T0), /check constraint/);
    await assert.rejects(store.payments.record(recorded(randomUUID()), T0), /foreign key/);
    const p = await store.payments.record(recorded(a.id), T0);
    await assert.rejects(store.payments.record(recorded(a.id, { id: p.id }), T0), DuplicateError);
    await assert.rejects(store.payments.review(p.id, 'rejected', 'Recorded by mistake', T0), /reg_payments_recorded/);
    assert.equal((await store.payments.byId(p.id))?.status, 'verified');
  });

  test('recordedPayments: false is a database where the file was not run: record is NotSetUpError; the rest works as before', async () => {
    const store = memoryStore({ recordedPayments: false });
    const a = await store.accounts.insert(account('school1'), T0);
    await assert.rejects(store.payments.record(recorded(a.id), T0), NotSetUpError);
    assert.deepEqual(await store.payments.list(), []);
    const id = randomUUID();
    const p = await store.payments.insert({ id, account_id: a.id, method: 'omt', amount_cents: 2000, paid_on: '2026-12-12', reference: '',
      receipt_path: `${a.id}/${id}/${randomUUID()}.pdf`, receipt_type: 'application/pdf' }, T0);
    assert.equal((await store.payments.review(p.id, 'verified', null, T0))?.status, 'verified');
    assert.equal(await store.payments.removeRecorded(p.id), false);
    // reg_removed_payments comes with the same file (W8-1)
    await assert.rejects(store.payments.removed(randomUUID()), NotSetUpError);
    await assert.rejects(store.payments.removedAmong([randomUUID()]), NotSetUpError);
  });
});
