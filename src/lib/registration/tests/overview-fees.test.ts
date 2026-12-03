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
import type { Payment, SchoolDashboard } from '@/lib/registration/types';
import { SETTINGS, categories, noop, payment, render, schoolDashboard, statOf, student, textOf } from './page-fixtures';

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

/** The text of each cell of each row of the first tbody or tfoot. */
function cells(html: string, part: 'tbody' | 'tfoot'): string[][] {
  const rows = new RegExp(`<${part}[^>]*>(.*?)</${part}>`).exec(html)?.[1] ?? '';
  return [...rows.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((c) => textOf(c[1])));
}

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
      assert.match(text, /Fees, payments and how to pay are in Fees & payments\. Open Fees & payments$/, `${name}: the way to the money, last`);
      assert.ok(fees(data).includes(data.settings.currency), `${name}: the money is on Fees & payments`);
    }
  });

  test('the stats: children (once in two categories), categories used of those open, teams; notes in the singular and plural', () => {
    const html = overview(schoolDashboard({ cats: CATS, students: STUDENTS }));
    assert.deepEqual(statOf(html, 'Students'), { value: '6', note: '7 registrations: 1 student is in 2 categories' });
    assert.deepEqual(statOf(html, 'Categories'), { value: '3', note: 'of 9 open' });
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

  test('"of k open" only when categories are open and the school does not use more of them than are open', () => {
    const openOnly = (codes: string[]) => categories({}, Object.fromEntries(categories()
      .filter((c) => !codes.includes(c.code)).map((c) => [c.code, { active: false }])));
    const stat = (codes: string[], students: typeof STUDENTS) => statOf(overview(schoolDashboard({ cats: openOnly(codes), students })), 'Categories');
    assert.deepEqual(stat(['drone', 'fire-fighter-8-9', 'capelli-soccer'], STUDENTS), { value: '3', note: 'of 3 open' });
    assert.deepEqual(stat(['drone'], STUDENTS), { value: '3', note: null }, '3 used, 1 open: the closed ones still count');
    assert.deepEqual(stat([], []), { value: '0', note: null });
    assert.deepEqual(statOf(overview(schoolDashboard()), 'Categories'), { value: '0', note: 'of 10 open' });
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
    // A child in two categories counts once in the total, as in the Students stat.
    assert.deepEqual(cells(html, 'tfoot'), [['Total 6 students · 3 teams', '6', '3']]);
  });

  test('on a phone the two number columns are hidden and the lines under the category say the same', () => {
    const html = overview(schoolDashboard({ cats: CATS, students: STUDENTS }));
    assert.deepEqual([...html.matchAll(PHONE_LINE)].map((m) => m[1]),
      ['4 students · 2 teams', '1 student · 0 teams', '2 students · 1 team', '6 students · 3 teams']);
    assert.deepEqual([...html.matchAll(/<div class="[^"]* wrap-anywhere sm:hidden">([^<]*)<\/div>/g)].map((m) => m[1]),
      ['Blue, Red', '1 without a team name', '1 without a team name', 'Blue']);
    const numberCells = [...html.matchAll(/<td class="([^"]*)">\d/g)].map((m) => m[1]);
    assert.equal(numberCells.length, 8);
    for (const classes of numberCells) assert.match(classes, /^hidden sm:table-cell /);
    // A team name can have 60 characters with no space: it breaks anywhere instead of widening the table.
    for (const m of html.matchAll(/<div class="([^"]*)">Blue, Red<\/div>/g)) assert.match(m[1], /(^| )wrap-anywhere( |$)/);
  });

  test('no student yet: the empty state as before, the stats at 0, no table, and the way to the fees', () => {
    const open = overview(schoolDashboard());
    assert.equal(textOf(open), 'Students 0 Categories 0 of 10 open Teams 0 No students registered yet. Add your first student '
      + 'Fees, payments and how to pay are in Fees & payments. Open Fees & payments');
    assert.equal(open.includes('<table'), false);
    const closed = textOf(overview(schoolDashboard({ open: false })));
    assert.match(closed, /Teams 0 No students were registered before registration closed\. Fees, payments/);
    assert.equal(closed.includes('Add your first student'), false);
  });

  test('a rejected receipt comes first, with its note and without its amount; a blank note; several; answered', () => {
    const text = (payments: Payment[]) => textOf(overview(schoolDashboard({ cats: CATS, students: STUDENTS, payments })));
    assert.match(text([rejected(3, 'Blurred photo')]),
      /^Your payment receipt was rejected: "Blurred photo"\. Open Fees & payments to read why and send it again\. Open Fees & payments Students 6 /);
    for (const note of [null, '', '  ']) {
      assert.match(text([rejected(3, note)]), /^Your payment receipt was rejected\. Open Fees & payments to send it again\. Open Fees & payments Students /);
    }
    assert.match(text([rejected(3, 'Blurred photo'), rejected(4, 'Wrong reference')]),
      /^2 payment receipts were rejected\. Open Fees & payments to read why and send them again\. Open Fees & payments Students /);
    assert.match(text([rejected(3, 'Blurred photo'), payment(5, 1, { created_at: '2026-11-22T08:00:00.000Z' })]), /^Students 6 /);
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

  test('the rejected payment with its amount, Your fees, the price notice and Fees by category, then the parts as before', () => {
    const html = fees(schoolDashboard({ cats: CATS, students: STUDENTS, payments: PAYMENTS }));
    const order = ['Your payment of USD 120.50 was rejected', '>Your fees</h2>', 'The price of 1 category is not set yet', '>Fees by category</h2>',
      '>How to pay</h2>', '>Send a payment receipt</h2>', '>Your payments</h2>'].map((x) => html.indexOf(x));
    assert.ok(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])), order.join(' < '));
    const notice = /<div class="rounded-xl px-4 py-3 text-sm border bg-amber-500\/10[^"]*">(.*?)<\/div>/.exec(html);
    assert.ok(notice, 'the warning');
    assert.equal(textOf(notice[1]), 'Your payment of USD 120.50 was rejected: "Blurred photo". Send the receipt again below.');
    assert.equal(notice[1].includes('<button'), false, 'no button: the receipt form is on this tab');
    assert.deepEqual(statOf(html, 'Registrations'), { value: '7', note: '6 students' });
    assert.deepEqual(statOf(html, 'Total to pay'), { value: 'USD 260.00', note: 'Counts only categories with a price. 1 more registration has no price yet.' });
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

  test('no price set yet: "To be announced", the notice as before, and "to be announced" in the table total', () => {
    const html = fees(schoolDashboard({ students: STUDENTS }));
    assert.deepEqual(statOf(html, 'Total to pay'), { value: 'To be announced', note: 'Prices not set yet' });
    assert.deepEqual(statOf(html, 'Left to pay'), { value: '—', note: 'Prices not set yet' });
    assert.match(textOf(html), /The prices of 3 categories are not set yet, so 7 registrations are not counted in the total\. The total will be updated when MakeX Lebanon sets the prices\./);
    assert.deepEqual(cells(html, 'tfoot'), [['Total 7 registrations', '7', '', 'to be announced']]);
  });

  test('no student: Your fees at zero, and no Fees by category', () => {
    const html = fees(schoolDashboard());
    assert.deepEqual(statOf(html, 'Registrations'), { value: '0', note: null });
    assert.deepEqual(statOf(html, 'Total to pay'), { value: 'USD 0.00', note: null });
    assert.equal(html.includes('Fees by category'), false);
  });
});

describe('the tab name', () => {
  test('"Fees & payments" (its id stays payments), and no school sentence names the old Payments tab', () => {
    const page = source('src/app/registration/dashboard/page.tsx');
    assert.match(page, /\{ id: 'overview', label: 'Overview' \}, \{ id: 'students', label: 'Students' \}, \{ id: 'payments', label: 'Fees & payments' \},\s*\{ id: 'account', label: 'Account' \},/);
    assert.match(page, /onShowPayments=\{\(\) => changeTab\('payments'\)\}/);
    const dir = 'src/app/registration/dashboard';
    for (const file of readdirSync(join(process.cwd(), dir)).filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))) {
      assert.equal(/Open Payments|Payments tab|the Payments\b/.test(source(`${dir}/${file}`)), false, file);
    }
  });
});
