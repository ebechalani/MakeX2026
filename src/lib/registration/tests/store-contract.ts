// The Store contract (design 4.2–4.4): what every Store implementation must do. store.memory.test.ts runs it on memoryStore().
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DEFAULT_SETTINGS, SEED_CATEGORIES } from '@/lib/registration/seed';
import type { MemoryStore } from '@/lib/registration/server/memory-store';
import { DuplicateError, type NewAccount, type NewPayment, type Store } from '@/lib/registration/server/store';
import type { StudentFields } from '@/lib/registration/types';

const T0 = new Date('2026-12-02T10:00:00.000Z');
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
const hex64 = () => createHash('sha256').update(randomBytes(16)).digest('hex');
const HASH = 'scrypt$32768$8$3$c2FsdGVkc2FsdA$a2V5a2V5a2V5a2V5a2V5a2V5';

function accountRow(username: string, orgName = 'Demo School'): NewAccount {
  return { username, password_hash: HASH, org_name: orgName, org_type: 'school', contact_name: 'Sam Coach', phone: '+9613123456',
    email: `${username}@example.org`, consent_at: T0.toISOString() };
}
function fields(categoryId: string, p: Partial<StudentFields> = {}): StudentFields {
  return { category_id: categoryId, first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05', team_name: null,
    parent_phone: null, ...p };
}
function paymentRow(accountId: string, p: Partial<NewPayment> = {}): NewPayment {
  const id = p.id ?? randomUUID();
  return { id, account_id: accountId, method: 'omt', amount_cents: 12050, paid_on: '2026-12-01', reference: 'OMT-1',
    receipt_path: `${accountId}/${id}/${randomUUID()}.pdf`, receipt_type: 'application/pdf', ...p };
}
function isMemoryStore(s: Store): s is MemoryStore {
  return typeof (s as Partial<MemoryStore>).openDemoReceipt === 'function';
}
async function setup(store: Store) {
  const a = await store.accounts.insert(accountRow('school-a', 'Alpha School'), T0);
  const b = await store.accounts.insert(accountRow('school-b', 'Beta Club'), at(1));
  const categories = await store.categories.list();
  return { a, b, categories, cat1: categories[0].id, cat2: categories[1].id };
}

