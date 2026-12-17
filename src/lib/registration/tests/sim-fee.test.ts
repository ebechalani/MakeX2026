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
import AccountsTab, { simFeeMessage } from '@/app/registration/admin/AccountsTab';
import { POST as simulatorCheckPOST } from '@/app/api/registration/simulator/check/route';
import { POST as studentsPOST } from '@/app/api/registration/students/route';
import { simFeeNotice } from '@/app/registration/dashboard/FeesSummary';
import { WA } from '@/lib/registration/format';
import { resetDemoStore } from '@/lib/registration/server/get-store';
import type { MemoryStore } from '@/lib/registration/server/memory-store';
import { checkSimulatorCode } from '@/lib/registration/server/simulator';
import type { Payment, PaymentMethod, Student } from '@/lib/registration/types';
import { approve, demo, jsonReq, quietly, resetRouteEnv, runtimeSimulatorSecret, signUp, simulatorReq, type SignedUp } from './helpers';
import { account, adminOverview, noop, payment, render, resolved, schoolDashboard, textOf } from './page-fixtures';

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
  const STUDENTS = 'On the simulators, your students see "This code is paused for now".';

  test('the reminder from day 5 (from the release for the clubs approved by 15 December) to the last day, with the two dates', () => {
    assert.equal(simFeeNotice(on('2026-12-16', dash())), null, 'before day 5');
    const remind = { tone: 'warning', text: 'Simulator fee: USD 20.00 to pay by Sunday 3 January 2027. If it is not paid by then, your class '
      + "code and your students' simulator codes are paused from Monday 4 January 2027 until MakeX Lebanon verifies your payment. " + WHERE };
    assert.deepEqual(simFeeNotice(on('2026-12-17', dash())), remind);
    assert.deepEqual(simFeeNotice(on('2027-01-03', dash())), remind);
    assert.ok(simFeeNotice(on('2026-12-17', dash({ classCode: null })))?.text.includes(
      "by then, your students' simulator codes are paused from"), 'no class code in the database');
    const part = simFeeNotice(on('2026-12-20', dash({ payments: [payment(1, 1, { amount_cents: 800, status: 'verified' })] })));
    assert.ok(part?.text.startsWith('Simulator fee: USD 20.00 to pay by Sunday 3 January 2027 (USD 8.00 verified so far). If it is'), part?.text);
    // receipts sent that make up the fee: they are for the organiser to verify, so nothing before the stop day
    assert.equal(simFeeNotice(on('2026-12-20', dash({ payments: [payment(1, 1, { amount_cents: 2000 })] }))), null);
    assert.equal(simFeeNotice(on('2026-12-20', dash({ payments: [payment(1, 1, { amount_cents: 1000, status: 'verified' }),
      payment(2, 1, { amount_cents: 1000 })] }))), null);
    assert.ok(simFeeNotice(on('2026-12-20', dash({ payments: [payment(1, 1, { amount_cents: 1999 })] }))), 'USD 19.99 sent: still the reminder');
  });

  test('from the stop day: the red notice that the codes are paused until the payment is verified', () => {
    const paused = { tone: 'error', text: "Your class code and your students' simulator codes are paused: the simulator fee of USD 20.00 was "
      + `not paid by Sunday 3 January 2027. They work again as soon as MakeX Lebanon verifies your payment. ${WHERE} ${STUDENTS}` };
    assert.deepEqual(simFeeNotice(on('2027-01-04', dash())), paused);
    assert.deepEqual(simFeeNotice(on('2027-05-01', dash())), paused);
    const waiting = { tone: 'error', text: "Your class code and your students' simulator codes are paused until MakeX Lebanon verifies the "
      + `receipt you sent for the simulator fee (USD 20.00). ${STUDENTS}` };
    assert.deepEqual(simFeeNotice(on('2027-01-04', dash({ payments: [payment(1, 1, { amount_cents: 2000 })] }))), waiting);
    assert.ok(simFeeNotice(on('2027-01-04', dash({ classCode: null })))?.text.startsWith("Your students' simulator codes are paused: "));
    assert.ok(simFeeNotice(on('2027-01-04', dash({ payments: [payment(1, 1, { amount_cents: 1500, status: 'verified' })] })))?.text.includes(
      'was not paid by Sunday 3 January 2027 (USD 15.00 verified so far). They work again'));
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
    assert.ok(simFeeNotice(later('2027-01-18'))?.text.startsWith('Simulator fee: USD 20.00 to pay by Tuesday 19 January 2027. If it is not '
      + "paid by then, your class code and your students' simulator codes are paused from Wednesday 20 January 2027 until"));
    assert.equal(simFeeNotice(later('2027-01-20'))?.tone, 'error');
  });

  test('the page shows the notice above the tabs, before the registration window notice, as static text', () => {
    const page = readFileSync(join(process.cwd(), 'src/app/registration/dashboard/page.tsx'), 'utf8');
    assert.ok(page.includes('const feeBanner = simFeeNotice(data);'));
    const fee = page.indexOf('{feeBanner && <Notice tone={feeBanner.tone} live={false}>');
    assert.ok(fee > 0 && fee < page.indexOf('{banner && <Notice') && page.indexOf('{banner && <Notice') < page.indexOf('<Tabs name="school"'));
  });
});

