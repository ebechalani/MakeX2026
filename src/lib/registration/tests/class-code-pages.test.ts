// The class code on the pages (club Students tab, organiser Accounts tab) and the fee words in every place that names the
// simulator fee, as static HTML (react-dom/server), in the way of simulator-pages.test.ts.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import AccountsTab from '@/app/registration/admin/AccountsTab';
import FeesSummary from '@/app/registration/dashboard/FeesSummary';
import StatusScreen from '@/app/registration/dashboard/StatusScreen';
import StudentsTab from '@/app/registration/dashboard/StudentsTab';
import { classCodeMessage, WA } from '@/lib/registration/format';
import { simFeeLastDay } from '@/lib/registration/logic';
import SummaryTab from '@/app/registration/admin/SummaryTab';
import { SETTINGS, TODAY, account, adminOverview, categories, cells, noop, payment, render, resolved, schoolDashboard, statOf, student, textOf } from './page-fixtures';

const schoolProps = { reload: async () => null, notify: noop, startAdding: false };
const FEE = 'If you register students, it is deducted from your registration fees; if not, it is the price of simulator access.';

describe('class code: club Students tab', () => {
  const kids = [student(1, 1, 'fire-fighter-8-9', { first_name: 'Kid', last_name: 'Zulu', sim_code: 'TESTAB23' })];
  const tab = (classCode: string | null, students = kids, acc = account(1)) =>
    render(h(StudentsTab, { ...schoolProps, data: schoolDashboard({ students, account: acc, classCode }) }));

  test('the card above the per-student codes: the code, Copy, New class code and the plain words', () => {
    const html = tab('TESTC2AS');
    const text = textOf(html);
    assert.ok(text.includes('Class code FIRE-TEST-C2AS Copy New class code'), text);
    assert.ok(text.includes('Give this code in class to your students who are not registered for the competition. It registers nobody. '
      + 'It opens the starter and intermediate examples of the simulators.'), text);
    assert.ok(text.includes('Anyone with this code can use the simulators, so do not post it in public. If it leaks, make a new class code: '
      + 'the old one then stops working.'), text);
    assert.ok(html.includes('aria-label="Copy the class code"'));
    assert.ok(text.indexOf('Class code FIRE-TEST-C2AS') < text.indexOf('Simulator codes.'), 'above the per-student codes');
    // the student words: a student added here is registered; the others use the class code
    assert.ok(text.includes('Simulator codes. Each student you add here is registered for the MakeX 2027 competition in that category and gets a '
      + 'personal code for the simulators of www.makexlebanon.com. For your other students, use the class code.'), text);
    // still no price on this tab, and no student is needed for the class code
    assert.equal(/USD|\$/.test(text), false);
    assert.ok(textOf(tab('TESTC2AS', [])).includes('Class code FIRE-TEST-C2AS'));
    // shown also when registration is closed
    const closed = textOf(render(h(StudentsTab, { ...schoolProps, data: schoolDashboard({ students: kids, classCode: 'TESTC2AS', open: false }) })));
    assert.ok(closed.includes('Class code FIRE-TEST-C2AS Copy New class code'));
  });

  test('no class code (the database is not ready): no card, no button, and no sentence about it', () => {
    const text = textOf(tab(null));
    assert.equal(text.includes('Class code'), false);
    assert.equal(text.includes('New class code'), false);
    assert.equal(text.includes('use the class code'), false);
    assert.ok(text.includes('Simulator codes. Each student you add here is registered for the MakeX 2027 competition in that category and gets a '
      + 'personal code for the simulators of www.makexlebanon.com. Give each student only their own code.'), text);
  });

  test('what Copy puts on the clipboard for the class', () => {
    assert.equal(classCodeMessage('TESTC2AS'), 'Your MakeX simulator class code: FIRE-TEST-C2AS\nOpen www.makexlebanon.com/simulator, '
      + 'choose your simulator, and type the code when it asks for it. Please do not post this code in public.');
  });

  test('a pending, rejected or suspended account sees no class code (its status screen)', () => {
    for (const status of ['pending', 'rejected', 'suspended'] as const) {
      const text = textOf(render(h(StatusScreen, { data: schoolDashboard({ account: account(1, { status }), classCode: null }),
        onReload: async () => false, onLogout: async () => true, loadError: null, logoutError: null })));
      assert.equal(/FIRE-|Class code/.test(text), false, status);
    }
  });
});

