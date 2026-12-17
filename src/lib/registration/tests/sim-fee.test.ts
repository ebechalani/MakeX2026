// Step 2A: the simulator fee reminder and pause. From its stop day (7 days after its approval, never before Monday
// 4 January 2027) the simulator check pauses the codes of an approved club with less than USD 20 verified, and they work
// again once USD 20 or more is verified; the club's page says so from day 5, and the organiser's Accounts tab has the
// WhatsApp texts. End to end on the memory store; every secret is made at run time.
import { beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import AccountsTab, { actionMessage, simFeeLine, simFeeMessage, statusMessage } from '@/app/registration/admin/AccountsTab';
import { POST as simulatorCheckPOST } from '@/app/api/registration/simulator/check/route';
import { POST as studentsPOST } from '@/app/api/registration/students/route';
import { simFeeNotice } from '@/app/registration/dashboard/FeesSummary';
import PaymentsTab from '@/app/registration/dashboard/PaymentsTab';
import StatusScreen from '@/app/registration/dashboard/StatusScreen';
import { WA } from '@/lib/registration/format';
import { resetDemoStore } from '@/lib/registration/server/get-store';
import type { MemoryStore } from '@/lib/registration/server/memory-store';
import { checkSimulatorCode } from '@/lib/registration/server/simulator';
import type { Payment, PaymentMethod, Student } from '@/lib/registration/types';
import {
  approve, demo, jsonReq, quietly, resetRouteEnv, runtimeSimulatorSecret, setStatus, signUp, simulatorReq, type SignedUp,
} from './helpers';
import { account, adminOverview, categories, noop, payment, render, resolved, schoolDashboard, student, textOf } from './page-fixtures';

beforeEach(() => resetRouteEnv());

/** A moment in Beirut (UTC+2 in winter): `beirut('2027-01-04', '00:00')`. */
const beirut = (day: string, hm = '12:00') => new Date(`${day}T${hm}:00+02:00`);
const GAME = 'fire-chief';

interface Club { s: SignedUp; student: string; cls: string }

/** Adds one student through the route; the account must be approved. */
async function addKid(cookie: string): Promise<Student> {
  const drone = (await demo().categories.list()).find((c) => c.code === 'drone');
  const res = await studentsPOST(jsonReq('/api/registration/students', { first_name: 'Kid', last_name: 'Echo', date_of_birth: '2015-03-05',
    category_id: drone?.id, team_name: '', parent_phone: '' }, { cookie }));
  assert.equal(res.status, 201, await res.clone().text());
  return ((await res.json()) as { student: Student }).student;
}

/**
 * An approved club whose row says `stopOn` (written before the approval, which keeps it; null: the approval writes today's
 * date + 7), with its class code and one student code.
 */
async function club(stopOn: string | null = '2026-12-19'): Promise<Club> {
  const s = await signUp({ org_type: 'club' });
  if (stopOn !== null) assert.ok(await demo().accounts.startSimFee(s.id, stopOn));
  await approve(s.id);
  const student = await addKid(s.cookie);
  const cls = await demo().classCodes.get(s.id);
  assert.ok(cls);
  return { s, student: student.sim_code, cls };
}

/** A receipt the club sent (not verified yet), straight into the store. */
async function receipt(store: MemoryStore, accountId: string, cents: number): Promise<Payment> {
  const id = randomUUID();
  return store.payments.insert({ id, account_id: accountId, method: 'omt', amount_cents: cents, paid_on: '2027-01-02', reference: 'OMT 1',
    receipt_path: `${accountId}/${id}/${randomUUID()}.jpg`, receipt_type: 'image/jpeg' }, new Date());
}

/** Money the organiser recorded (verified at once). */
const recorded = (accountId: string, cents: number, method: PaymentMethod = 'cash') =>
  ({ id: randomUUID(), account_id: accountId, method, amount_cents: cents, paid_on: '2027-01-02', reference: '' });

/** Counts the reads of the payments, to show when the check reads them. */
function countPaymentReads(store: MemoryStore): { count: () => number; restore: () => void } {
  const original = store.payments.list;
  let n = 0;
  store.payments.list = async (filter) => { n += 1; return original.call(store.payments, filter); };
  return { count: () => n, restore: () => { store.payments.list = original; } };
}

describe('step 2A: the simulator check pauses the codes of a club whose fee is not paid', () => {
  test('nothing paid: "ok" up to the last day, "paused" from the stop day (4 January 2027 for a club approved by 12 December), both codes', async () => {
    const c = await club('2026-12-19');
    const store = demo();
    for (const code of [c.student, c.cls]) {
      assert.equal(await checkSimulatorCode(store, code, GAME, beirut('2026-12-19')), 'ok', 'the date of the row: no stop before 4 January');
      assert.equal(await checkSimulatorCode(store, code, GAME, beirut('2027-01-03', '23:59')), 'ok', 'the last day');
      assert.equal(await checkSimulatorCode(store, code, GAME, beirut('2027-01-04', '00:00')), 'paused', 'the stop day, from 00:00 in Beirut');
      assert.equal(await checkSimulatorCode(store, code, GAME, beirut('2027-03-01')), 'paused');
    }
    const rows = store.simUseRows();
    assert.equal(rows.filter((r) => r.used_on >= '2027-01-04').length, 0, 'no use row while paused');
    assert.equal(rows.filter((r) => r.used_on === '2027-01-03').length, 2, 'one row for the student, one for the class code');
  });

  test('USD 20 verified reopens the codes at once: a receipt verified, or money recorded; not a receipt waiting, a rejected one or USD 19.99', async () => {
    const store = demo();
    const after = beirut('2027-01-05');
    const a = await club();
    const check = (code: string) => checkSimulatorCode(store, code, GAME, after);
    assert.equal(await check(a.student), 'paused');
    const sent = await receipt(store, a.s.id, 2000);
    assert.equal(await check(a.student), 'paused', 'a receipt waiting to be verified does not count');
    await store.payments.review(sent.id, 'rejected', 'Blurred photo', new Date());
    assert.equal(await check(a.student), 'paused', 'a rejected receipt does not count');
    await store.payments.record(recorded(a.s.id, 1999), new Date());
    assert.equal(await check(a.student), 'paused', 'USD 19.99');
    await store.payments.record(recorded(a.s.id, 1), new Date());
    assert.equal(await check(a.student), 'ok', 'USD 20.00 in two recorded payments');
    assert.equal(await check(a.cls), 'ok');
    const b = await club();
    const big = await receipt(store, b.s.id, 12050);
    assert.equal(await check(b.cls), 'paused');
    await store.payments.review(big.id, 'verified', null, new Date());
    assert.equal(await check(b.cls), 'ok', 'a verified receipt of their registration fees covers the fee');
    assert.equal(await check(b.student), 'ok');
    assert.equal(await check(a.student), 'ok', 'each club its own payments');
  });

  test('a recorded payment that was removed does not count, and when it comes back it is removed again', async () => {
    const store = demo();
    const c = await club();
    const check = () => checkSimulatorCode(store, c.student, GAME, beirut('2027-01-05'));
    const row = recorded(c.s.id, 2000);
    await store.payments.record(row, new Date());
    assert.equal(await check(), 'ok');
    assert.equal(await store.payments.removeRecorded(row.id), true);
    assert.equal(await check(), 'paused');
    await store.payments.record(row, new Date()); // a press of the record window that was still on its way (route 28)
    assert.equal(await check(), 'paused');
    assert.deepEqual(await store.payments.list({ accountId: c.s.id }), [], 'removed again');
  });

  test('the payments are read only from the stop day, and never for the organiser\'s account (fee waived) or a suspended club', async () => {
    const store = demo();
    const c = await club();
    const reads = countPaymentReads(store);
    try {
      assert.equal(await checkSimulatorCode(store, c.student, GAME, beirut('2027-01-03')), 'ok');
      assert.equal(reads.count(), 0, 'before the stop day');
      assert.equal(await checkSimulatorCode(store, c.student, GAME, beirut('2027-01-04')), 'paused');
      assert.equal(reads.count(), 1);
      // the organiser's account: its codes never stop for the fee
      const student = store.students.bySimCode;
      const owner = store.classCodes.owner;
      store.students.bySimCode = async (code) => {
        const o = await student.call(store.students, code);
        return o && { ...o, account: { ...o.account, sim_fee_waived: true } };
      };
      store.classCodes.owner = async (code) => {
        const o = await owner.call(store.classCodes, code);
        return o && { ...o, account: { ...o.account, sim_fee_waived: true } };
      };
      try {
        assert.equal(await checkSimulatorCode(store, c.student, GAME, beirut('2027-03-01')), 'ok');
        assert.equal(await checkSimulatorCode(store, c.cls, GAME, beirut('2027-03-01')), 'ok');
        assert.equal(reads.count(), 1, 'no read for a waived fee');
      } finally {
        store.students.bySimCode = student;
        store.classCodes.owner = owner;
      }
      // suspended: paused whatever it paid, with no read
      await store.payments.record(recorded(c.s.id, 2000), new Date());
      await store.accounts.setStatus(c.s.id, 'suspended', new Date());
      assert.equal(await checkSimulatorCode(store, c.student, GAME, beirut('2027-01-05')), 'paused');
      assert.equal(reads.count(), 1);
      await store.accounts.setStatus(c.s.id, 'approved', new Date());
      assert.equal(await checkSimulatorCode(store, c.student, GAME, beirut('2027-01-05')), 'ok', 'reactivated, and paid');
    } finally {
      reads.restore();
    }
  });

  test('a club approved later has its own 7 days; without a date (the write failed), 7 days from the Beirut day of its approval', async () => {
    const store = demo();
    const late = await club('2027-01-20');
    assert.equal(await checkSimulatorCode(store, late.student, GAME, beirut('2027-01-19', '23:59')), 'ok');
    assert.equal(await checkSimulatorCode(store, late.student, GAME, beirut('2027-01-20', '00:00')), 'paused');
    // no date on the row: approved on 10 January (Beirut) without the route, so nothing writes it
    const s = await signUp();
    await store.accounts.setStatus(s.id, 'approved', beirut('2027-01-10', '09:00'));
    assert.equal((await store.accounts.byId(s.id))?.sim_fee_stop_on, null);
    const kid = await addKid(s.cookie);
    assert.equal(await checkSimulatorCode(store, kid.sim_code, GAME, beirut('2027-01-16', '23:59')), 'ok');
    assert.equal(await checkSimulatorCode(store, kid.sim_code, GAME, beirut('2027-01-17', '00:00')), 'paused');
  });

  test('a club that signed up before the simulator sign-up (no consent recorded) is paused all the same, and records no use', async () => {
    const store = demo();
    const c = await club('2026-12-19');
    const student = store.students.bySimCode;
    const owner = store.classCodes.owner;
    store.students.bySimCode = async (code) => {
      const o = await student.call(store.students, code);
      return o && { ...o, account: { ...o.account, sim_consent_at: null } };
    };
    store.classCodes.owner = async (code) => {
      const o = await owner.call(store.classCodes, code);
      return o && { ...o, account: { ...o.account, sim_consent_at: null } };
    };
    try {
      const rowsBefore = store.simUseRows().length;
      for (const code of [c.student, c.cls]) {
        assert.equal(await checkSimulatorCode(store, code, GAME, beirut('2027-01-04', '00:00')), 'paused');
      }
      await store.payments.record(recorded(c.s.id, 2000), new Date());
      for (const code of [c.student, c.cls]) {
        assert.equal(await checkSimulatorCode(store, code, GAME, beirut('2027-01-04', '09:00')), 'ok');
      }
      assert.equal(store.simUseRows().length, rowsBefore, 'no consent: no use row, paused or not');
    } finally {
      store.students.bySimCode = student;
      store.classCodes.owner = owner;
    }
  });

  test('Reactivate after the stop day does not lift the fee pause: the codes come back once USD 20 is verified', async () => {
    const store = demo();
    const c = await club('2026-12-19');
    mock.timers.enable({ apis: ['Date'], now: beirut('2027-01-02', '10:00') });
    try {
      assert.equal((await setStatus(c.s.id, 'suspended')).status, 200, 'Suspend on 2 January (route 16)');
      mock.timers.setTime(beirut('2027-01-06', '09:00').getTime());
      assert.equal((await setStatus(c.s.id, 'approved')).status, 200, 'Reactivate on 6 January (route 16)');
    } finally {
      mock.timers.reset();
    }
    const row = await store.accounts.byId(c.s.id);
    assert.equal(row?.sim_fee_stop_on, '2026-12-19', 'Reactivate keeps the date');
    assert.equal(row?.status_changed_at, beirut('2027-01-06', '09:00').toISOString());
    assert.equal(await checkSimulatorCode(store, c.cls, GAME, beirut('2027-01-06', '09:05')), 'paused');
    assert.equal(await checkSimulatorCode(store, c.student, GAME, beirut('2027-01-06', '09:05')), 'paused');
    await store.payments.record(recorded(c.s.id, 2000), new Date());
    assert.equal(await checkSimulatorCode(store, c.cls, GAME, beirut('2027-01-06', '09:10')), 'ok');
  });

  test('an approved club whose date write failed gets it from its approval day before a suspension: Reactivate starts no new 7 days', async () => {
    const store = demo();
    const s = await signUp({ org_type: 'club' });
    await store.accounts.setStatus(s.id, 'approved', beirut('2026-12-20', '09:00')); // approved without the route: no date on the row
    const kid = await addKid(s.cookie);
    mock.timers.enable({ apis: ['Date'], now: beirut('2027-01-05', '10:00') });
    try {
      const res = await setStatus(s.id, 'suspended');
      assert.equal(res.status, 200);
      const sent = (await res.json()) as { account: { status: string; sim_fee_stop_on: string | null } };
      assert.deepEqual([sent.account.status, sent.account.sim_fee_stop_on], ['suspended', '2026-12-27'],
        'the answer that the text after Suspend is built from');
      assert.equal((await store.accounts.byId(s.id))?.sim_fee_stop_on, '2026-12-27', 'approved on 20 December: + 7 days');
      mock.timers.setTime(beirut('2027-01-08', '10:00').getTime());
      assert.equal((await setStatus(s.id, 'approved')).status, 200, 'Reactivate');
    } finally {
      mock.timers.reset();
    }
    assert.equal((await store.accounts.byId(s.id))?.sim_fee_stop_on, '2026-12-27', 'kept: no 7 new days from the reactivation');
    assert.equal(await checkSimulatorCode(store, kid.sim_code, GAME, beirut('2027-01-08', '10:05')), 'paused');
    // an account never approved gets no date: its 7 days start at its approval
    const p = await signUp();
    mock.timers.enable({ apis: ['Date'], now: beirut('2027-01-05', '10:00') });
    try {
      assert.equal((await setStatus(p.id, 'rejected')).status, 200);
      assert.equal((await store.accounts.byId(p.id))?.sim_fee_stop_on, null, 'rejected before any approval');
      mock.timers.setTime(beirut('2027-01-10', '10:00').getTime());
      assert.equal((await setStatus(p.id, 'approved')).status, 200);
    } finally {
      mock.timers.reset();
    }
    assert.equal((await store.accounts.byId(p.id))?.sim_fee_stop_on, '2027-01-17', 'approved on 10 January: + 7 days');
    // a second Approve (from a row loaded before the first) keeps the approval day too
    const twice = await signUp();
    await store.accounts.setStatus(twice.id, 'approved', beirut('2026-12-20', '09:00'));
    mock.timers.enable({ apis: ['Date'], now: beirut('2027-01-08', '10:00') });
    try {
      assert.equal((await setStatus(twice.id, 'approved')).status, 200);
    } finally {
      mock.timers.reset();
    }
    assert.equal((await store.accounts.byId(twice.id))?.sim_fee_stop_on, '2026-12-27', 'a second approval keeps the first day');
    // a dated account is left as it is, and a failed write stops nothing
    const other = await club('2026-12-19');
    const t = await signUp();
    await store.accounts.setStatus(t.id, 'approved', beirut('2026-12-20', '09:00'));
    const start = store.accounts.startSimFee;
    let writes = 0;
    store.accounts.startSimFee = async () => { writes += 1; throw new Error('accounts update: timeout'); };
    try {
      assert.equal((await setStatus(other.s.id, 'suspended')).status, 200);
      assert.equal(writes, 0, 'the date is already there');
      const { value, logged } = await quietly(() => setStatus(t.id, 'rejected'));
      assert.equal(value.status, 200, 'the status change goes on');
      assert.equal((await store.accounts.byId(t.id))?.status, 'rejected');
      assert.deepEqual(logged, ['[registration] simulator fee date not written: accounts update: timeout']);
    } finally {
      store.accounts.startSimFee = start;
    }
    // a failed read of the account stops nothing either, and says that the date was not checked
    const byId = store.accounts.byId;
    let reads = 0;
    store.accounts.byId = async (id: string) => {
      reads += 1;
      if (reads === 1) throw new Error('account lookup: timeout');
      return byId.call(store.accounts, id);
    };
    const u = await signUp();
    mock.timers.enable({ apis: ['Date'], now: beirut('2026-12-17', '10:00') });
    try {
      const { value, logged } = await quietly(() => setStatus(u.id, 'approved'));
      assert.equal(value.status, 200);
      assert.deepEqual(logged, ['[registration] simulator fee date not checked: account lookup: timeout']);
    } finally {
      mock.timers.reset();
      store.accounts.byId = byId;
    }
    const approvedU = await store.accounts.byId(u.id);
    assert.deepEqual([approvedU?.status, approvedU?.sim_fee_stop_on], ['approved', '2026-12-24'], 'the approval writes its date');
    // the exception in the README: rejected without its date, it gets 7 days from its next approval
    mock.timers.enable({ apis: ['Date'], now: beirut('2027-01-10', '10:00') });
    try {
      assert.equal((await setStatus(t.id, 'approved')).status, 200);
    } finally {
      mock.timers.reset();
    }
    assert.equal((await store.accounts.byId(t.id))?.sim_fee_stop_on, '2027-01-17');
  });

  test('a failed read of the payments: the class plays ("ok", with its use row) and the log line names no code', async () => {
    const store = demo();
    const c = await club();
    for (const [name, fail] of [
      ['list', () => { store.payments.list = async () => { throw new Error('payments list: timeout'); }; }],
      ['removedAmong', () => { store.payments.removedAmong = async () => { throw new Error('payments removed: connection lost'); }; }],
    ] as const) {
      const list = store.payments.list;
      const removedAmong = store.payments.removedAmong;
      await store.payments.record(recorded(c.s.id, 500), new Date()); // a recorded payment, so that the removed ones are read
      fail();
      try {
        const { value, logged } = await quietly(() => checkSimulatorCode(store, c.student, GAME, beirut('2027-01-05')));
        assert.equal(value, 'ok', name);
        assert.equal(logged.length, 1, name);
        assert.match(logged[0], /^\[registration\] simulator fee not checked: payments (list: timeout|removed: connection lost)$/);
        assert.ok(logged.every((line) => !line.includes(c.student) && !line.includes(c.cls)));
      } finally {
        store.payments.list = list;
        store.payments.removedAmong = removedAmong;
      }
    }
    assert.ok(store.simUseRows().some((r) => r.used_on === '2027-01-05'), 'the use row of the class that played');
  });

  test('a database without recorded payments (payments-recorded.sql not run): verified receipts reopen the codes, nothing is logged', async () => {
    resetDemoStore({ recordedPayments: false });
    const store = demo();
    const c = await club();
    const sent = await receipt(store, c.s.id, 2000);
    const { value: before } = await quietly(() => checkSimulatorCode(store, c.student, GAME, beirut('2027-01-05')));
    assert.equal(before, 'paused');
    await store.payments.review(sent.id, 'verified', null, new Date());
    const { value, logged } = await quietly(() => checkSimulatorCode(store, c.student, GAME, beirut('2027-01-05')));
    assert.equal(value, 'ok');
    assert.deepEqual(logged, []);
  });

  test('route 25 answers "paused" from the stop day, and "ok" again once the money is recorded: the same one word, nothing else', async () => {
    const c = await club();
    const secret = runtimeSimulatorSecret();
    process.env.SIMULATOR_CHECK_SECRET = secret;
    const call = async (code: string) => (await simulatorCheckPOST(simulatorReq({ code, game: GAME }, `Bearer ${secret}`))).text();
    mock.timers.enable({ apis: ['Date'], now: beirut('2027-01-04', '08:00') });
    try {
      assert.equal(await call(c.student), '{"verdict":"paused"}');
      assert.equal(await call(c.cls), '{"verdict":"paused"}');
      await demo().payments.record(recorded(c.s.id, 2000), new Date());
      assert.equal(await call(c.student), '{"verdict":"ok"}');
      assert.equal(await call(c.cls), '{"verdict":"ok"}');
    } finally {
      mock.timers.reset();
    }
    // on the real clock: a club approved today has 7 days, and nothing paid is "ok" until then
    const fresh = await club(null);
    assert.equal(await call(fresh.student), '{"verdict":"ok"}');
    assert.equal(await call(fresh.cls), '{"verdict":"ok"}');
  });
});

describe('step 2A: the club\'s page', () => {
  const on = (today: string, d: ReturnType<typeof schoolDashboard>) => ({ ...d, window: { ...d.window, today } });
  const early = account(1, { sim_fee_stop_on: '2026-12-19' });
  const dash = (opts: Parameters<typeof schoolDashboard>[0] = {}) => schoolDashboard({ account: early, classCode: 'TESTC2AS', ...opts });
  const WHERE = 'The payment details are in the Fees & payments tab; send your receipt there.';
  const eur = (d: ReturnType<typeof schoolDashboard>) => ({ ...d, settings: { ...d.settings, currency: 'EUR' as const } });
  const STUDENTS = 'On the simulators, your students see "This code is paused for now".';

  test('the reminder from day 5 (17 December for the clubs approved by 12 December) to the last day, with the two dates', () => {
    assert.equal(simFeeNotice(on('2026-12-16', dash())), null, 'before day 5');
    const remind = { tone: 'warning', text: 'Simulator fee: USD 20.00 to pay by Sunday 3 January 2027. If your payment is not verified by '
      + "then, your class code and your students' simulator codes are paused from Monday 4 January 2027 until MakeX Lebanon verifies "
      + 'it. The payment details are in the Fees & payments tab: send your receipt there early, so that it can be verified in time.' };
    assert.deepEqual(simFeeNotice(on('2026-12-17', dash())), remind);
    assert.deepEqual(simFeeNotice(on('2027-01-03', dash())), remind);
    assert.ok(simFeeNotice(on('2026-12-17', dash({ classCode: null })))?.text.includes(
      "by then, your students' simulator codes are paused from"), 'no class code in the database');
    const part = simFeeNotice(on('2026-12-20', dash({ payments: [payment(1, 1, { amount_cents: 800, status: 'verified' })] })));
    assert.ok(part?.text.startsWith('Simulator fee: USD 20.00 to pay by Sunday 3 January 2027 (USD 8.00 verified so far). If your '
      + 'payment is not verified by then'), part?.text);
    assert.equal(simFeeNotice(on('2026-12-20', dash({ payments: [payment(1, 1, { amount_cents: 1999 })] })))?.tone, 'warning',
      'USD 19.99 sent: still the reminder');
  });

  test('a club approved on 13 December (row 20 December): its reminder from 18 December, not on 17 December', () => {
    const d = (today: string) => on(today, schoolDashboard({ account: account(1, { sim_fee_stop_on: '2026-12-20' }), classCode: 'TESTC2AS' }));
    assert.equal(simFeeNotice(d('2026-12-17')), null);
    assert.equal(simFeeNotice(d('2026-12-18'))?.tone, 'warning');
    assert.ok(simFeeNotice(d('2026-12-18'))?.text.startsWith('Simulator fee: USD 20.00 to pay by Sunday 3 January 2027.'));
  });

  test('receipts sent that make up the fee: a blue note up to the last day that they wait to be verified, with the two days', () => {
    const waiting = { tone: 'info', text: 'Your payment is waiting to be verified by MakeX Lebanon. If the simulator fee (USD 20.00) is not '
      + "verified by Sunday 3 January 2027, your class code and your students' simulator codes are paused from Monday 4 January 2027 "
      + 'until it is.' };
    assert.deepEqual(simFeeNotice(on('2026-12-20', dash({ payments: [payment(1, 1, { amount_cents: 2000 })] }))), waiting);
    assert.deepEqual(simFeeNotice(on('2027-01-03', dash({ payments: [payment(1, 1, { amount_cents: 2000 })] }))), waiting, 'the last day');
    assert.deepEqual(simFeeNotice(on('2026-12-20', dash({ payments: [payment(1, 1, { amount_cents: 1000, status: 'verified' }),
      payment(2, 1, { amount_cents: 1000 })] }))), waiting, 'USD 10 verified and USD 10 waiting');
    assert.equal(simFeeNotice(on('2026-12-16', dash({ payments: [payment(1, 1, { amount_cents: 2000 })] }))), null, 'before day 5');
    assert.ok(simFeeNotice(on('2026-12-20', dash({ classCode: null, payments: [payment(1, 1, { amount_cents: 2000 })] })))?.text.endsWith(
      "verified by Sunday 3 January 2027, your students' simulator codes are paused from Monday 4 January 2027 until it is."));
    assert.ok(simFeeNotice(eur(on('2026-12-20', dash({ payments: [payment(1, 1, { amount_cents: 2000 })] }))))?.text.includes(
      'If the simulator fee (EUR 20.00) is not verified by Sunday 3 January 2027'), 'in the currency of the settings');
  });

  test('from the stop day: the red notice that the codes are paused until the payment is verified', () => {
    const paused = { tone: 'error', text: "Your class code and your students' simulator codes are paused: the simulator fee (USD 20.00) is "
      + 'not verified as paid, and its last day, Sunday 3 January 2027, has passed. They work again as soon as MakeX Lebanon verifies your '
      + `payment. ${WHERE} ${STUDENTS}` };
    assert.deepEqual(simFeeNotice(on('2027-01-04', dash())), paused);
    assert.deepEqual(simFeeNotice(on('2027-05-01', dash())), paused);
    const waiting = { tone: 'error', text: "Your class code and your students' simulator codes are paused until MakeX Lebanon verifies the "
      + `receipt you sent for the simulator fee (USD 20.00). ${STUDENTS}` };
    assert.deepEqual(simFeeNotice(on('2027-01-04', dash({ payments: [payment(1, 1, { amount_cents: 2000 })] }))), waiting);
    assert.ok(simFeeNotice(on('2027-01-04', dash({ classCode: null })))?.text.startsWith("Your students' simulator codes are paused: "));
    assert.ok(simFeeNotice(on('2027-01-04', dash({ payments: [payment(1, 1, { amount_cents: 1500, status: 'verified' })] })))?.text.includes(
      'is not verified as paid (USD 15.00 verified so far), and its last day, Sunday 3 January 2027, has passed. They work again'));
    assert.deepEqual(simFeeNotice(on('2027-01-04', dash({ payments: [payment(1, 1, { amount_cents: 2000, status: 'rejected',
      review_note: 'Blurred photo' })] }))), paused, 'a rejected receipt: not verified as paid');
    assert.deepEqual(simFeeNotice(on('2027-01-04', dash({ payments: [payment(1, 1, { amount_cents: 500 })] }))), paused,
      'a receipt of USD 5 waiting does not make up the fee');
  });

  test('nothing once USD 20 or more is verified (recorded payments included), and nothing for the organiser\'s account', () => {
    for (const today of ['2026-12-17', '2027-01-04', '2027-06-01']) {
      assert.equal(simFeeNotice(on(today, dash({ payments: [payment(1, 1, { amount_cents: 2000, status: 'verified' })] }))), null, today);
      assert.equal(simFeeNotice(on(today, dash({ payments: [payment(1, 1, { amount_cents: 2000, status: 'verified', receipt_type: null })] }))),
        null, today);
      assert.equal(simFeeNotice(on(today, schoolDashboard({ account: account(1, { sim_fee_waived: true }) }))), null, today);
    }
  });

  test('a club approved on 13 January: its own day 5 and stop day', () => {
    const later = (today: string) => on(today, schoolDashboard({ account: account(1, { sim_fee_stop_on: '2027-01-20' }), classCode: 'TESTC2AS' }));
    assert.equal(simFeeNotice(later('2027-01-17')), null);
    assert.ok(simFeeNotice(later('2027-01-18'))?.text.startsWith('Simulator fee: USD 20.00 to pay by Tuesday 19 January 2027. If your payment '
      + "is not verified by then, your class code and your students' simulator codes are paused from Wednesday 20 January 2027 until"));
    assert.equal(simFeeNotice(later('2027-01-20'))?.tone, 'error');
  });

  test('the page shows the notice above the tabs, before the registration window notice, as static text', () => {
    const page = readFileSync(join(process.cwd(), 'src/app/registration/dashboard/page.tsx'), 'utf8');
    assert.ok(page.includes('const feeBanner = simFeeNotice(data);'));
    const fee = page.indexOf('{feeBanner && <Notice tone={feeBanner.tone} live={false}>');
    assert.ok(fee > 0 && fee < page.indexOf('{banner && <Notice') && page.indexOf('{banner && <Notice') < page.indexOf('<Tabs name="school"'));
    assert.equal(page.indexOf('<span className="break-words">{feeBanner.text}</span></Notice>}'),
      fee + '{feeBanner && <Notice tone={feeBanner.tone} live={false}>'.length, 'the text of the notice inside it');
  });

  test('How to pay names the simulator fee while no registration has a price (its codes are paused from the stop day all the same)', () => {
    const howToPay = (d: ReturnType<typeof schoolDashboard>) =>
      /<h2 class="[^"]*">How to pay<\/h2><p class="mt-2 text-sm text-white\/80">([^<]*)<\/p>/.exec(
        render(h(PaymentsTab, { data: d, reload: async () => null, notify: noop })))?.[1];
    const unpriced = (opts: Parameters<typeof schoolDashboard>[0] = {}) =>
      dash({ cats: categories(), students: [student(1, 1, 'drone'), student(2, 1, 'drone')], ...opts });
    const REST = 'The rest of the amount to pay will appear here when MakeX Lebanon sets the prices.';
    const byLast = `The simulator fee of USD 20.00 is due by Sunday 3 January 2027. ${REST}`;
    assert.equal(howToPay(on('2026-12-20', unpriced())), byLast);
    assert.equal(howToPay(on('2027-01-03', unpriced())), byLast, 'the last day');
    assert.equal(howToPay(on('2027-01-05', unpriced({ payments: [payment(1, 1, { amount_cents: 500, status: 'verified' })] }))),
      `The simulator fee of USD 20.00 is due now (USD 5.00 verified so far). ${REST}`);
    // a club approved on 13 January: its own last day
    const later = account(1, { sim_fee_stop_on: '2027-01-20' });
    assert.equal(howToPay(on('2027-01-19', unpriced({ account: later }))), `The simulator fee of USD 20.00 is due by Tuesday 19 January 2027. ${REST}`);
    assert.equal(howToPay(on('2027-01-20', unpriced({ account: later }))), `The simulator fee of USD 20.00 is due now. ${REST}`);
    assert.equal(howToPay(eur(on('2026-12-20', unpriced()))), `The simulator fee of EUR 20.00 is due by Sunday 3 January 2027. ${REST}`);
    const wait = 'The prices are not set yet. The amount to pay will appear here when MakeX Lebanon sets them.';
    assert.equal(howToPay(on('2026-12-20', unpriced({ payments: [payment(1, 1, { amount_cents: 2000 })] }))), wait, 'a receipt makes it up');
    assert.equal(howToPay(on('2026-12-20', unpriced({ payments: [payment(1, 1, { amount_cents: 2000, status: 'verified' })] }))), wait);
    assert.equal(howToPay(on('2026-12-20', schoolDashboard({ account: account(1, { sim_fee_waived: true }), cats: categories(),
      students: [student(1, 1, 'drone')] }))), wait, "the organiser's account");
  });
});