describe('step 2A: the organiser\'s Accounts tab and WhatsApp texts', () => {
  const ORIGIN = 'https://make-x2026.vercel.app';
  test('the reminder and the "codes paused" texts', () => {
    const a = account(1);
    assert.equal(WA.simFeeReminder(a, ORIGIN, 'USD', 0, '2027-01-03', '2027-01-04'), 'Hello Rana Testperson, a reminder from MakeX '
      + 'Lebanon: the simulator fee of Test School 1 is USD 20.00, to pay by Sunday 3 January 2027. If it is not paid by then, your class '
      + "code and your students' simulator codes are paused from Monday 4 January 2027 until your payment is verified. If you register "
      + 'students, it is deducted from your registration fees; if not, it is the price of simulator access. The payment details are in '
      + `the Fees & payments tab of your team portal (${ORIGIN}/registration/login), where you can send the receipt. Thank you. MakeX Lebanon`);
    assert.ok(WA.simFeeReminder(a, ORIGIN, 'EUR', 800, '2027-01-03', '2027-01-04', false).includes(
      "is EUR 20.00 (EUR 8.00 verified so far), to pay by Sunday 3 January 2027. If it is not paid by then, your students' simulator codes"));
    assert.equal(WA.simFeePaused(a, ORIGIN, 'USD', 0, '2027-01-03'), 'Hello Rana Testperson, the simulator fee of Test School 1 '
      + "(USD 20.00) was not paid by Sunday 3 January 2027, so your class code and your students' simulator codes are paused. They work "
      + `again as soon as your payment is verified. The payment details are in the Fees & payments tab of your team portal (${ORIGIN}`
      + '/registration/login), where you can send the receipt. Thank you. MakeX Lebanon');
    assert.ok(WA.simFeePaused(a, ORIGIN, 'USD', 1500, '2027-01-03', false).includes(
      "was not paid by Sunday 3 January 2027 (USD 15.00 verified so far), so your students' simulator codes are paused."));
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
      '**No pause before Monday 4 January 2027.** A club approved before 28 December 2026 has until Sunday 3 January 2027.',
      '**To reopen the codes,** verify their receipt (Payments tab) or record the money they paid you',
      'A receipt that waits to be verified does not hold off the pause',
      '"not paid, last day was … (codes paused)"',
      '**Fee reminder**, next to **Record a payment**',
      'Your own account (fee waived) is never paused.',
    ]) assert.ok(readme.includes(words), words);
    assert.equal(readme.includes('within 7 days of approval'), false, 'the last day is never before 3 January now');
  });
});