export function storeContract(name: string, make: () => Store): void {
  describe(`${name}: categories and settings`, () => {
    test('the seeded categories are listed in order, without prices', async () => {
      const list = await make().categories.list();
      assert.deepEqual(list.map((c) => c.code), SEED_CATEGORIES.map((c) => c.code));
      assert.ok(list.every((c) => c.price_cents === null && c.active));
      assert.deepEqual(Object.keys(list[0]).sort(), ['active', 'code', 'id', 'max_age', 'min_age', 'name', 'price_cents', 'sort_order']);
    });
    test('settings.get returns the defaults', async () => {
      const s = await make().settings.get();
      const { updated_at: updatedAt, ...rest } = s;
      assert.deepEqual(rest, { ...DEFAULT_SETTINGS });
      assert.equal(typeof updatedAt, 'string');
    });
    test('settings.update round-trips, contact_details included, and sets updated_at', async () => {
      const store = make();
      const patch = { registration_open: false, closing_date: '2027-03-01', reference_date: '2027-01-15', currency: 'EUR' as const,
        allow_multi_category: false, bank_details: 'Bank\nIBAN', omt_details: 'OMT', whish_details: 'Whish', contact_details: 'WhatsApp 03 123 456' };
      const saved = await store.settings.update(patch, at(5));
      const { updated_at: updatedAt, ...rest } = saved;
      assert.deepEqual(rest, patch);
      // PostgREST answers `2026-12-02T10:05:00+00:00`, the memory store `…T10:05:00.000Z`: the same time (data review, finding 10).
      assert.equal(Date.parse(updatedAt), at(5).getTime());
      assert.deepEqual(await store.settings.get(), saved);
    });
    test('categories.update round-trips; an unknown id gives null', async () => {
      const store = make();
      const [first] = await store.categories.list();
      const patch = { name: 'Fire Cadet Juniors', min_age: 4, max_age: 6, price_cents: 5000, active: false, sort_order: 15 };
      const saved = await store.categories.update(first.id, patch, at(2));
      assert.deepEqual(saved, { id: first.id, code: first.code, ...patch });
      assert.deepEqual((await store.categories.list()).find((c) => c.id === first.id), saved);
      assert.equal(await store.categories.update(randomUUID(), patch, at(2)), null);
    });
  });

  describe(`${name}: accounts`, () => {
    test('insert gives a pending account without the hash', async () => {
      const a = await make().accounts.insert(accountRow('demo-school'), T0);
      assert.equal(a.status, 'pending');
      // Simulator sign-up: no fee date yet, no waiver, and the sign-up agreement covers the simulator use (design 3.3).
      assert.equal(a.sim_fee_stop_on, null);
      assert.equal(a.sim_fee_waived, false);
      assert.equal(a.sim_consent_at && Date.parse(a.sim_consent_at), T0.getTime());
      assert.equal(a.status_changed_at, null);
      assert.equal('password_hash' in a, false);
      assert.match(a.id, /^[0-9a-f-]{36}$/);
      assert.equal(Date.parse(a.created_at), T0.getTime());
    });
    test('a duplicate username gives DuplicateError', async () => {
      const store = make();
      await store.accounts.insert(accountRow('demo-school'), T0);
      await assert.rejects(store.accounts.insert(accountRow('demo-school', 'Other'), T0), DuplicateError);
    });
    test('byUsername has the hash; byId and list do not', async () => {
      const store = make();
      const { a, b } = await setup(store);
      const rec = await store.accounts.byUsername('school-a');
      assert.equal(rec?.password_hash, HASH);
      assert.equal(rec?.id, a.id);
      assert.equal(await store.accounts.byUsername('nobody'), null);
      const byId = await store.accounts.byId(a.id);
      assert.deepEqual(byId, a);
      assert.equal(byId && 'password_hash' in byId, false);
      const list = await store.accounts.list();
      assert.deepEqual(list.map((x) => x.id), [a.id, b.id]);
      assert.ok(list.every((x) => !('password_hash' in x)));
      assert.equal(await store.accounts.byId(randomUUID()), null);
    });
    test('setStatus sets status_changed_at; setPasswordHash on an unknown id gives false', async () => {
      const store = make();
      const { a } = await setup(store);
      const approved = await store.accounts.setStatus(a.id, 'approved', at(3));
      assert.equal(approved?.status, 'approved');
      assert.equal(approved?.status_changed_at && Date.parse(approved.status_changed_at), at(3).getTime());
      assert.equal(await store.accounts.setStatus(randomUUID(), 'approved', at(3)), null);
      assert.equal(await store.accounts.setPasswordHash(randomUUID(), HASH, at(3)), false);
      const newHash = `${HASH}x`;
      assert.equal(await store.accounts.setPasswordHash(a.id, newHash, at(4)), true);
      assert.equal((await store.accounts.byUsername('school-a'))?.password_hash, newHash);
    });
  });

  describe(`${name}: sessions`, () => {
    test('find: same kind, unexpired; a school session embeds its account without the hash; admin has none', async () => {
      const store = make();
      const { a } = await setup(store);
      const school = hex64();
      const admin = hex64();
      await store.sessions.insert({ token_hash: school, kind: 'school', account_id: a.id, expires_at: at(60).toISOString() });
      await store.sessions.insert({ token_hash: admin, kind: 'admin', account_id: null, expires_at: at(60).toISOString() });
      const found = await store.sessions.find(school, 'school', T0);
      assert.equal(found?.account_id, a.id);
      assert.deepEqual(found?.account, a);
      assert.equal(found?.account && 'password_hash' in found.account, false);
      assert.equal(await store.sessions.find(school, 'admin', T0), null);
      assert.equal(await store.sessions.find(school, 'school', at(60)), null);
      assert.equal(await store.sessions.find(hex64(), 'school', T0), null);
      const adminFound = await store.sessions.find(admin, 'admin', T0);
      assert.equal(adminFound?.account, null);
      assert.equal(adminFound?.account_id, null);
    });
    test('the embedded account is live: a status change shows on the next lookup', async () => {
      const store = make();
      const { a } = await setup(store);
      const h = hex64();
      await store.sessions.insert({ token_hash: h, kind: 'school', account_id: a.id, expires_at: at(60).toISOString() });
      await store.accounts.setStatus(a.id, 'suspended', at(1));
      assert.equal((await store.sessions.find(h, 'school', T0))?.account?.status, 'suspended');
    });
    test('remove, removeForAccount and purgeExpired', async () => {
      const store = make();
      const { a, b } = await setup(store);
      const [h1, h2, h3, h4] = [hex64(), hex64(), hex64(), hex64()];
      await store.sessions.insert({ token_hash: h1, kind: 'school', account_id: a.id, expires_at: at(60).toISOString() });
      await store.sessions.insert({ token_hash: h2, kind: 'school', account_id: a.id, expires_at: at(60).toISOString() });
      await store.sessions.insert({ token_hash: h3, kind: 'school', account_id: b.id, expires_at: at(60).toISOString() });
      await store.sessions.insert({ token_hash: h4, kind: 'admin', account_id: null, expires_at: at(10).toISOString() });
      await store.sessions.remove(h1);
      assert.equal(await store.sessions.find(h1, 'school', T0), null);
      assert.ok(await store.sessions.find(h2, 'school', T0));
      await store.sessions.removeForAccount(a.id);
      assert.equal(await store.sessions.find(h2, 'school', T0), null);
      assert.ok(await store.sessions.find(h3, 'school', T0));
      await store.sessions.purgeExpired(at(30));
      assert.equal(await store.sessions.find(h4, 'admin', T0), null);
      assert.ok(await store.sessions.find(h3, 'school', T0));
    });
  });

  describe(`${name}: simulator codes and use (simulator sign-up, step 1)`, () => {
    test('a student has a code of the right form; two never share one; update keeps it', async () => {
      const store = make();
      const { a, b, cat1, cat2 } = await setup(store);
      const codes = new Set<string>();
      for (let i = 0; i < 60; i += 1) {
        const s = await store.students.insert(i % 2 ? a.id : b.id, fields(i % 3 ? cat1 : cat2, { first_name: `Kid${String.fromCharCode(65 + (i % 26))}${i}` }), at(i));
        assert.match(s.sim_code, /^[2-9A-HJKMNP-Z]{8}$/);
        codes.add(s.sim_code);
      }
      assert.equal(codes.size, 60);
      const [first] = await store.students.list({ accountId: a.id });
      const changed = await store.students.update(first.id, fields(cat2, { first_name: 'Renamed' }), at(99));
      assert.equal(changed?.sim_code, first.sim_code);
      assert.equal((await store.students.byId(first.id))?.sim_code, first.sim_code);
      await store.students.update(first.id, { ...fields(cat2, { first_name: 'Again' }), sim_code: 'TESTAB23' } as never, at(100));
      assert.equal((await store.students.byId(first.id))?.sim_code, first.sim_code, 'an extra sim_code key never changes the code');
    });
    test('bySimCode gives the student, its account and only the account fields the check needs', async () => {
      const store = make();
      const { a, cat1 } = await setup(store);
      const s = await store.students.insert(a.id, fields(cat1), at(1));
      const owner = await store.students.bySimCode(s.sim_code);
      assert.deepEqual(owner, { id: s.id, account_id: a.id, account: { status: 'pending', status_changed_at: null, created_at: a.created_at,
        sim_fee_stop_on: null, sim_fee_waived: false, sim_consent_at: a.sim_consent_at } });
      await store.accounts.setStatus(a.id, 'approved', at(2));
      assert.equal((await store.students.bySimCode(s.sim_code))?.account.status, 'approved');
      const unused = s.sim_code === 'TESTAB23' ? 'TESTAB24' : 'TESTAB23';
      assert.equal(await store.students.bySimCode(unused), null);
      for (const bad of ['', s.sim_code.toLowerCase(), `${s.sim_code}2`, 'TESTAB2O']) assert.equal(await store.students.bySimCode(bad), null, bad);
    });
    test('startSimFee writes only an empty date', async () => {
      const store = make();
      const { a } = await setup(store);
      await store.accounts.setStatus(a.id, 'approved', at(2));
      const dated = await store.accounts.startSimFee(a.id, '2026-12-19');
      assert.equal(dated?.sim_fee_stop_on, '2026-12-19');
      assert.equal(dated?.status, 'approved');
      assert.equal(await store.accounts.startSimFee(a.id, '2026-12-25'), null, 'a date already set is never changed');
      assert.equal((await store.accounts.byId(a.id))?.sim_fee_stop_on, '2026-12-19');
      assert.equal(await store.accounts.startSimFee(randomUUID(), '2026-12-19'), null);
    });
    test('simUse.record twice on the same day and game is fine; a removed student takes its rows', async () => {
      const store = make();
      const { a, cat1 } = await setup(store);
      const s = await store.students.insert(a.id, fields(cat1), at(1));
      const row = { student_id: s.id, account_id: a.id, game: 'fire-rescue', used_on: '2026-12-10' };
      await store.simUse.record(row);
      await store.simUse.record(row);
      await store.simUse.record({ ...row, game: 'fire-fighter' });
      await store.simUse.record({ ...row, used_on: '2026-12-11' });
      if (isMemoryStore(store)) {
        assert.equal(store.simUseRows().length, 3);
        assert.deepEqual(Object.keys(store.simUseRows()[0]).sort(), ['account_id', 'game', 'student_id', 'used_on']);
        assert.equal(await store.students.remove(s.id), true);
        assert.equal(store.simUseRows().length, 0);
      }
    });
  });

  describe(`${name}: class codes (simulator-class-code.sql)`, () => {
    test('get, setIfEmpty (writes only an empty code), replace, list and owner', async () => {
      const store = make();
      const { a, b } = await setup(store);
      assert.equal(await store.classCodes.get(a.id), null);
      assert.equal(await store.classCodes.setIfEmpty(a.id, 'TESTC2AS'), 'TESTC2AS');
      assert.equal(await store.classCodes.setIfEmpty(a.id, 'TESTC3AS'), 'TESTC2AS', 'a code already set is kept');
      assert.equal(await store.classCodes.get(a.id), 'TESTC2AS');
      assert.equal(await store.classCodes.setIfEmpty(randomUUID(), 'TESTC4AS'), null);
      assert.deepEqual(await store.classCodes.list(), [{ account_id: a.id, code: 'TESTC2AS' }]);
      assert.deepEqual(await store.classCodes.owner('TESTC2AS'), { account_id: a.id, account: { status: 'pending', status_changed_at: null,
        created_at: a.created_at, sim_fee_stop_on: null, sim_fee_waived: false, sim_consent_at: a.sim_consent_at } });
      assert.equal(await store.classCodes.replace(a.id, 'TESTC5AS'), 'TESTC5AS');
      assert.equal(await store.classCodes.owner('TESTC2AS'), null, 'the old code is gone at once');
      assert.equal((await store.classCodes.owner('TESTC5AS'))?.account_id, a.id);
      assert.equal(await store.classCodes.replace(randomUUID(), 'TESTC6AS'), null);
      for (const bad of ['', 'testc5as', 'TESTC5A', 'TESTC5AS2', 'TESTC5AO']) assert.equal(await store.classCodes.owner(bad), null, bad);
      // a class code is never another club's, nor a student's
      const err = await store.classCodes.setIfEmpty(b.id, 'TESTC5AS').catch((e: unknown) => e);
      assert.ok(err instanceof DuplicateError || (err instanceof Error && err.name === 'DuplicateError'));
      assert.match((err as Error).message, /reg_accounts_sim_class_code/);
      assert.equal((err as Error).message.includes('TESTC5AS'), false);
      const kid = await store.students.insert(b.id, fields((await store.categories.list())[0].id), at(3));
      const err2 = await store.classCodes.replace(b.id, kid.sim_code).catch((e: unknown) => e);
      assert.ok(err2 instanceof Error && err2.name === 'DuplicateError');
      assert.match((err2 as Error).message, /reg_accounts_sim_class_code/);
      assert.equal(await store.classCodes.get(b.id), null);
      // the account itself never carries the class code
      assert.equal('sim_class_code' in ((await store.accounts.byId(a.id)) ?? {}), false);
    });
    test('class use: student_id null, one row per account, game and day; removing a student keeps it', async () => {
      const store = make();
      const { a, cat1 } = await setup(store);
      const s = await store.students.insert(a.id, fields(cat1), at(1));
      const row = { student_id: null, account_id: a.id, game: 'fire-chief', used_on: '2026-12-10' };
      await store.simUse.record(row);
      await store.simUse.record(row);
      await store.simUse.record({ ...row, game: 'drone' });
      await store.simUse.record({ student_id: s.id, account_id: a.id, game: 'fire-chief', used_on: '2026-12-10' });
      if (isMemoryStore(store)) {
        assert.equal(store.simUseRows().length, 3);
        assert.equal(store.simUseRows().filter((r) => r.student_id === null).length, 2);
        await store.students.remove(s.id);
        assert.equal(store.simUseRows().length, 2);
      }
    });
  });

  describe(`${name}: students`, () => {
    test('insert, list by account, byId, update, remove', async () => {
      const store = make();
      const { a, b, cat1, cat2 } = await setup(store);
      const s1 = await store.students.insert(a.id, fields(cat1), at(1));
      const s2 = await store.students.insert(a.id, fields(cat1, { first_name: 'Maya', team_name: 'Blue', parent_phone: '+9613000000' }), at(2));
      const s3 = await store.students.insert(b.id, fields(cat2), at(3));
      assert.equal(s1.account_id, a.id);
      assert.equal(Date.parse(s1.created_at), at(1).getTime());
      assert.deepEqual((await store.students.list({ accountId: a.id })).map((s) => s.id), [s1.id, s2.id]);
      assert.deepEqual((await store.students.list()).map((s) => s.id), [s1.id, s2.id, s3.id]);
      assert.deepEqual(await store.students.byId(s2.id), s2);
      assert.equal(s2.team_name, 'Blue');
      const changed = await store.students.update(s1.id, fields(cat2, { first_name: 'Rami', team_name: 'Red' }), at(9));
      assert.equal(changed?.first_name, 'Rami');
      assert.equal(changed?.category_id, cat2);
      assert.equal(changed?.created_at, s1.created_at);
      assert.equal(changed && Date.parse(changed.updated_at), at(9).getTime());
      assert.equal(await store.students.update(randomUUID(), fields(cat1), at(9)), null);
      assert.equal(await store.students.remove(s1.id), true);
      assert.equal(await store.students.remove(s1.id), false);
      assert.equal(await store.students.byId(s1.id), null);
    });
    test('the same student in the same category (other case) gives DuplicateError, on insert and on update', async () => {
      const store = make();
      const { a, b, cat1, cat2 } = await setup(store);
      await store.students.insert(a.id, fields(cat1), at(1));
      await assert.rejects(store.students.insert(a.id, fields(cat1, { first_name: 'ALI', last_name: 'haddad' }), at(2)), DuplicateError);
      const other = await store.students.insert(a.id, fields(cat1, { first_name: 'Maya' }), at(3));
      await assert.rejects(store.students.update(other.id, fields(cat1, { first_name: 'ali' }), at(4)), DuplicateError);
      // the store allows the same names in another category, and in another school (the rule lives in logic)
      await store.students.insert(a.id, fields(cat2), at(5));
      await store.students.insert(b.id, fields(cat1), at(6));
      assert.equal((await store.students.list()).length, 4);
    });
  });

  describe(`${name}: payments`, () => {
    test('insert gives pending; list has no receipt_path, byId has it; newest first', async () => {
      const store = make();
      const { a, b } = await setup(store);
      const row1 = paymentRow(a.id);
      const p1 = await store.payments.insert(row1, at(1));
      const p2 = await store.payments.insert(paymentRow(a.id, { amount_cents: 500 }), at(2));
      await store.payments.insert(paymentRow(b.id), at(3));
      assert.equal(p1.id, row1.id);
      assert.equal(p1.status, 'pending');
      assert.equal(p1.review_note, null);
      assert.equal(p1.reviewed_at, null);
      assert.equal('receipt_path' in p1, false);
      const list = await store.payments.list({ accountId: a.id });
      assert.deepEqual(list.map((p) => p.id), [p2.id, p1.id]);
      assert.ok(list.every((p) => !('receipt_path' in p)));
      assert.equal((await store.payments.list()).length, 3);
      const rec = await store.payments.byId(p1.id);
      assert.equal(rec?.receipt_path, row1.receipt_path);
      assert.equal(await store.payments.byId(randomUUID()), null);
    });
    test('review sets the status, the note and reviewed_at; a decision can be changed', async () => {
      const store = make();
      const { a } = await setup(store);
      const p = await store.payments.insert(paymentRow(a.id), at(1));
      const rejected = await store.payments.review(p.id, 'rejected', 'Wrong amount', at(5));
      assert.equal(rejected?.status, 'rejected');
      assert.equal(rejected?.review_note, 'Wrong amount');
      assert.equal(rejected?.reviewed_at && Date.parse(rejected.reviewed_at), at(5).getTime());
      const verified = await store.payments.review(p.id, 'verified', null, at(6));
      assert.equal(verified?.status, 'verified');
      assert.equal(verified?.review_note, null);
      assert.equal(await store.payments.review(randomUUID(), 'verified', null, at(6)), null);
    });
    // Payments received outside the portal (supabase/payments-recorded.sql, route 28).
    test('record gives a verified payment without a receipt, reviewed now, with no note; it is listed like the others', async () => {
      const store = make();
      const { a } = await setup(store);
      const id = randomUUID();
      const p = await store.payments.record({ id, account_id: a.id, method: 'cash', amount_cents: 2000, paid_on: '2026-12-12',
        reference: 'Cash at the training' }, at(3));
      assert.equal(p.id, id);
      assert.equal(p.status, 'verified');
      assert.equal(p.receipt_type, null);
      assert.equal(p.review_note, null);
      assert.equal(p.reviewed_at && Date.parse(p.reviewed_at), at(3).getTime());
      assert.equal(Date.parse(p.created_at), at(3).getTime());
      assert.equal('receipt_path' in p, false);
      assert.deepEqual((await store.payments.list({ accountId: a.id })).map((x) => [x.id, x.receipt_type, x.status]), [[id, null, 'verified']]);
      const rec = await store.payments.byId(id);
      assert.equal(rec?.receipt_path, null);
      assert.equal(rec?.receipt_type, null);
    });
    test('record ignores extra keys (D17): never pending, never a receipt or a note', async () => {
      const store = make();
      const { a } = await setup(store);
      const p = await store.payments.record({ id: randomUUID(), account_id: a.id, method: 'cash', amount_cents: 2000, paid_on: '2026-12-12',
        reference: '', status: 'pending', receipt_path: `${a.id}/x/y.pdf`, receipt_type: 'application/pdf', review_note: 'x' } as never, at(1));
      assert.equal(p.status, 'verified');
      assert.equal(p.receipt_type, null);
      assert.equal(p.review_note, null);
      assert.equal((await store.payments.byId(p.id))?.receipt_path, null);
    });
    test('removeRecorded removes a recorded payment only: a school payment and an unknown id give false and stay as they are', async () => {
      const store = make();
      const { a } = await setup(store);
      const school = await store.payments.insert(paymentRow(a.id), at(1));
      const recorded = await store.payments.record({ id: randomUUID(), account_id: a.id, method: 'omt', amount_cents: 500,
        paid_on: '2026-12-11', reference: '' }, at(2));
      assert.equal(await store.payments.removeRecorded(school.id), false);
      assert.equal(await store.payments.removeRecorded(randomUUID()), false);
      assert.equal(await store.payments.removeRecorded('not-a-uuid'), false);
      assert.equal(await store.payments.removeRecorded(recorded.id), true);
      assert.equal(await store.payments.removeRecorded(recorded.id), false);
      assert.deepEqual((await store.payments.list()).map((x) => x.id), [school.id]);
    });
    test('removeRecorded keeps the id of the payment it removes: removed is true for that id only (eighth review, W8-1)', async () => {
      const store = make();
      const { a } = await setup(store);
      const school = await store.payments.insert(paymentRow(a.id), at(1));
      const recorded = await store.payments.record({ id: randomUUID(), account_id: a.id, method: 'cash', amount_cents: 2500,
        paid_on: '2026-12-11', reference: '' }, at(2));
      assert.equal(await store.payments.removed(recorded.id), false, 'recorded, not removed');
      assert.equal(await store.payments.removeRecorded(school.id), false);
      assert.equal(await store.payments.removed(school.id), false, 'a payment the club sent is never removed, nor kept');
      assert.equal(await store.payments.removeRecorded(randomUUID()), false);
      assert.equal(await store.payments.removeRecorded(recorded.id), true);
      assert.equal(await store.payments.removed(recorded.id), true);
      assert.equal(await store.payments.removed(randomUUID()), false);
      assert.equal(await store.payments.removed('not-a-uuid'), false);
      assert.equal(await store.payments.removeRecorded(recorded.id), false, 'gone');
      assert.equal(await store.payments.removed(recorded.id), true, 'still kept');
    });
    test('removedAmong gives the removed ids of a list, each once (tenth review, S10-1)', async () => {
      const store = make();
      const { a } = await setup(store);
      const school = await store.payments.insert(paymentRow(a.id), at(1));
      const kept = await store.payments.record({ id: randomUUID(), account_id: a.id, method: 'cash', amount_cents: 2000,
        paid_on: '2026-12-11', reference: '' }, at(2));
      const gone = await store.payments.record({ id: randomUUID(), account_id: a.id, method: 'cash', amount_cents: 2500,
        paid_on: '2026-12-11', reference: '' }, at(3));
      assert.deepEqual(await store.payments.removedAmong([]), []);
      assert.deepEqual(await store.payments.removedAmong([school.id, kept.id, gone.id]), []);
      assert.equal(await store.payments.removeRecorded(gone.id), true);
      assert.deepEqual(await store.payments.removedAmong([school.id, kept.id, gone.id, gone.id, randomUUID(), 'not-a-uuid']), [gone.id]);
    });
  });

  describe(`${name}: writes ignore extra keys (D17)`, () => {
    test('accounts.insert', async () => {
      const x = randomUUID();
      const a = await make().accounts.insert({ ...accountRow('demo-school'), id: x, status: 'approved', status_changed_at: T0.toISOString() } as never, T0);
      assert.notEqual(a.id, x);
      assert.equal(a.status, 'pending');
      assert.equal(a.status_changed_at, null);
    });
    test('students.insert and students.update', async () => {
      const store = make();
      const { a, b, cat1 } = await setup(store);
      const x = randomUUID();
      const s = await store.students.insert(a.id, { ...fields(cat1), account_id: b.id, id: x, created_at: '2000-01-01T00:00:00Z' } as never, at(1));
      assert.equal(s.account_id, a.id);
      assert.notEqual(s.id, x);
      assert.equal(Date.parse(s.created_at), at(1).getTime());
      const u = await store.students.update(s.id, { ...fields(cat1, { first_name: 'Maya' }), account_id: b.id } as never, at(2));
      assert.equal(u?.account_id, a.id);
      assert.deepEqual(await store.students.list({ accountId: b.id }), []);
    });
    test('payments.insert', async () => {
      const store = make();
      const { a } = await setup(store);
      const p = await store.payments.insert({ ...paymentRow(a.id), status: 'verified', review_note: 'x', reviewed_at: T0.toISOString() } as never, at(1));
      assert.equal(p.status, 'pending');
      assert.equal(p.review_note, null);
      assert.equal(p.reviewed_at, null);
    });
    test('categories.update', async () => {
      const store = make();
      const [first] = await store.categories.list();
      const patch = { name: 'Renamed', min_age: null, max_age: null, price_cents: 0, active: true, sort_order: 1 };
      const saved = await store.categories.update(first.id, { ...patch, code: 'x', id: randomUUID() } as never, at(1));
      assert.equal(saved?.id, first.id);
      assert.equal(saved?.code, first.code);
      assert.equal((await store.categories.list()).filter((c) => c.code === 'x').length, 0);
    });
  });

  describe(`${name}: list filters`, () => {
    test('a filter without a UUID throws; list() returns every school', async () => {
      const store = make();
      const { a, b, cat1 } = await setup(store);
      await store.students.insert(a.id, fields(cat1), at(1));
      await store.students.insert(b.id, fields(cat1), at(2));
      await store.payments.insert(paymentRow(a.id), at(1));
      await store.payments.insert(paymentRow(b.id), at(2));
      await assert.rejects(store.students.list({ accountId: undefined as never }), /accountId must be a UUID/);
      await assert.rejects(store.payments.list({ accountId: 'abc' }), /accountId must be a UUID/);
      await assert.rejects(store.students.list(null as never), /accountId must be a UUID/);
      assert.equal((await store.students.list()).length, 2);
      assert.equal((await store.payments.list()).length, 2);
    });
  });

  describe(`${name}: receipts`, () => {
    test('put, link, then the file opens until the link expires; after remove it is gone', async (t) => {
      const store = make();
      if (!isMemoryStore(store)) {
        t.skip('demo links are a memory-store feature');
        return;
      }
      const path = `${randomUUID()}/${randomUUID()}/${randomUUID()}.pdf`;
      const bytes = Buffer.from('%PDF-1.7 receipt');
      await store.receipts.put(path, bytes, 'application/pdf');
      bytes.fill(0); // the store keeps its own copy
      const link = await store.receipts.link(path, 120);
      const m = /^\/api\/registration\/demo-receipt\?token=([A-Za-z0-9_-]{43})$/.exec(link);
      assert.ok(m, link);
      const now = new Date();
      assert.deepEqual(store.openDemoReceipt(m[1], now), { bytes: Buffer.from('%PDF-1.7 receipt'), type: 'application/pdf' });
      assert.equal(store.openDemoReceipt(m[1], new Date(now.getTime() + 121_000)), null);
      assert.equal(store.openDemoReceipt('x'.repeat(43), now), null);
      await assert.rejects(store.receipts.put(path, Buffer.from('%PDF-'), 'application/pdf'), /already exists/);
      await store.receipts.remove([path]);
      assert.equal(store.openDemoReceipt(m[1], now), null);
      await assert.rejects(store.receipts.link(path, 120), /not found/);
    });
  });

  describe(`${name}: attempts`, () => {
    test('record, since, remove, clearKey, purge', async () => {
      const store = make();
      const [k1, k2, k3] = [hex64(), hex64(), hex64()];
      const ids = await store.attempts.record([{ scope: 'account', key_hash: k1 }, { scope: 'ip', key_hash: k2 }]);
      assert.equal(ids.length, 2);
      await store.attempts.record([{ scope: 'account', key_hash: k1 }, { scope: 'signup_all', key_hash: k3 }]);
      const from = new Date(Date.now() - 60_000);
      const rows = await store.attempts.since([k1, k2], from);
      assert.equal(rows.filter((r) => r.key_hash === k1).length, 2);
      assert.equal(rows.filter((r) => r.key_hash === k2).length, 1);
      assert.ok(rows.every((r) => Object.keys(r).sort().join() === 'created_at,key_hash'));
      assert.equal((await store.attempts.since([k1], new Date(Date.now() + 60_000))).length, 0);
      await store.attempts.remove(ids);
      assert.equal((await store.attempts.since([k1, k2], from)).length, 1);
      await store.attempts.clearKey(k1);
      assert.equal((await store.attempts.since([k1, k2, k3], from)).length, 1);
      await store.attempts.purge(new Date(Date.now() + 60_000));
      assert.equal((await store.attempts.since([k1, k2, k3], from)).length, 0);
    });
  });
}