describe('class code: organiser Accounts tab', () => {
  const view = { filter: 'all' as const, query: '' };
  const tab = (accounts = [account(1), account(2, { status: 'suspended' }), account(3, { status: 'pending' })],
    codes: Record<string, string> | null = { [account(1).id]: 'TESTC2AS', [account(2).id]: 'TESTC3AS' }) =>
    render(h(AccountsTab, { reload: resolved, notify: noop, view, onView: noop, data: adminOverview(accounts, [], [], undefined, codes) }));

  test('approved and suspended clubs: the class code with Copy and New class code; a pending one has none', () => {
    const html = tab();
    const text = textOf(html);
    assert.ok(text.includes('Class code: FIRE-TEST-C2AS'), text);
    assert.ok(text.includes('Class code: FIRE-TEST-C3AS'), text);
    assert.equal(text.split('Class code:').length - 1, 2);
    assert.ok(html.includes('aria-label="Copy the class code of Test School 1"'));
    assert.ok(html.includes('aria-label="New class code for Test School 1"'));
    assert.ok(html.includes('aria-label="New class code for Test School 2"'));
    assert.equal(html.includes('aria-label="New class code for Test School 3"'), false);
  });

  test('an approved club whose code is missing: "not made yet" with New class code; no class code at all when the database is not ready', () => {
    const missing = textOf(tab([account(1)], {}));
    assert.ok(missing.includes('Class code: not made yet New class code'), missing);
    const notReady = tab([account(1)], null);
    assert.equal(textOf(notReady).includes('Class code'), false);
    assert.equal(notReady.includes('New class code'), false);
  });
});

