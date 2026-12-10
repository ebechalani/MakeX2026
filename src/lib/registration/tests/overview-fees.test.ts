// The school's Overview about its students, and its money at the top of Fees & payments. The organiser found the first
// screen "not pedagogical" (it led with the total to pay) and wrote: "Show maybe number of students categories etc and
// keep the price in a separate tab". Static HTML (react-dom/server), the Overview's buttons, and the source of the page.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h, isValidElement, type ReactNode } from 'react';
import OverviewTab from '@/app/registration/dashboard/OverviewTab';
import PaymentsTab from '@/app/registration/dashboard/PaymentsTab';
import { registrationWindow } from '@/lib/registration/logic';
import type { Payment, SchoolDashboard, Student } from '@/lib/registration/types';
import { SETTINGS, TODAY, categories, cells, noop, payment, render, schoolDashboard, statOf, student, textOf } from './page-fixtures';

const T1 = '2026-11-21T09:00:00.000Z';
const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const overview = (data: SchoolDashboard) => render(h(OverviewTab, { data, onAddFirst: noop, onShowPayments: noop }));
const fees = (data: SchoolDashboard) => render(h(PaymentsTab, { data, reload: async () => null, notify: noop }));
const rejected = (n: number, note: string | null) => payment(n, 1, { status: 'rejected', review_note: note, reviewed_at: T1 });
const PHONE_LINE = /<div class="mt-0\.5 text-xs font-normal text-white\/60 sm:hidden">([^<]*)<\/div>/g;

// Fire Fighter costs 50.00 and Drone 30.00; Capelli Soccer has no price and is closed to schools, with a student in it.
const CATS = categories({ 'fire-fighter-8-9': 5000, drone: 3000 }, { 'capelli-soccer': { active: false } });
// Seven registrations of six children: Mirab (students 1 and 27) is in Fire Fighter and in Drone. "Blue" and "blue" are
// one team in Fire Fighter; "Blue" in Drone is another team.
const STUDENTS = [
  student(1, 1, 'fire-fighter-8-9', { team_name: 'Red' }),
  student(2, 1, 'fire-fighter-8-9', { team_name: 'Blue' }),
  student(3, 1, 'fire-fighter-8-9', { team_name: 'blue' }),
  student(4, 1, 'fire-fighter-8-9'),
  student(5, 1, 'drone', { team_name: 'Blue' }),
  student(27, 1, 'drone', { team_name: 'Blue' }),
  student(6, 1, 'capelli-soccer'),
];

/** The buttons of the element tree that OverviewTab returns (it has no hooks, so it can be called as a function). */
function buttons(node: ReactNode): { text: string; onClick: unknown }[] {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!isValidElement(node)) return [];
  const props = node.props as { children?: ReactNode; onClick?: unknown };
  if (node.type === 'button') return [{ text: String(props.children), onClick: props.onClick }];
  return buttons(props.children);
}