describe('step 2A: the organiser\'s Accounts tab and WhatsApp texts', () => {
  const ORIGIN = 'https://make-x2026.vercel.app';
  test('the reminder and the "codes paused" texts', () => {
    const a = account(1);
    assert.equal(WA.simFeeReminder(a, ORIGIN, 'USD', 0, '2027-01-03', '2027-01-04'), 'Hello Rana Testperson, a reminder from MakeX '
      + 'Lebanon: the simulator fee of Test School 1 is USD 20.00, to pay by Sunday 3 January 2027. If your payment is not verified by then, '
      + "your class code and your students' simulator codes are paused from Monday 4 January 2027 until it is. If you register "
      + 'students, it is deducted from your registration fees; if not, it is the price of simulator access. The payment details are in '
      + `the Fees & payments tab of your team portal (${ORIGIN}/registration/login), where you can send the receipt. Please send it `
      + 'early, so that it can be verified in time. Thank you. MakeX Lebanon');
    assert.ok(WA.simFeeReminder(a, ORIGIN, 'EUR', 800, '2027-01-03', '2027-01-04', false).includes("is EUR 20.00 (EUR 8.00 verified so "
      + "far), to pay by Sunday 3 January 2027. If your payment is not verified by then, your students' simulator codes"));
    assert.equal(WA.simFeePaused(a, ORIGIN, 'USD', 0, '2027-01-03'), 'Hello Rana Testperson, the simulator fee of Test School 1 '
      + '(USD 20.00) is not verified as paid, and its last day, Sunday 3 January 2027, has passed, so your class code and your students\' '
      + 'simulator codes are paused. They work again as soon as your payment is verified. The payment details are in the Fees & payments '
      + `tab of your team portal (${ORIGIN}/registration/login), where you can send the receipt. Thank you. MakeX Lebanon`);
    assert.ok(WA.simFeePaused(a, ORIGIN, 'USD', 1500, '2027-01-03', false).includes('is not verified as paid (USD 15.00 verified so far), '
      + "and its last day, Sunday 3 January 2027, has passed, so your students' simulator codes are paused."));
  });

  test('the approval WhatsApp text of a row names the last day of the club page (never before 3 January 2027)', () => {
    const status = (acc: ReturnType<typeof account>, today: string) => {
      const data = adminOverview([acc], [], []);
      const html = render(h(AccountsTab, { reload: resolved, notify: noop, view: { filter: 'all' as const, query: '' }, onView: noop,
        data: { ...data, window: { ...data.window, today } } }));
      const m = /href="https:\/\/wa\.me\/\d+\?text=([^"]*)"[^>]*>WhatsApp<\/a>/.exec(html);
      return decodeURIComponent((m?.[1] ?? '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&'));
    };
    assert.ok(status(account(1, { sim_fee_stop_on: '2026-12-19' }), '2026-12-20').includes('to pay by Sunday 3 January 2027.'));
    assert.equal(status(account(1, { sim_fee_stop_on: '2026-12-19' }), '2027-01-04').includes('to pay by'), false, 'past: left out');
    assert.ok(status(account(1, { sim_fee_stop_on: '2027-01-12' }), '2027-01-05').includes('to pay by Monday 11 January 2027.'));
    // no date on the row (the write failed at approval): 7 days from the Beirut day of the approval
    assert.ok(status(account(1, { status_changed_at: '2027-01-10T08:00:00Z' }), '2027-01-10').includes('to pay by Saturday 16 January 2027.'));
  });

  test('simFeeMessage: only for an approved club that has not paid and has no receipt waiting that makes up the fee', () => {
    const a = account(1, { sim_fee_stop_on: '2026-12-19' });
    const s = (verified_cents: number, pending_cents = 0) => ({ verified_cents, pending_cents });
    const reminder = WA.simFeeReminder(a, ORIGIN, 'USD', 0, '2027-01-03', '2027-01-04', true);
    assert.equal(simFeeMessage(a, s(0), ORIGIN, 'USD', '2026-12-03', true), reminder, 'also before day 5');
    assert.equal(simFeeMessage(a, null, ORIGIN, 'USD', '2027-01-03', true), reminder, 'no statement: nothing paid');
    assert.equal(simFeeMessage(a, s(0), ORIGIN, 'USD', '2027-01-04', true), WA.simFeePaused(a, ORIGIN, 'USD', 0, '2027-01-03', true));
    assert.equal(simFeeMessage(a, s(500, 1000), ORIGIN, 'USD', '2027-01-04', false), WA.simFeePaused(a, ORIGIN, 'USD', 500, '2027-01-03', false));
    assert.equal(simFeeMessage(a, s(2000), ORIGIN, 'USD', '2027-01-04', true), null, 'paid');
    assert.equal(simFeeMessage(a, s(500, 1500), ORIGIN, 'USD', '2027-01-04', true), null, 'a receipt to verify makes it up');
    assert.equal(simFeeMessage({ ...a, status: 'suspended' }, s(0), ORIGIN, 'USD', '2027-01-04', true), null, 'suspended');
    assert.equal(simFeeMessage({ ...a, sim_fee_waived: true }, s(0), ORIGIN, 'USD', '2027-01-04', true), null, 'waived');
    // what is verified, the currency and the class code go into both texts
    assert.equal(simFeeMessage(a, s(800), ORIGIN, 'EUR', '2026-12-20', false),
      WA.simFeeReminder(a, ORIGIN, 'EUR', 800, '2027-01-03', '2027-01-04', false));
    assert.equal(simFeeMessage(a, s(800), ORIGIN, 'EUR', '2027-01-04', false), WA.simFeePaused(a, ORIGIN, 'EUR', 800, '2027-01-03', false));
  });

  test('approval and suspension texts and the simulator fee: they never promise the codes with the account alone', () => {
    const a = account(1, { sim_fee_stop_on: '2026-12-19' });
    const w = (today: string) => ({ open: true, reason: 'open' as const, closing_date: null, today });
    const st = (verified_cents: number, pending_cents = 0) => ({ verified_cents, pending_cents });
    const still = "Your class code and your students' simulator codes stay paused until the simulator fee (USD 20.00) is verified. The "
      + 'payment details are in the Fees & payments tab, where you can send the receipt.';
    assert.equal(WA.simFeeStillPaused('USD', 0, false), still);
    assert.equal(WA.simFeeStillPaused('EUR', 500, false, false), "Your students' simulator codes stay paused until the simulator fee "
      + '(EUR 20.00) is verified (EUR 5.00 verified so far). The payment details are in the Fees & payments tab, where you can send the receipt.');
    assert.equal(WA.simFeeStillPaused('USD', 0, true), "Your class code and your students' simulator codes stay paused until MakeX Lebanon "
      + 'verifies the receipt you sent for the simulator fee (USD 20.00).');
    const due = 'The simulator fee (USD 20.00) is due by Sunday 3 January 2027. If your payment is not verified by then, your class code and '
      + "your students' simulator codes are paused from Monday 4 January 2027 until it is. The payment details are in the Fees & payments "
      + 'tab, where you can send the receipt.';
    assert.equal(WA.simFeeDue('USD', 0, '2027-01-03', '2027-01-04'), due);
    assert.equal(WA.simFeeDue('EUR', 500, '2027-01-03', '2027-01-04', false), 'The simulator fee (EUR 20.00) is due by Sunday 3 January 2027 '
      + "(EUR 5.00 verified so far). If your payment is not verified by then, your students' simulator codes are paused from Monday 4 "
      + 'January 2027 until it is. The payment details are in the Fees & payments tab, where you can send the receipt.');

    // after Reactivate from the stop day: the approval text and that the codes stay paused
    const approved = (acc: typeof a, today: string, lastDay: string | null, currency = 'USD', classCode = true) =>
      WA.approved(acc, ORIGIN, w(today), currency, lastDay, classCode);
    assert.equal(statusMessage(a, ORIGIN, w('2027-01-06'), 'USD', true, st(0), true), `${approved(a, '2027-01-06', null)} ${still}`);
    assert.equal(statusMessage(a, ORIGIN, w('2027-01-06'), 'USD', true, null, true), `${approved(a, '2027-01-06', null)} ${still}`, 'no statement');
    assert.equal(statusMessage(a, ORIGIN, w('2027-01-06'), 'EUR', false, st(500), true),
      `${approved(a, '2027-01-06', null, 'EUR', false)} ${WA.simFeeStillPaused('EUR', 500, false, false)}`);
    assert.equal(statusMessage(a, ORIGIN, w('2027-01-06'), 'USD', true, st(500, 1500), true),
      `${approved(a, '2027-01-06', null)} ${WA.simFeeStillPaused('USD', 500, true)}`, 'a receipt waiting makes it up: not asked again');
    assert.equal(statusMessage(a, ORIGIN, w('2027-01-06'), 'USD', true, st(0)), `${approved(a, '2027-01-06', '2027-01-03')} ${still}`,
      'the approval text of the row');
    // after Reactivate before the stop day, not paid: its last day and stop day again; else the approval text alone
    assert.equal(statusMessage(a, ORIGIN, w('2027-01-03'), 'USD', true, st(0), true), `${approved(a, '2027-01-03', null)} ${due}`);
    assert.equal(statusMessage(a, ORIGIN, w('2027-01-03'), 'EUR', false, st(500), true),
      `${approved(a, '2027-01-03', null, 'EUR', false)} ${WA.simFeeDue('EUR', 500, '2027-01-03', '2027-01-04', false)}`);
    assert.equal(statusMessage(a, ORIGIN, w('2027-01-03'), 'USD', true, st(0, 2000), true), approved(a, '2027-01-03', null), 'receipt waiting');
    assert.equal(statusMessage(a, ORIGIN, w('2027-01-03'), 'USD', true, st(0)), approved(a, '2027-01-03', '2027-01-03'), 'the row: no sentence');
    assert.equal(statusMessage(a, ORIGIN, w('2027-01-06'), 'USD', true, st(2000), true), approved(a, '2027-01-06', null), 'paid');
    const own = { ...a, sim_fee_waived: true };
    assert.equal(statusMessage(own, ORIGIN, w('2027-01-06'), 'USD', true, st(0), true), approved(own, '2027-01-06', null), 'fee waived');
    // a club approved on 13 January: its own days
    const later = account(1, { sim_fee_stop_on: '2027-01-20' });
    assert.equal(statusMessage(later, ORIGIN, w('2027-01-19'), 'USD', true, st(0), true),
      `${approved(later, '2027-01-19', null)} ${WA.simFeeDue('USD', 0, '2027-01-19', '2027-01-20')}`);
    assert.equal(statusMessage(later, ORIGIN, w('2027-01-19'), 'USD', true, st(0)), approved(later, '2027-01-19', '2027-01-19'));
    assert.equal(statusMessage(later, ORIGIN, w('2027-01-20'), 'USD', true, st(0), true), `${approved(later, '2027-01-20', null)} ${still}`);

    // suspension: from the stop day, the codes come back with the account and the fee; before it, the two days
    const off = { ...a, status: 'suspended' as const };
    const susp = 'Hello Rana Testperson, the MakeX Lebanon Registration 2027 account of Test School 1 is suspended. Your class code and your '
      + "students' simulator codes are paused until the account is active again";
    assert.equal(statusMessage(off, ORIGIN, w('2027-01-06'), 'USD', true, st(0)), `${susp} and its simulator fee is verified. Please contact us.`);
    assert.equal(statusMessage(off, ORIGIN, w('2027-01-03'), 'USD', true, st(0)), `${susp}. If the simulator fee (USD 20.00) is not verified `
      + 'by Sunday 3 January 2027, they are paused from Monday 4 January 2027 until it is, even once the account is active again. Please contact us.');
    assert.equal(statusMessage(off, ORIGIN, w('2027-01-03'), 'EUR', false, st(0, 2000)), WA.suspended(off, false,
      { paused: false, currency: 'EUR', lastDay: '2027-01-03', stopDay: '2027-01-04' }), 'a receipt waiting: the condition still holds');
    assert.ok(WA.suspended(off, false, { paused: false, currency: 'EUR', lastDay: '2027-01-03', stopDay: '2027-01-04' })
      .includes("Your students' simulator codes are paused until the account is active again. If the simulator fee (EUR 20.00) is not"));
    assert.equal(statusMessage(off, ORIGIN, w('2027-01-06'), 'USD', false, st(2000)), WA.suspended(off, false), 'paid: no fee words');
    assert.equal(statusMessage({ ...off, sim_fee_waived: true }, ORIGIN, w('2027-01-06'), 'USD', true, st(0)),
      WA.suspended({ ...off, sim_fee_waived: true }, true), 'fee waived');
    assert.equal(WA.suspended(off, false), 'Hello Rana Testperson, the MakeX Lebanon Registration 2027 account of Test School 1 is '
      + "suspended. Your students' simulator codes are paused until the account is active again. Please contact us.");
    const undated = { ...off, sim_fee_stop_on: null, status_changed_at: '2027-01-02T08:00:00.000Z' };
    assert.equal(statusMessage(undated, ORIGIN, w('2027-01-03'), 'USD', true, st(0)), WA.suspended(undated, true), 'no date: Reactivate starts 7 days');
    assert.equal(statusMessage(undated, ORIGIN, w('2027-02-01'), 'USD', true, st(0)), WA.suspended(undated, true), 'no date, long after');
    const notYet = { text: 'Simulator fee: not paid yet (7 days from its reactivation)', tone: 'wait' };
    assert.deepEqual(simFeeLine(undated, st(0), '2027-01-03'), notYet, 'the line of the row names no day either');
    assert.deepEqual(simFeeLine(undated, st(500), '2027-02-01'), notYet, 'long after: no "(codes paused)" for the fee');
    assert.deepEqual(simFeeLine(undated, null, '2027-02-01'), notYet);
    assert.deepEqual(simFeeLine(undated, st(500, 1500), '2027-02-01'), { text: 'Simulator fee: receipt to verify', tone: 'wait' });
    assert.deepEqual(simFeeLine(undated, st(2000), '2027-02-01'), { text: 'Simulator fee: paid', tone: 'paid' });
    assert.deepEqual(simFeeLine({ ...undated, sim_fee_waived: true }, st(0), '2027-02-01'), { text: 'Simulator fee: none', tone: 'none' });
    assert.deepEqual(simFeeLine(off, st(0), '2027-01-06'), { text: 'Simulator fee: not paid, last day was 3 January 2027 (codes paused)',
      tone: 'late' }, 'with its date: its days');
    assert.deepEqual(simFeeLine({ ...undated, status: 'approved' }, st(0), '2027-01-03'),
      { text: 'Simulator fee: not paid yet, last day 8 January 2027', tone: 'wait' }, 'approved without its date: from its last status change');
    const laterOff = { ...later, status: 'suspended' as const };
    assert.equal(statusMessage(laterOff, ORIGIN, w('2027-01-19'), 'USD', true, st(0)),
      WA.suspended(laterOff, true, { paused: false, currency: 'USD', lastDay: '2027-01-19', stopDay: '2027-01-20' }));
    assert.equal(statusMessage(laterOff, ORIGIN, w('2027-01-20'), 'USD', true, st(0)), WA.suspended(laterOff, true, { paused: true }));
  });

  test('the text offered after an action carries what is verified for the account in the overview (actionMessage)', () => {
    const before = account(1, { status: 'suspended', sim_fee_stop_on: '2026-12-19' });
    const data = (today: string, payments: ReturnType<typeof payment>[]) => {
      const d = adminOverview([before], [], payments, undefined, { [before.id]: 'TESTC2AS' });
      return { ...d, window: { ...d.window, today } };
    };
    const re = { ...before, status: 'approved' as const };
    const w6 = data('2027-01-06', []).window;
    const plain = WA.approved(re, ORIGIN, w6, 'USD', null, true);
    assert.equal(actionMessage(re, data('2027-01-06', [payment(1, 1, { amount_cents: 2000, status: 'verified', receipt_type: null })]),
      'reactivate', ORIGIN), plain, 'paid: the approval text alone');
    assert.equal(actionMessage(re, data('2027-01-06', [payment(1, 1, { amount_cents: 500, status: 'verified' })]), 'reactivate', ORIGIN),
      `${plain} ${WA.simFeeStillPaused('USD', 500, false, true)}`);
    assert.equal(actionMessage(re, data('2027-01-06', []), 'reactivate', ORIGIN), `${plain} ${WA.simFeeStillPaused('USD', 0, false, true)}`);
    assert.equal(actionMessage(re, data('2027-01-02', []), 'reactivate', ORIGIN),
      `${WA.approved(re, ORIGIN, data('2027-01-02', []).window, 'USD', null, true)} ${WA.simFeeDue('USD', 0, '2027-01-03', '2027-01-04', true)}`);
    // Approve (not a reactivation): the approval text with the last day
    assert.equal(actionMessage(re, data('2027-01-02', []), 'approve', ORIGIN), WA.approved(re, ORIGIN, data('2027-01-02', []).window, 'USD',
      '2027-01-03', true));
    // Suspend
    const off = { ...before };
    assert.equal(actionMessage(off, data('2027-01-06', [payment(1, 1, { amount_cents: 500, status: 'verified' })]), 'suspend', ORIGIN),
      WA.suspended(off, true, { paused: true }));
    assert.equal(actionMessage(off, data('2027-01-06', [payment(1, 1, { amount_cents: 2000, status: 'verified' })]), 'suspend', ORIGIN),
      WA.suspended(off, true));
    assert.equal(actionMessage(off, { ...data('2027-01-06', []), class_codes: null }, 'suspend', ORIGIN), WA.suspended(off, false,
      { paused: true }), 'a database without class codes');
    const eur = data('2027-01-06', [payment(1, 1, { amount_cents: 500, status: 'verified' })]);
    assert.equal(actionMessage(re, { ...eur, settings: { ...eur.settings, currency: 'EUR' as const } }, 'reactivate', ORIGIN),
      `${WA.approved(re, ORIGIN, w6, 'EUR', null, true)} ${WA.simFeeStillPaused('EUR', 500, false, true)}`, 'in the currency of the settings');
  });

  test('the text offered after an action is the one of actionMessage, from the account as the action left it', () => {
    const tab = readFileSync(join(process.cwd(), 'src/app/registration/admin/AccountsTab.tsx'), 'utf8');
    assert.ok(tab.includes('whatsapp: actionMessage(updated, data, action, origin) ?? undefined,'));
    assert.equal(tab.split('actionMessage(').length - 1, 2, 'declared once, called once (in act)');
  });

  test('the WhatsApp text of each row: the fee words follow what is verified for that club', () => {
    const accounts = [
      account(1, { sim_fee_stop_on: '2026-12-19' }),                          // USD 20 recorded
      account(2, { sim_fee_stop_on: '2026-12-19' }),                          // USD 5 verified
      account(3, { status: 'suspended', sim_fee_stop_on: '2026-12-19' }),     // suspended, nothing verified
      account(4, { status: 'suspended', sim_fee_stop_on: '2026-12-19' }),     // suspended, USD 20 verified
    ];
    const payments = [payment(1, 1, { amount_cents: 2000, status: 'verified', receipt_type: null }),
      payment(2, 2, { amount_cents: 500, status: 'verified' }), payment(3, 4, { amount_cents: 2000, status: 'verified' })];
    const d = adminOverview(accounts, [], payments);
    const data = { ...d, window: { ...d.window, today: '2027-01-06' } };
    const html = render(h(AccountsTab, { reload: resolved, notify: noop, view: { filter: 'all' as const, query: '' }, onView: noop, data }));
    const texts = [...html.matchAll(/href="https:\/\/wa\.me\/\d+\?text=([^"]*)"[^>]*>WhatsApp<\/a>/g)]
      .map((m) => decodeURIComponent(m[1].replace(/&#x27;/g, "'").replace(/&amp;/g, '&')));
    assert.deepEqual(texts, [
      WA.approved(accounts[0], '', data.window, 'USD', '2027-01-03', false),
      `${WA.approved(accounts[1], '', data.window, 'USD', '2027-01-03', false)} ${WA.simFeeStillPaused('USD', 500, false, false)}`,
      WA.suspended(accounts[2], false, { paused: true }),
      WA.suspended(accounts[3], false),
    ]);
  });

  test('the suspended screen: the codes also wait for the simulator fee, as a condition (before the stop day, with its two days)', () => {
    const screen = (today: string, over: Partial<ReturnType<typeof account>> = {}, currency: 'USD' | 'EUR' = 'USD') => {
      const d = schoolDashboard({ account: account(1, { status: 'suspended', sim_fee_stop_on: '2026-12-19', ...over }) });
      return textOf(render(h(StatusScreen, { data: { ...d, settings: { ...d.settings, currency }, window: { ...d.window, today } },
        onReload: async () => false, onLogout: async () => true, loadError: null, logoutError: null })));
    };
    const start = "is suspended. Your students' simulator codes are paused until it is active again.";
    const plain = `${start} Please contact MakeX Lebanon`;
    const before = `${start} If the simulator fee (USD 20.00) is not verified by Sunday 3 January 2027, they are paused from Monday 4 `
      + 'January 2027 until it is, even once the account is active again. Please contact MakeX Lebanon';
    const from = `${start} If the simulator fee (USD 20.00) is not verified yet, they stay paused after that until it is. Please contact `
      + 'MakeX Lebanon';
    assert.ok(screen('2026-12-20').includes(before), 'suspended in December');
    assert.ok(screen('2027-01-03').includes(before), 'the last day');
    assert.ok(screen('2027-01-04').includes(from), 'the stop day');
    assert.ok(screen('2027-05-01').includes(from));
    assert.ok(screen('2027-01-03', { sim_fee_waived: true }).includes(plain), "the organiser's account");
    assert.ok(screen('2027-01-04', { sim_fee_waived: true }).includes(plain), "the organiser's account");
    // without its date on the row, Reactivate starts 7 days (route 16): no word on the fee
    assert.ok(screen('2027-01-03', { sim_fee_stop_on: null }).includes(plain), 'no date: before');
    assert.ok(screen('2027-02-01', { sim_fee_stop_on: null }).includes(plain), 'no date: long after');
    // a club approved on 13 January: its own days
    assert.ok(screen('2027-01-19', { sim_fee_stop_on: '2027-01-20' }).includes(`${start} If the simulator fee (USD 20.00) is not verified by `
      + 'Tuesday 19 January 2027, they are paused from Wednesday 20 January 2027 until it is, even once the account is active again.'));
    assert.ok(screen('2027-01-20', { sim_fee_stop_on: '2027-01-20' }).includes(from));
    assert.ok(screen('2027-01-03', {}, 'EUR').includes('If the simulator fee (EUR 20.00) is not verified by Sunday 3 January 2027'),
      'in the currency of the settings');
    assert.ok(screen('2027-01-04', {}, 'EUR').includes('If the simulator fee (EUR 20.00) is not verified yet'), 'in the currency of the settings');
  });

  test('"Fee reminder" next to "Record a payment": the reminder, then the "codes paused" text from the stop day', () => {
    const accounts = [
      account(1, { sim_fee_stop_on: '2026-12-19' }),                          // nothing paid
      account(2, { sim_fee_stop_on: '2026-12-19' }),                          // paid by a recorded payment
      account(3, { sim_fee_stop_on: '2026-12-19' }),                          // a receipt of USD 20 to verify
      account(4, { status: 'suspended', sim_fee_stop_on: '2026-12-19' }),     // suspended, nothing paid
      account(5, { sim_fee_waived: true }),                                   // the organiser's account
    ];
    const payments = [payment(1, 2, { amount_cents: 2000, status: 'verified', receipt_type: null }), payment(2, 3, { amount_cents: 2000 })];
    const tab = (today: string, classCodes: Record<string, string> | null) => {
      const data = adminOverview(accounts, [], payments, undefined, classCodes);
      return render(h(AccountsTab, { reload: resolved, notify: noop, view: { filter: 'all' as const, query: '' }, onView: noop,
        data: { ...data, window: { ...data.window, today } } }));
    };
    const reminders = (html: string) => [...html.matchAll(
      /<a href="https:\/\/wa\.me\/(\d+)\?text=([^"]*)"[^>]*aria-label="Send ([^"]+) the simulator fee reminder on WhatsApp">Fee reminder<\/a>/g)]
      .map((m) => ({ phone: m[1], text: decodeURIComponent(m[2].replace(/&#x27;/g, "'").replace(/&amp;/g, '&')), org: m[3] }));
    const before = tab('2026-12-20', { [accounts[0].id]: 'TESTC2AS' });
    assert.deepEqual(reminders(before), [{ phone: '96135550101', org: 'Test School 1',
      text: WA.simFeeReminder(accounts[0], '', 'USD', 0, '2027-01-03', '2027-01-04', true) }]);
    assert.ok(textOf(before).includes('Simulator fee: not paid yet, last day 3 January 2027 Record a payment Fee reminder'));
    assert.ok(textOf(before).includes('Simulator fee: receipt to verify by 3 January 2027 Record a payment'));
    const after = tab('2027-01-04', null);
    assert.deepEqual(reminders(after).map((r) => [r.org, r.text]), [['Test School 1', WA.simFeePaused(accounts[0], '', 'USD', 0, '2027-01-03', false)]]);
    assert.ok(textOf(after).includes('Simulator fee: not paid, last day was 3 January 2027 (codes paused) Record a payment Fee reminder'));
    assert.ok(textOf(after).includes('Simulator fee: receipt to verify (codes paused) Record a payment'));
    assert.equal(textOf(after).split('Fee reminder').length - 1, 1);
  });
});

describe('step 2A: README', () => {
  const readme = readFileSync(join(process.cwd(), 'README.md'), 'utf8');
  test('the rule, the first pause on Monday 4 January 2027, how to reopen the codes, and the Accounts words', () => {
    for (const words of [
      '### Simulator fee: reminder and pause',
      'From day 5 its portal shows an amber reminder above the tabs',
      'From day 7 (the stop day), while less than USD 20 is verified for it (the payments you record included), its class code and its '
        + "students' codes are paused",
      '**No pause before Monday 4 January 2027.** A club approved by 28 December 2026 has until Sunday 3 January 2027.',
      'the clubs approved by 12 December (day 5 on 17 December) see it as soon as this change is live',
      '(the day before its stop day: 6 days after approval, never before Sunday 3 January 2027)',
      '**To reopen the codes,** verify their receipt (Payments tab) or record the money they paid you',
      'A receipt that waits to be verified does not hold off the pause',
      '**Verify the receipts of the last days before 00:00 (Beirut) on the stop day:**',
      '**Reactivate does not lift the fee pause.**',
      'unless its stop day has come and its simulator fee is still not verified',
      "Approve and Reactivate keep a club's first dates, so it never gets 7 new days. The one exception is a club whose date is still not "
        + 'saved when its status changes again',
      '(the server log says "simulator fee date not written" or "simulator fee date not checked")',
      'the club gets 7 days from that second approval, or from its reactivation or next approval if you suspended or rejected it',
      'the suspension text, its suspended screen and its fee line in the Accounts tab name no fee days',
      "the club's suspended screen says the same as a condition",
      'that the simulator fee is due by its last day (from its stop day: due now), unless what is verified or waiting to be verified (its '
        + 'receipts and the payments you record) already makes it up',
      '"not paid, last day was … (codes paused)"',
      '**Fee reminder**, next to **Record a payment**',
      'Your own account (fee waived) is never paused.',
    ]) assert.ok(readme.includes(words), words);
    assert.equal(readme.includes('within 7 days of approval'), false, 'the last day is never before 3 January now');
  });
});