describe('the simulator fee: USD 20 per school or club in all cases', () => {
  test('waiting screen', () => {
    const text = textOf(render(h(StatusScreen, { data: schoolDashboard({ account: account(1, { status: 'pending' }) }),
      onReload: async () => false, onLogout: async () => true, loadError: null, logoutError: null })));
    assert.ok(text.includes('Simulators. After approval, your school or club gets a class code for its students, and each student you register '
      + `for the competition gets a personal code. The simulator fee is ${SETTINGS.currency} 20.00 per school or club in all cases, to pay `
      + `within 7 days of approval. ${FEE} Class soon?`), text);
  });

  test('approval WhatsApp text', () => {
    const msg = WA.approved(account(1, { sim_fee_stop_on: '2026-12-19' }), 'https://make-x2026.vercel.app',
      { open: true, reason: 'open', closing_date: null, today: TODAY }, 'USD', simFeeLastDay(account(1, { sim_fee_stop_on: '2026-12-19' })));
    assert.ok(msg.endsWith('register your students. Your school or club has a class code for the MakeX simulators, in the Students tab, and '
      + 'each student you add gets a personal code. The simulator fee is USD 20.00 for your school or club in all cases, to pay by Sunday '
      + `3 January 2027. ${FEE}`), msg);
  });

  // Review P4: before simulator-class-code.sql has run, the approval text does not promise a class code.
  test('approval WhatsApp text with no class code in the database: personal codes only, the same fee words', () => {
    const msg = WA.approved(account(1, { sim_fee_stop_on: '2026-12-19' }), 'https://make-x2026.vercel.app',
      { open: true, reason: 'open', closing_date: null, today: TODAY }, 'USD', simFeeLastDay(account(1, { sim_fee_stop_on: '2026-12-19' })), false);
    assert.ok(msg.endsWith('register your students. Each student you add gets a personal code for the MakeX simulators. The simulator fee is '
      + `USD 20.00 for your school or club in all cases, to pay by Sunday 3 January 2027. ${FEE}`), msg);
    assert.equal(msg.includes('class code'), false);
  });

  test('organiser Accounts tab: the WhatsApp link of an approved club names the class code only when class codes exist', () => {
    const acc = account(1, { sim_fee_stop_on: '2026-12-19' });
    const link = (classCodes: Record<string, string> | null) => decodeURIComponent(
      /href="https:\/\/wa\.me\/[^"?]*\?text=([^"]*)"[^>]*>WhatsApp<\/a>/.exec(render(h(AccountsTab, { data: adminOverview([acc], [], [], undefined, classCodes),
        reload: resolved, notify: noop, view: { filter: 'all' as const, query: '' }, onView: noop })))?.[1] ?? '');
    assert.ok(link({ [acc.id]: 'TESTC2AS' }).includes('Your school or club has a class code for the MakeX simulators'));
    const none = link(null);
    assert.ok(none.includes('Each student you add gets a personal code for the MakeX simulators.'), none);
    assert.equal(none.includes('class code'), false);
  });

  test('Fees & payments: the simulator fee line with the last day; none for an account without the fee', () => {
    const text = textOf(render(h(FeesSummary, { data: schoolDashboard({ account: account(1, { sim_fee_stop_on: '2026-12-19' }) }) })));
    assert.ok(text.includes(`Simulator fee: USD 20.00 per school or club in all cases, to pay by Sunday 3 January 2027. ${FEE}`), text);
    const waived = textOf(render(h(FeesSummary, { data: schoolDashboard({ account: account(1, { sim_fee_waived: true }) }) })));
    assert.equal(waived.includes('Simulator fee'), false);
  });

  // Review P1: C1 makes the USD 20 the price of access for a club with no student, so it is in the figures.
  test('Fees & payments, a club with no student: Total to pay and Left to pay are USD 20.00; once paid, nothing is left and nothing is overpaid', () => {
    const acc = account(1, { sim_fee_stop_on: '2026-12-19' });
    const html = render(h(FeesSummary, { data: schoolDashboard({ account: acc }) }));
    assert.deepEqual(statOf(html, 'Total to pay'), { value: 'USD 20.00', note: 'The simulator fee: no student registered yet.' });
    assert.deepEqual(statOf(html, 'Left to pay'), { value: 'USD 20.00', note: null });
    const sent = render(h(FeesSummary, { data: schoolDashboard({ account: acc, payments: [payment(1, 1, { amount_cents: 2000 })] }) }));
    assert.deepEqual(statOf(sent, 'Left to pay'), { value: 'USD 20.00',
      note: 'USD 20.00 is not verified yet. When it is verified, you will have USD 0.00 left to pay.' });
    const paid = render(h(FeesSummary, { data: schoolDashboard({ account: acc, payments: [payment(1, 1, { amount_cents: 2000, status: 'verified' })] }) }));
    assert.deepEqual(statOf(paid, 'Left to pay'), { value: 'USD 0.00', note: 'Paid in full' });
    assert.equal(textOf(paid).includes('Overpaid'), false);
    // the waived account (students without a club) keeps figures at zero
    const waived = render(h(FeesSummary, { data: schoolDashboard({ account: account(1, { sim_fee_waived: true }) }) }));
    assert.deepEqual(statOf(waived, 'Total to pay'), { value: 'USD 0.00', note: null });
  });

  test('Fees & payments, fees under USD 20: the total is USD 20.00, with a line for the rest of the simulator fee', () => {
    const cats = categories({ 'fire-fighter-8-9': 1500 });
    const html = render(h(FeesSummary, { data: schoolDashboard({ cats, students: [student(1, 1, 'fire-fighter-8-9')] }) }));
    assert.deepEqual(statOf(html, 'Total to pay'), { value: 'USD 20.00', note: 'At least the simulator fee of USD 20.00.' });
    const body = cells(html, 'tbody');
    assert.deepEqual(body[body.length - 1], ['Rest of the simulator fee (USD 20.00 at least)', '', '', 'USD 5.00']);
    assert.deepEqual(cells(html, 'tfoot')[0].slice(-1), ['USD 20.00']);
    // fees of USD 20 or more: no such line, the USD 20 is deducted from them
    const big = render(h(FeesSummary, { data: schoolDashboard({ cats: categories({ 'fire-fighter-8-9': 5000 }), students: [student(1, 1, 'fire-fighter-8-9')] }) }));
    assert.equal(textOf(big).includes('Rest of the simulator fee'), false);
    assert.equal(statOf(big, 'Total to pay')?.value, 'USD 50.00');
  });

  test('organiser Summary: a club with no student owes USD 20.00, and the totals add it in a line of their own', () => {
    const o = adminOverview([account(1), account(2, { status: 'pending' })], [], []);
    assert.deepEqual(o.schools.map((r) => [r.account.org_name, r.statement.due_cents, r.statement.balance_cents]), [['Test School 1', 2000, 2000]]);
    assert.equal(o.totals.due_cents, 2000);
    assert.equal(o.totals.access_cents, 2000);
    const html = render(h(SummaryTab, { data: o }));
    assert.equal(statOf(html, 'Total due')?.value, 'USD 20.00');
    assert.equal(statOf(html, 'Still to receive')?.value, 'USD 20.00');
    const body = cells(html, 'tbody');
    assert.deepEqual(body[body.length - 1], ['Rest of the simulator fee (USD 20.00 at least per school or club)', '', '', '', 'USD 20.00']);
  });

  // Review P2: no "to pay … by <date>" once the last day has passed or the fee is paid. Step 2A: the last day is the day
  // before the stop day, never before Sunday 3 January 2027.
  test('Fees & payments: the last day is left out once it has passed or USD 20.00 is verified', () => {
    const rule = `Simulator fee: USD 20.00 per school or club in all cases. ${FEE}`;
    const on = (today: string, d: ReturnType<typeof schoolDashboard>) => ({ ...d, window: { ...d.window, today } });
    const early = account(1, { sim_fee_stop_on: '2026-12-19' });
    const past = textOf(render(h(FeesSummary, { data: on('2027-01-04', schoolDashboard({ account: early })) })));
    assert.ok(past.includes(rule), past);
    assert.equal(/to pay by|January|December/.test(past), false, past);
    const paid = textOf(render(h(FeesSummary, { data: schoolDashboard({ account: early,
      payments: [payment(1, 1, { amount_cents: 2000, status: 'verified' })] }) })));
    assert.ok(paid.includes(rule), paid);
    assert.equal(paid.includes('to pay by'), false);
    // the last day itself still names it
    const lastDay = textOf(render(h(FeesSummary, { data: on('2027-01-03', schoolDashboard({ account: early })) })));
    assert.ok(lastDay.includes('to pay by Sunday 3 January 2027.'), lastDay);
    // a club approved on 29 December has its own 7 days
    const later = textOf(render(h(FeesSummary, { data: schoolDashboard({ account: account(1, { sim_fee_stop_on: '2027-01-05' }) }) })));
    assert.ok(later.includes('to pay by Monday 4 January 2027.'), later);
  });
});

describe('README: the class code set-up (review F2, P3)', () => {
  const readme = readFileSync(join(process.cwd(), 'README.md'), 'utf8');
  test('the file order: simulator-signup.sql before simulator-class-code.sql, in Setup and in the class code step', () => {
    assert.match(readme, /\*\*The simulator files come after it, in this order, in the same way:\*\* `supabase\/simulator-signup\.sql` .*then `supabase\/simulator-class-code\.sql`/);
    assert.match(readme, /\*\*Before the merge\*\* that brings the class code, and \*\*after `supabase\/simulator-signup\.sql`\*\*/);
  });
  test('the go/no-go reads only the numbers that must be 0 (or 2, true); class_codes is for information', () => {
    assert.equal(readme.includes('`class_codes` = the number of approved accounts'), false);
    assert.match(readme, /`class_codes` is only for information: the approved accounts, plus the suspended or rejected ones that already had a code/);
    assert.equal(readme.includes('Pending and rejected accounts have no class code'), false);
  });
});