describe('school Overview: the students, no money', () => {
  test('no amount, price, currency, total to pay or paid figure, whatever the prices and payments', () => {
    const shapes: [string, SchoolDashboard][] = [
      ['no student, no price', schoolDashboard()],
      ['students, no price', schoolDashboard({ students: STUDENTS })],
      ['prices', schoolDashboard({ cats: CATS, students: STUDENTS })],
      ['overpaid', schoolDashboard({ cats: CATS, students: STUDENTS, payments: [payment(1, 1, { amount_cents: 50000, status: 'verified', reviewed_at: T1 })] })],
      ['not verified yet', schoolDashboard({ cats: CATS, students: STUDENTS, payments: [payment(2, 1)] })],
      ['one rejected', schoolDashboard({ cats: CATS, students: STUDENTS, payments: [rejected(3, 'Blurred photo')] })],
      ['two rejected', schoolDashboard({ cats: CATS, students: STUDENTS, payments: [rejected(3, 'Blurred photo'), rejected(4, 'Wrong reference')] })],
      ['EUR, paid in full', { ...schoolDashboard({ cats: CATS, students: STUDENTS, payments: [payment(5, 1, { amount_cents: 26000, status: 'verified', reviewed_at: T1 })] }), settings: { ...SETTINGS, currency: 'EUR' } }],
      ['closed, no student, one payment', schoolDashboard({ open: false, payments: [payment(6, 1, { status: 'verified', reviewed_at: T1 })] })],
    ];
    for (const [name, data] of shapes) {
      const html = overview(data);
      const text = textOf(html);
      for (const code of ['USD', 'EUR', '$']) assert.equal(html.includes(code), false, `${name}: ${code}`);
      for (const words of [/total to pay/i, /price/i, /paid/i, /left to pay/i, /overpaid/i, /not verified/i, /balance/i, /\d\.\d\d/]) {
        assert.equal(words.test(text), false, `${name}: ${words}`);
      }
      assert.match(text, /Your fees, how to pay and your payment receipts\. Open Fees & payments$/, `${name}: the way to the money, last`);
      assert.ok(fees(data).includes(data.settings.currency), `${name}: the money is on Fees & payments`);
    }
  });

  test('the stats: children (once in two categories), categories used, teams; notes in the singular and plural', () => {
    const html = overview(schoolDashboard({ cats: CATS, students: STUDENTS }));
    assert.deepEqual(statOf(html, 'Students'), { value: '6', note: '7 registrations: 1 student is in 2 categories' });
    // Capelli Soccer, one of the 3, is closed to schools: only 2 of the 9 open categories are used, so no "of the 9 open
    // categories" (review finding: "3, of 9 open"; the next test).
    assert.deepEqual(statOf(html, 'Categories'), { value: '3', note: null });
    assert.deepEqual(statOf(html, 'Teams'), { value: '3', note: '2 registrations without a team name' });
    const note = (students: typeof STUDENTS) => statOf(overview(schoolDashboard({ cats: CATS, students })), 'Students')?.note;
    assert.equal(note(STUDENTS.filter((s) => s !== STUDENTS[5])), null, 'one registration each: no note');
    assert.equal(note([...STUDENTS, student(28, 1, 'capelli-soccer')]), '8 registrations: 2 students are in 2 categories');
    assert.equal(note([...STUDENTS, student(53, 1, 'capelli-soccer')]), '8 registrations: 1 student is in 3 categories');
    assert.equal(note([...STUDENTS, student(53, 1, 'capelli-soccer'), student(28, 1, 'drone')]),
      '9 registrations: 2 students are in more than one category');
    const oneWithout = overview(schoolDashboard({ cats: CATS, students: STUDENTS.slice(0, 6) }));
    assert.deepEqual(statOf(oneWithout, 'Teams'), { value: '3', note: '1 registration without a team name' });
    assert.deepEqual(statOf(overview(schoolDashboard({ cats: CATS, students: STUDENTS.slice(0, 3) })), 'Teams'), { value: '2', note: null });
  });

  test('"of the k open categories" only while registration is open and each category the school uses is open', () => {
    const ALL = categories().map((c) => c.code);
    const openOnly = (codes: string[]) => categories({}, Object.fromEntries(categories()
      .filter((c) => !codes.includes(c.code)).map((c) => [c.code, { active: false }])));
    const stat = (codes: string[], students: Student[], open = true) =>
      statOf(overview(schoolDashboard({ cats: openOnly(codes), students, open })), 'Categories');
    assert.deepEqual(stat(['drone', 'fire-fighter-8-9', 'capelli-soccer'], STUDENTS), { value: '3', note: 'of the 3 open categories' });
    assert.deepEqual(stat(ALL, [student(1, 1, 'drone')]), { value: '1', note: 'of the 10 open categories' });
    assert.deepEqual(stat(['drone'], [student(1, 1, 'drone')]), { value: '1', note: 'of the 1 open category' });
    // A category closed to schools that still has students counts in the figure, but it is not one of the open ones.
    const droneAndCapelli = [student(1, 1, 'drone'), student(2, 1, 'capelli-soccer')];
    assert.deepEqual(stat(['drone', 'fire-fighter-8-9'], droneAndCapelli), { value: '2', note: null },
      'Drone and Fire Fighter open, Capelli Soccer closed with a student: not "of 2 open" (nobody is in Fire Fighter)');
    assert.deepEqual(stat(ALL.filter((c) => c !== 'capelli-soccer'), STUDENTS), { value: '3', note: null }, '2 open and 1 closed used, 9 open');
    assert.deepEqual(stat(['drone'], STUDENTS), { value: '3', note: null }, '3 used, 1 open');
    assert.deepEqual(stat([], STUDENTS), { value: '3', note: null }, 'none open');
    // Registration closed, by the switch or after the closing date: no category is open, whatever the categories say.
    const two = [student(1, 1, 'fire-fighter-8-9'), student(2, 1, 'drone')];
    assert.deepEqual(stat(ALL, two, false), { value: '2', note: null }, 'closed by the switch');
    const closingOn = (date: string) => ({ ...schoolDashboard({ students: two }), window: registrationWindow({ registration_open: true, closing_date: date }, TODAY) });
    assert.equal(closingOn('2026-12-02').window.reason, 'past_closing_date');
    assert.deepEqual(statOf(overview(closingOn('2026-12-02')), 'Categories'), { value: '2', note: null }, 'after the closing date');
    assert.deepEqual(statOf(overview(closingOn(TODAY)), 'Categories'), { value: '2', note: 'of the 10 open categories' }, 'the closing day is still open');
  });

  test('students by category with their teams, in category order; an inactive category with students is kept', () => {
    const html = overview(schoolDashboard({ cats: CATS, students: STUDENTS }));
    assert.match(html, /<h2 class="[^"]*">Students by category<\/h2>/);
    assert.match(html, /<th class="text-left [^"]*">Category<\/th><th class="hidden sm:table-cell [^"]*">Students<\/th><th class="hidden sm:table-cell [^"]*">Teams<\/th>/);
    assert.deepEqual(cells(html, 'tbody'), [
      ['Fire Fighter 8–9 4 students · 2 teams Blue, Red 1 without a team name', '4', '2 Blue, Red 1 without a team name'],
      ['Capelli Soccer (all ages) 1 student · 0 teams 1 without a team name', '1', '0 1 without a team name'],
      ['Drone (all ages) 2 students · 1 team Blue', '2', '1 Blue'],
    ]);
    // The total adds up the column: Mirab counts in Fire Fighter and in Drone, as in the rows above. The line under it says
    // how many different children that is, as the Students stat counts them (the lead's browser look, change 1).
    assert.deepEqual(cells(html, 'tfoot'), [['Total 7 students · 3 teams 6 different students: 1 is in 2 categories', '7', '3']]);
  });

  test('on a phone the two number columns are hidden and the lines under the category say the same', () => {
    const html = overview(schoolDashboard({ cats: CATS, students: STUDENTS }));
    assert.deepEqual([...html.matchAll(PHONE_LINE)].map((m) => m[1]),
      ['4 students · 2 teams', '1 student · 0 teams', '2 students · 1 team', '7 students · 3 teams']);
    assert.deepEqual([...html.matchAll(/<div class="[^"]* wrap-anywhere sm:hidden">([^<]*)<\/div>/g)].map((m) => m[1]),
      ['Blue, Red', '1 without a team name', '1 without a team name', 'Blue']);
    const numberCells = [...html.matchAll(/<td class="([^"]*)">\d/g)].map((m) => m[1]);
    assert.equal(numberCells.length, 8);
    for (const classes of numberCells) assert.match(classes, /^hidden sm:table-cell /);
    // A team name can have 60 characters with no space: it breaks anywhere instead of widening the table.
    for (const m of html.matchAll(/<div class="([^"]*)">Blue, Red<\/div>/g)) assert.match(m[1], /(^| )wrap-anywhere( |$)/);
  });

  test('no student yet: the empty state first, no figures at 0, no table, then the way to the fees', () => {
    const open = overview(schoolDashboard());
    assert.equal(textOf(open), 'No students registered yet. Add your first student '
      + 'Your fees, how to pay and your payment receipts. Open Fees & payments');
    assert.equal(open.includes('<table'), false);
    const closed = overview(schoolDashboard({ open: false }));
    assert.equal(textOf(closed), 'No students were registered before registration closed. '
      + 'Your fees, how to pay and your payment receipts. Open Fees & payments');
    for (const label of ['Students', 'Categories', 'Teams']) {
      assert.equal(statOf(open, label), null, `open: ${label}`);
      assert.equal(statOf(closed, label), null, `closed: ${label}`);
    }
  });

  test('a rejected receipt comes first, with its note and without its amount; a blank note; several; answered', () => {
    const text = (payments: Payment[]) => textOf(overview(schoolDashboard({ cats: CATS, students: STUDENTS, payments })));
    assert.match(text([rejected(3, 'Blurred photo')]),
      /^Your payment receipt was rejected: "Blurred photo"\. Open Fees & payments to send it again\. Open Fees & payments Students 6 /);
    for (const note of [null, '', '  ']) {
      assert.match(text([rejected(3, note)]), /^Your payment receipt was rejected\. Open Fees & payments to send it again\. Open Fees & payments Students /);
    }
    assert.match(text([rejected(3, 'Blurred photo'), rejected(4, 'Wrong reference')]),
      /^2 payment receipts were rejected\. Open Fees & payments to read why and send them again\. Open Fees & payments Students /);
    assert.match(text([rejected(3, 'Blurred photo'), payment(5, 1, { created_at: '2026-11-22T08:00:00.000Z' })]), /^Students 6 /);
  });

  test('a note that ends with ".", "!" or "?" gets no second full stop after the quote', () => {
    const notice = (note: string) => textOf(/<span class="min-w-0 break-words">(.*?)<\/span>/
      .exec(overview(schoolDashboard({ cats: CATS, students: STUDENTS, payments: [rejected(3, note)] })))?.[1] ?? '');
    assert.equal(notice('The amount does not match. Please send the bank receipt.'),
      'Your payment receipt was rejected: "The amount does not match. Please send the bank receipt." Open Fees & payments to send it again.');
    assert.equal(notice('Wrong amount!'), 'Your payment receipt was rejected: "Wrong amount!" Open Fees & payments to send it again.');
    assert.equal(notice('Is this the right school?'), 'Your payment receipt was rejected: "Is this the right school?" Open Fees & payments to send it again.');
    assert.equal(notice(' Sent twice.  '), 'Your payment receipt was rejected: "Sent twice." Open Fees & payments to send it again.');
    // A note without its own mark ends the sentence with the full stop after the quote, as before.
    assert.equal(notice('Blurred photo'), 'Your payment receipt was rejected: "Blurred photo". Open Fees & payments to send it again.');
  });

  test('both "Open Fees & payments" buttons open that tab; "Add your first student" opens the form', () => {
    const onAddFirst = () => {};
    const onShowPayments = () => {};
    const data = schoolDashboard({ payments: [rejected(3, 'Blurred photo')] });
    assert.deepEqual(buttons(OverviewTab({ data, onAddFirst, onShowPayments })), [
      { text: 'Open Fees & payments', onClick: onShowPayments },
      { text: 'Add your first student', onClick: onAddFirst },
      { text: 'Open Fees & payments', onClick: onShowPayments },
    ]);
  });
});

describe('school Fees & payments: the money, above how to pay', () => {
  const PAYMENTS = [payment(1, 1, { amount_cents: 10000, status: 'verified', reviewed_at: T1 }), payment(2, 1), rejected(3, 'Blurred photo')];

  test('the rejected payment with its amount, Your fees, the price notice, Fees by category and the prices, then the parts as before', () => {
    const html = fees(schoolDashboard({ cats: CATS, students: STUDENTS, payments: PAYMENTS }));
    const order = ['Your payment of USD 120.50 was rejected', '>Your fees</h2>', 'The price of 1 category is not set yet', '>Fees by category</h2>',
      '>Price per student in each category</summary>', '>How to pay</h2>', '>Send a payment receipt</h2>', '>Your payments</h2>'].map((x) => html.indexOf(x));
    assert.ok(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])), order.join(' < '));
    const notice = /<div class="rounded-xl px-4 py-3 text-sm border bg-amber-500\/10[^"]*">(.*?)<\/div>/.exec(html);
    assert.ok(notice, 'the warning');
    assert.equal(textOf(notice[1]), 'Your payment of USD 120.50 was rejected: "Blurred photo". Send the receipt again below.');
    assert.equal(notice[1].includes('<button'), false, 'no button: the receipt form is on this tab');
    assert.deepEqual(statOf(html, 'Registrations'), { value: '7', note: '6 students' });
    // The blue notice below says which registrations wait for a price: Total to pay does not say it too (change 3).
    assert.deepEqual(statOf(html, 'Total to pay'), { value: 'USD 260.00', note: null });
    assert.deepEqual(statOf(html, 'Paid (verified)'), { value: 'USD 100.00', note: null });
    assert.deepEqual(statOf(html, 'Not verified yet'), { value: 'USD 120.50', note: null });
    assert.deepEqual(statOf(html, 'Left to pay'), { value: 'USD 160.00', note: 'USD 120.50 is not verified yet. When it is verified, you will have USD 39.50 left to pay.' });
    assert.match(textOf(html), /The price of 1 category is not set yet, so 1 registration is not counted in the total\. The total will be updated when MakeX Lebanon sets the prices\./);
    assert.match(html, /<div class="[^"]*" role="region" aria-label="Fees by category"><table/);
    assert.deepEqual(cells(html, 'tbody'), [
      ['Fire Fighter 8–9 4 × USD 50.00', '4', 'USD 50.00', 'USD 200.00'],
      ['Capelli Soccer (all ages) 1 registration, price to be announced', '1', 'price to be announced', '—'],
      ['Drone (all ages) 2 × USD 30.00', '2', 'USD 30.00', 'USD 60.00'],
    ]);
    assert.deepEqual(cells(html, 'tfoot'), [['Total 7 registrations', '7', '', 'USD 260.00']]);
    assert.deepEqual([...html.matchAll(PHONE_LINE)].map((m) => m[1]), ['4 × USD 50.00', '1 registration, price to be announced', '2 × USD 30.00', '7 registrations']);
  });

  test('a blank note leaves the quote out; several rejected payments point to Your payments; an answered one is not shown', () => {
    const text = (payments: Payment[]) => textOf(fees(schoolDashboard({ cats: CATS, students: STUDENTS, payments })));
    assert.match(text([rejected(3, null)]), /^Your payment of USD 120\.50 was rejected\. Send the receipt again below\. Your fees /);
    assert.match(text([rejected(3, 'Blurred photo'), rejected(4, 'Wrong reference')]),
      /^2 payments were rejected\. Read the notes in Your payments below and send the receipts again\. Your fees /);
    assert.match(text([rejected(3, 'Blurred photo'), payment(5, 1, { created_at: '2026-11-22T08:00:00.000Z' })]), /^Your fees /);
  });

  test('a note that ends with ".", "!" or "?" gets no second full stop after the quote', () => {
    const text = (note: string) => textOf(fees(schoolDashboard({ cats: CATS, students: STUDENTS, payments: [rejected(3, note)] })));
    assert.match(text('The amount does not match. Please send the bank receipt.'),
      /^Your payment of USD 120\.50 was rejected: "The amount does not match\. Please send the bank receipt\." Send the receipt again below\. Your fees /);
    assert.match(text('Wrong amount!'), /^Your payment of USD 120\.50 was rejected: "Wrong amount!" Send the receipt again below\. /);
    assert.match(text('Is this the right school?'), /^Your payment of USD 120\.50 was rejected: "Is this the right school\?" Send the receipt again below\. /);
    assert.match(text('Blurred photo'), /^Your payment of USD 120\.50 was rejected: "Blurred photo"\. Send the receipt again below\. /);
  });

  test('no price set yet: "To be announced", the notice as before, and "to be announced" in the table total', () => {
    const html = fees(schoolDashboard({ students: STUDENTS }));
    assert.deepEqual(statOf(html, 'Total to pay'), { value: 'To be announced', note: 'Prices not set yet' });
    assert.deepEqual(statOf(html, 'Left to pay'), { value: '—', note: 'Prices not set yet' });
    assert.match(textOf(html), /The prices of 3 categories are not set yet, so 7 registrations are not counted in the total\. The total will be updated when MakeX Lebanon sets the prices\./);
    assert.deepEqual(cells(html, 'tfoot'), [['Total 7 registrations', '7', '', 'to be announced']]);
  });

  // The price per student of every category open to schools: the only place where an approved school sees the price of
  // a category it has no student in (the Students tab and the student form leave the price out). Review findings: a new
  // school saw no price at all; a school in Fire Fighter could not find what a Drone student costs.
  const PRICED = categories({ 'fire-fighter-8-9': 5000, 'fire-rescue-10-12': 7500, drone: 3000 }, { 'capelli-soccer': { active: false } });
  const PRICE_LINES = [
    'Fire Cadet 4–5 · price to be announced', 'Fire Cadet 6–7 · price to be announced', 'Fire Fighter 8–9 · USD 50.00 per student',
    'Fire Rescue 10–12 · USD 75.00 per student', 'Fire Rescue 13–15 · price to be announced', 'Fire Chief 14–17 · price to be announced',
    'MakeX Inspire — Code Courier 8–12 · price to be announced', 'MakeX Starter — Signal Rise 11–13 · price to be announced',
    'Drone (all ages) · USD 30.00 per student',
  ];
  /** The opening tag of the price list, its lines and the line under them (null when there is no list). */
  const priceList = (html: string) => {
    const m = /(<details[^>]*>)<summary class="[^"]*">Price per student in each category<\/summary><ul class="[^"]*">(.*?)<\/ul>(.*?)<\/details>/.exec(html);
    return m ? { tag: m[1], lines: [...m[2].matchAll(/<li>([^<]*)<\/li>/g)].map((l) => textOf(l[1])), after: textOf(m[3]) } : null;
  };

  test('no student: the price per student of each open category first and open, then Your fees with the simulator fee only, no Fees by category', () => {
    const html = fees(schoolDashboard({ cats: PRICED }));
    // What a new school needs comes before figures that are all at zero (final check, point a).
    assert.ok(html.indexOf('>Price per student in each category<') < html.indexOf('>Your fees</h2>'), 'above Your fees');
    assert.deepEqual(statOf(html, 'Registrations'), { value: '0', note: null });
    // Decision C1 (review P1): with no student, the USD 20 is the price of simulator access, so the total is not zero.
    assert.deepEqual(statOf(html, 'Total to pay'), { value: 'USD 20.00', note: 'The simulator fee: no student registered yet.' });
    assert.equal(html.includes('Fees by category'), false);
    // Every category open to schools in category order, with its price or "price to be announced"; Capelli Soccer is
    // closed to schools and left out.
    assert.deepEqual(priceList(html), { tag: '<details open="" class="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-sm">',
      lines: PRICE_LINES, after: 'A student in two categories pays for each.' });
    assert.ok(html.indexOf('>Price per student in each category<') < html.indexOf('>How to pay</h2>'), 'above How to pay');
    // With no price set yet, the list says so for each category.
    assert.deepEqual(priceList(fees(schoolDashboard()))?.lines.filter((l) => !l.endsWith(' · price to be announced')), []);
  });

  test('with students: the list closed under Fees by category, with the price of a category the school has no student in', () => {
    const html = fees(schoolDashboard({ cats: PRICED, students: [student(1, 1, 'fire-fighter-8-9')] }));
    assert.deepEqual(cells(html, 'tbody'), [['Fire Fighter 8–9 1 × USD 50.00', '1', 'USD 50.00', 'USD 50.00']], 'Fees by category: Fire Fighter only');
    const list = priceList(html);
    assert.equal(list?.tag, '<details class="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-sm">', 'closed until asked for');
    assert.deepEqual(list?.lines, PRICE_LINES);
    assert.ok(html.indexOf('>Fees by category</h2>') < html.indexOf('>Price per student in each category<'));
  });

  test('the list: the line on two categories only when a student may be in more than one; closed or absent when it cannot help', () => {
    const data = schoolDashboard({ cats: PRICED, students: [student(1, 1, 'drone')] });
    assert.equal(priceList(fees({ ...data, settings: { ...SETTINGS, allow_multi_category: false } }))?.after, '');
    // Registration closed and no student: no student can be added, so the list stays closed (still above Your fees).
    const closedEmpty = fees(schoolDashboard({ cats: PRICED, open: false }));
    assert.match(priceList(closedEmpty)?.tag ?? '', /^<details class="/);
    assert.ok(closedEmpty.indexOf('>Price per student in each category<') < closedEmpty.indexOf('>Your fees</h2>'), 'closed, above Your fees');
    // No category open to schools: no list.
    const allClosed = categories({ drone: 3000 }, Object.fromEntries(categories().map((c) => [c.code, { active: false }])));
    assert.equal(priceList(fees(schoolDashboard({ cats: allClosed }))), null);
    assert.equal(fees(schoolDashboard({ cats: allClosed })).includes('Price per student in each category'), false);
  });
});

describe('the tab name', () => {
  test('"Fees & payments" (its id stays payments), and no school sentence names the old Payments tab', () => {
    const page = source('src/app/registration/dashboard/page.tsx');
    assert.match(page, /\{ id: 'overview', label: 'Overview' \}, \{ id: 'students', label: 'Students' \}, \{ id: 'payments', label: 'Fees & payments' \},\s*\{ id: 'account', label: 'Account' \},/);
    assert.match(page, /onShowPayments=\{showPayments\}/);
    assert.match(page, /const showPayments = \(\) => \{\s*flushSync\(\(\) => changeTab\('payments'\)\);/);
    const dir = 'src/app/registration/dashboard';
    for (const file of readdirSync(join(process.cwd(), dir)).filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))) {
      assert.equal(/Open Payments|Payments tab|the Payments\b/.test(source(`${dir}/${file}`)), false, file);
    }
  });
});
