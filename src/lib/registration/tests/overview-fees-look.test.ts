// The lead's browser look at the school's Overview and Fees & payments, after the organiser's "keep the price in a
// separate tab": ten changes, one describe each, numbered as in the lead's list. Static HTML (react-dom/server) and the
// source of the pages; the scroll and the focus after "Open Fees & payments" are seen in a browser.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import SettingsTab from '@/app/registration/admin/SettingsTab';
import SummaryTab from '@/app/registration/admin/SummaryTab';
import AccountTab from '@/app/registration/dashboard/AccountTab';
import OverviewTab from '@/app/registration/dashboard/OverviewTab';
import PaymentsTab from '@/app/registration/dashboard/PaymentsTab';
import StatusScreen from '@/app/registration/dashboard/StatusScreen';
import StudentsTab from '@/app/registration/dashboard/StudentsTab';
import StudentForm from '@/app/registration/StudentForm';
import { CategoryGuide, Stat, TabPanel, Tabs, cls, tabId } from '@/app/registration/ui';
import type { Payment, SchoolDashboard, Student } from '@/lib/registration/types';
import {
  SETTINGS, TODAY, account, adminOverview, catId, categories, cells, noop, payment, render, resolved, schoolDashboard,
  sentencesOf, statClass, statOf, student, tagWithId, textOf,
} from './page-fixtures';

const T1 = '2026-11-21T09:00:00.000Z';
const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const overview = (data: SchoolDashboard) => render(h(OverviewTab, { data, onAddFirst: noop, onShowPayments: noop }));
const fees = (data: SchoolDashboard) => render(h(PaymentsTab, { data, reload: async () => null, notify: noop }));
const studentsTab = (data: SchoolDashboard) => render(h(StudentsTab, { data, reload: async () => null, notify: noop, startAdding: false }));
const waiting = (data: SchoolDashboard) => render(h(StatusScreen, {
  data, onReload: async () => false, onLogout: async () => true, loadError: null, logoutError: null,
}));
const rejected = (n: number, note: string | null) => payment(n, 1, { status: 'rejected', review_note: note, reviewed_at: T1 });
const verified = (n: number, cents: number) => payment(n, 1, { amount_cents: cents, status: 'verified', reviewed_at: T1 });
const NOTICE = 'Your payment receipt was rejected: "Blurred photo". Open Fees & payments to send it again. Open Fees & payments';
const CLOSING = 'Your fees, how to pay and your payment receipts. Open Fees & payments';

// As in overview-fees.test.ts: Fire Fighter costs 50.00 and Drone 30.00; Capelli Soccer has no price and is closed to
// schools, with a student in it. Seven registrations of six children: Mirab (students 1 and 27) is in Fire Fighter and
// in Drone. "Blue" and "blue" are one team in Fire Fighter; "Blue" in Drone is another team.
const CATS = categories({ 'fire-fighter-8-9': 5000, drone: 3000 }, { 'capelli-soccer': { active: false } });
const STUDENTS = [
  student(1, 1, 'fire-fighter-8-9', { team_name: 'Red' }),
  student(2, 1, 'fire-fighter-8-9', { team_name: 'Blue' }),
  student(3, 1, 'fire-fighter-8-9', { team_name: 'blue' }),
  student(4, 1, 'fire-fighter-8-9'),
  student(5, 1, 'drone', { team_name: 'Blue' }),
  student(27, 1, 'drone', { team_name: 'Blue' }),
  student(6, 1, 'capelli-soccer'),
];
const PAYMENTS = [verified(1, 10000), payment(2, 1), rejected(3, 'Blurred photo')];

describe('1. the Total row of Students by category adds up the column', () => {
  const total = (students: Student[]) => cells(overview(schoolDashboard({ cats: CATS, students })), 'tfoot')[0];
  const note = (students: Student[]) => total(students)[0].replace(/^Total \d+ students? · \d+ teams? ?/, '');

  test('the sum of the rows on wide screens and in the phone line; the Students card still counts children', () => {
    assert.deepEqual(total(STUDENTS), ['Total 7 students · 3 teams 6 different students: 1 is in 2 categories', '7', '3']);
    assert.equal(statOf(overview(schoolDashboard({ cats: CATS, students: STUDENTS })), 'Students')?.value, '6');
    // One registration each: the sum is the number of children, and nothing is said under Total.
    assert.deepEqual(total(STUDENTS.filter((s) => s !== STUDENTS[5])), ['Total 6 students · 3 teams', '6', '3']);
  });

  test('the line under Total, said from its side, in the singular and the plural', () => {
    assert.equal(note([...STUDENTS, student(28, 1, 'capelli-soccer')]), '6 different students: 2 are in 2 categories');
    assert.equal(note([...STUDENTS, student(53, 1, 'capelli-soccer')]), '6 different students: 1 is in 3 categories');
    assert.equal(note([...STUDENTS, student(53, 1, 'capelli-soccer'), student(28, 1, 'drone')]),
      '6 different students: 2 are in more than one category');
    assert.equal(note([student(1, 1, 'fire-fighter-8-9'), student(27, 1, 'drone')]), '1 different student: 1 is in 2 categories');
    // The same child twice in one category: the server refuses it now, but older data may hold it.
    assert.equal(note([student(1, 1, 'drone'), student(27, 1, 'drone')]), '1 different student');
  });

  test('the line is under "Total" on every screen size; the phone line is for phones only', () => {
    assert.match(overview(schoolDashboard({ cats: CATS, students: STUDENTS })), new RegExp('<td class="[^"]*">Total'
      + '<div class="mt-0\\.5 text-xs font-normal text-white/60 sm:hidden">7 students · 3 teams</div>'
      + '<div class="mt-0\\.5 text-xs font-normal text-white/60">6 different students: 1 is in 2 categories</div></td>'));
  });
});

describe('2. "Open Fees & payments" lands on that tab with the tab bar in view and the focus on its tab', () => {
  test('the page puts the tab on the page, scrolls the tab bar to the top, then moves the focus to the tab', () => {
    const page = source('src/app/registration/dashboard/page.tsx');
    assert.match(page, /^import \{ flushSync \} from 'react-dom';$/m);
    assert.match(page, new RegExp(['const showPayments = \\(\\) => \\{',
      "flushSync\\(\\(\\) => changeTab\\('payments'\\)\\);",
      "tabBarRef\\.current\\?\\.scrollIntoView\\(\\{ block: 'start', behavior: scrollBehavior\\(\\) \\}\\);",
      "document\\.getElementById\\(tabId\\('school', 'payments'\\)\\)\\?\\.focus\\(\\{ preventScroll: true \\}\\);",
      '\\};'].join('\\s*')));
    assert.match(page, /<div ref=\{tabBarRef\} className="scroll-mt-4">\s*<Tabs name="school" /);
    assert.match(page, /<OverviewTab data=\{data\} onAddFirst=\{[^}]*\}\}\s*onShowPayments=\{showPayments\} \/>/);
    // The notice keeps its own scroll: changeTab empties it, and the next notice comes into view as before.
    assert.match(page, /const changeTab = \(t: Tab\) => \{\s*setTab\(t\);\s*setNotice\(null\);/);
    assert.match(page, /useEffect\(\(\) => \{\s*if \(notice\) noticeRef\.current\?\.scrollIntoView\(\{ block: 'nearest', behavior: scrollBehavior\(\) \}\);\s*\}, \[notice\]\);/);
    assert.match(page, /<div ref=\{noticeRef\} role="status" aria-live="polite" className="scroll-mt-4">/);
  });

  test('the tab that gets the focus has the id that Tabs gives it, and the panel is labelled by it', () => {
    assert.equal(tabId('school', 'payments'), 'school-tab-payments');
    const tabs = render(h(Tabs<'overview' | 'payments'>, {
      name: 'school', label: 'Your registration', active: 'payments', onChange: noop, variant: 'underline',
      tabs: [{ id: 'overview', label: 'Overview' }, { id: 'payments', label: 'Fees & payments' }],
    }));
    assert.match(tagWithId(tabs, tabId('school', 'payments')), /role="tab" aria-selected="true"[^>]*tabindex="0"/);
    assert.match(render(h(TabPanel, { name: 'school', active: 'payments', children: 'x' })), /aria-labelledby="school-tab-payments"/);
  });
});

describe('3. Fees & payments says each thing once', () => {
  const SHAPES: [string, SchoolDashboard][] = [
    ['prices, one category without, three payments', schoolDashboard({ cats: CATS, students: STUDENTS, payments: PAYMENTS })],
    ['two rejected', schoolDashboard({ cats: CATS, students: STUDENTS, payments: [rejected(3, 'Blurred photo'), rejected(4, 'Wrong reference')] })],
    ['no price yet', schoolDashboard({ students: STUDENTS, payments: PAYMENTS })],
    ['every price, not verified yet', schoolDashboard({
      cats: categories({ 'fire-fighter-8-9': 5000, drone: 3000, 'capelli-soccer': 2000 }), students: STUDENTS, payments: [payment(2, 1)],
    })],
    ['overpaid', schoolDashboard({ cats: CATS, students: STUDENTS, payments: [verified(1, 50000)] })],
    ['no student', schoolDashboard()],
  ];
  const howToPay = (data: SchoolDashboard) => /<h2 class="[^"]*">How to pay<\/h2>(.*?)<div class="mt-4 /.exec(fees(data))?.[1];

  test('How to pay holds one line, the amount left (or why there is none yet), above the payment details', () => {
    assert.equal(howToPay(SHAPES[0][1]), '<p class="mt-2 text-sm text-white/80">Left to pay: USD 160.00</p>');
    assert.equal(howToPay(SHAPES[2][1]),
      '<p class="mt-2 text-sm text-white/80">The prices are not set yet. The amount to pay will appear here when MakeX Lebanon sets them.</p>');
    assert.equal(howToPay(SHAPES[3][1]), '<p class="mt-2 text-sm text-white/80">Left to pay: USD 280.00</p>');
    assert.equal(howToPay(SHAPES[4][1]), '<p class="mt-2 text-sm text-white/80">Overpaid: USD 240.00</p>');
  });

  test('no sentence is said twice on the tab, whatever the prices and payments', () => {
    for (const [name, data] of SHAPES) {
      const all = sentencesOf(fees(data));
      assert.ok(all.length >= 3, `${name}: ${all.length} sentences`);
      assert.deepEqual(all.filter((x, i) => all.indexOf(x) !== i), [], name);
    }
  });

  test('Total to pay has no note while the blue notice says which registrations wait for a price', () => {
    const html = fees(SHAPES[0][1]);
    assert.deepEqual(statOf(html, 'Total to pay'), { value: 'USD 260.00', note: null });
    assert.match(textOf(html), /The price of 1 category is not set yet, so 1 registration is not counted in the total\./);
    // With no price at all, "To be announced" keeps its short note.
    assert.deepEqual(statOf(fees(SHAPES[2][1]), 'Total to pay'), { value: 'To be announced', note: 'Prices not set yet' });
  });
});

describe('4. the Overview\'s rejected notice', () => {
  test('one receipt with a note ends with "Open Fees & payments to send it again."; "to read why" only for several', () => {
    const notice = (payments: Payment[]) => textOf(/<span class="min-w-0 break-words">(.*?)<\/span>/
      .exec(overview(schoolDashboard({ cats: CATS, students: STUDENTS, payments })))?.[1] ?? '');
    assert.equal(notice([rejected(3, 'Blurred photo')]), 'Your payment receipt was rejected: "Blurred photo". Open Fees & payments to send it again.');
    assert.equal(notice([rejected(3, null)]), 'Your payment receipt was rejected. Open Fees & payments to send it again.');
    assert.equal(notice([rejected(3, 'Blurred photo'), rejected(4, 'Wrong reference')]),
      '2 payment receipts were rejected. Open Fees & payments to read why and send them again.');
  });
});

describe('5. the stat grids', () => {
  const ACROSS_ON_PHONE = `${cls.stat} col-span-2 sm:col-span-1`;

  test('the Overview: two columns on a phone with Teams across both, three from sm up, no five-column layout', () => {
    const html = overview(schoolDashboard({ cats: CATS, students: STUDENTS }));
    assert.match(html, /<div class="grid grid-cols-2 sm:grid-cols-3 gap-3"><div class="[^"]*"><div class="[^"]*">Students<\/div>/);
    assert.equal(html.includes('lg:grid-cols-5'), false);
    assert.equal(statClass(html, 'Students'), cls.stat);
    assert.equal(statClass(html, 'Categories'), cls.stat);
    assert.equal(statClass(html, 'Teams'), ACROSS_ON_PHONE);
  });

  test('Fees & payments: the five figures as before, the last one (Left to pay or Overpaid) across both columns on a phone', () => {
    const cases: [string, SchoolDashboard][] = [
      ['Left to pay', schoolDashboard({ cats: CATS, students: STUDENTS, payments: PAYMENTS })],
      ['Overpaid', schoolDashboard({ cats: CATS, students: STUDENTS, payments: [verified(1, 50000)] })],
    ];
    for (const [last, data] of cases) {
      const html = fees(data);
      assert.ok(html.includes(`<div class="${cls.statGrid}">`), last);
      for (const label of ['Registrations', 'Total to pay', 'Paid (verified)', 'Not verified yet']) {
        assert.equal(statClass(html, label), cls.stat, `${last}: ${label}`);
      }
      assert.equal(statClass(html, last), ACROSS_ON_PHONE);
    }
  });

  test('a stat given no place keeps its card as before (the organiser\'s Summary)', () => {
    assert.equal(render(h(Stat, { label: 'Schools', value: '3' })),
      `<div class="${cls.stat}"><div class="${cls.statLabel}">Schools</div><div class="${cls.statValue}">3</div></div>`);
    assert.equal(statClass(render(h(SummaryTab, { data: adminOverview([account(1)], STUDENTS, [], CATS) })), 'Still to receive'), cls.stat);
  });
});

describe('6. Students by category from sm up', () => {
  test('the category in a third of the width, a narrow Students column, then the teams left-aligned next to it', () => {
    const html = overview(schoolDashboard({ cats: CATS, students: STUDENTS }));
    const th = (label: string) => new RegExp(`<th class="([^"]*)">${label}</th>`).exec(html)?.[1].split(' ') ?? [];
    assert.ok(th('Category').includes('sm:w-1/3') && th('Category').includes('text-left'), th('Category').join(' '));
    assert.ok(th('Students').includes('sm:w-28') && th('Students').includes('text-right'), th('Students').join(' '));
    assert.ok(th('Teams').includes('text-left'), th('Teams').join(' '));
    assert.equal(th('Teams').some((c) => c === 'text-right' || c.startsWith('sm:w-')), false, 'Teams takes the rest of the width');
    // Each row and the total: the students right-aligned under their heading, the teams left-aligned under theirs.
    const part = (name: string) => new RegExp(`<${name}[^>]*>(.*?)</${name}>`).exec(html)?.[1] ?? '';
    const rows = [...`${part('tbody')}${part('tfoot')}`.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)]
      .map((r) => [...r[1].matchAll(/<td class="([^"]*)">/g)].map((c) => c[1].split(' ')));
    assert.equal(rows.length, 4);
    for (const [, students, teams] of rows) {
      assert.ok(students.includes('text-right'), students.join(' '));
      assert.ok(teams.includes('text-left') && !teams.includes('text-right') && teams.includes('pl-6'), teams.join(' '));
    }
  });
});

describe('7. the closing card, and the tab name in a sentence', () => {
  test('a short line next to the button, last on the Overview', () => {
    assert.match(overview(schoolDashboard({ cats: CATS, students: STUDENTS })), new RegExp('<p class="text-sm text-white/70">Your fees, how to '
      + 'pay and your payment receipts\\.</p><button type="button" class="[^"]*">Open Fees &amp; payments</button></div></div></div>$'));
  });

  test('"Fees & payments" never breaks across two lines in a sentence of a school screen', () => {
    // Buttons left out: the button is a box of its own and moves to the next line whole.
    const inText = (html: string) => [...html.replace(/<button[^>]*>[\s\S]*?<\/button>/g, ' ').matchAll(/Fees\s+&amp;\s+payments/g)]
      .map((m) => m[0]);
    const NBSP = 'Fees &amp; payments';
    const notices = [[rejected(3, 'Blurred photo')], [rejected(3, null)], [rejected(3, 'Blurred photo'), rejected(4, 'Wrong reference')]];
    for (const payments of notices) {
      for (const students of [STUDENTS, []]) {
        assert.deepEqual(inText(overview(schoolDashboard({ cats: CATS, students, payments }))), [NBSP]);
      }
    }
    const data = schoolDashboard({ cats: CATS, students: STUDENTS, payments: notices[2] });
    const screens = [overview(data), fees(data), studentsTab(data), render(h(AccountTab, { data, notify: noop })),
      waiting(schoolDashboard({ cats: CATS, account: account(1, { status: 'pending' }) }))];
    for (const html of screens) for (const found of inText(html)) assert.equal(found, NBSP);
  });
});

describe('8. the Overview with no student', () => {
  test('no figures: the empty state first (after a rejected receipt, if any), then the closing card', () => {
    for (const open of [true, false]) {
      for (const payments of [[], [rejected(3, 'Blurred photo')]]) {
        const html = overview(schoolDashboard({ open, payments }));
        for (const label of ['Students', 'Categories', 'Teams']) assert.equal(statOf(html, label), null, label);
        const empty = open ? 'No students registered yet. Add your first student' : 'No students were registered before registration closed.';
        assert.equal(textOf(html), `${payments.length > 0 ? `${NOTICE} ` : ''}${empty} ${CLOSING}`);
      }
    }
  });
});

describe('9. the price stays on Fees & payments', () => {
  test('the Students tab: each category with its students and teams, counted and worded as on the Overview; no price', () => {
    const html = studentsTab(schoolDashboard({ cats: CATS, students: STUDENTS }));
    // The same words as the Overview's phone lines ("4 students · 2 teams"): one name for one count (final check, point b).
    assert.deepEqual([...html.matchAll(/<h2 class="[^"]*">([^<]*)<\/h2><p class="text-white\/60 text-sm">([^<]*)<\/p>/g)].map((m) => [m[1], m[2]]), [
      ['Fire Fighter 8–9', '4 students · 2 teams'],
      ['Capelli Soccer (all ages)', '1 student · 0 teams'],
      ['Drone (all ages)', '2 students · 1 team'],
    ]);
    const text = textOf(html);
    for (const words of [/USD/, /per student/i, /price/i, /\d\.\d\d/]) assert.equal(words.test(text), false, String(words));
    // The guide keeps the birth dates.
    assert.match(text, /Which category\? Birth dates for each category .*Fire Fighter 8–9 · born 2 January 2017 to 1 January 2019 /);
  });

  test('the school\'s student form leaves the price out and keeps the age hint; a form without the prop keeps the price', () => {
    const cats = categories({ 'fire-fighter-8-9': 5000 });
    const form = (over: { showPrice?: boolean; organiser?: boolean }) => render(h(StudentForm, {
      mode: 'add', categories: cats, settings: SETTINGS, today: TODAY, students: [], accounts: over.organiser ? [account(1)] : undefined,
      prefill: { first_name: 'Mira', last_name: 'Quillfeather', date_of_birth: '2018-03-12', category_id: catId('fire-fighter-8-9') },
      onSubmit: async () => ({ ok: false as const, status: 500, error: 'not sent in this test' }), onSaved: noop, onClose: noop, ...over,
    }));
    const school = form({ showPrice: false });
    assert.equal(school.includes('id="category_id-price"'), false);
    assert.match(tagWithId(school, 'category_id'), /aria-describedby="category_id-live"/);
    assert.equal(/USD|per student|price/i.test(textOf(school)), false);
    assert.match(textOf(school), /Born 12 March 2018: 8 years old on 1 January 2027\. Fits Fire Fighter 8–9\./);
    for (const [name, html] of [['no prop', form({})], ['organiser', form({ organiser: true })]]) {
      assert.match(tagWithId(html, 'category_id'), /aria-describedby="category_id-price category_id-live"/, name);
      assert.match(html, /<p id="category_id-price" class="[^"]*">USD 50\.00 per student\.<\/p>/, name);
    }
  });

  test('the school\'s Students tab passes it; the organiser\'s does not; a school waiting for approval keeps the prices', () => {
    const school = source('src/app/registration/dashboard/StudentsTab.tsx');
    assert.match(school, /<CategoryGuide categories=\{data\.categories\} referenceDate=\{ref\} currency=\{currency\} prices=\{false\} \/>/);
    assert.match(school, /\n\s*showPrice=\{false\}\n/);
    assert.equal(/formatMoney|price_cents/.test(school), false);
    assert.equal(/showPrice|prices=/.test(source('src/app/registration/admin/StudentsTab.tsx')), false);
    // The waiting screen has no tabs: its guide keeps the prices, as before.
    assert.match(textOf(waiting(schoolDashboard({ cats: CATS, account: account(1, { status: 'pending' }) }))),
      /Fire Fighter 8–9 · born 2 January 2017 to 1 January 2019 · USD 50\.00 per student/);
  });

  test('Fees & payments has the price of every open category, also one the school has no student in (review finding)', () => {
    // Fire Fighter costs 50.00 and Drone 30.00; the school has one student, in Fire Fighter, and wants to know what a Drone
    // student would cost before it registers one.
    const data = schoolDashboard({ cats: categories({ 'fire-fighter-8-9': 5000, drone: 3000 }), students: [student(1, 1, 'fire-fighter-8-9')] });
    assert.match(textOf(fees(data)), /Price per student in each category .*Fire Fighter 8–9 · USD 50\.00 per student .*Drone \(all ages\) · USD 30\.00 per student /);
    // That tab only: not on the Overview, the Students tab or the Account tab.
    for (const html of [overview(data), studentsTab(data), render(h(AccountTab, { data, notify: noop }))]) assert.equal(html.includes('USD 30.00'), false);
  });

  test('CategoryGuide: prices={false} leaves the price out of each line; without it, the lines as before', () => {
    const guide = (prices?: boolean) => textOf(render(h(CategoryGuide, { categories: CATS, referenceDate: '2027-01-01', currency: 'USD', prices })));
    assert.equal(/USD|per student|price/i.test(guide(false)), false);
    assert.match(guide(false), /Fire Fighter 8–9 · born 2 January 2017 to 1 January 2019 /);
    assert.match(guide(), /Fire Fighter 8–9 · born 2 January 2017 to 1 January 2019 · USD 50\.00 per student /);
    assert.match(guide(), / · price to be announced /);
  });
});

describe('10. the organiser\'s pages name the school\'s tab as the school sees it', () => {
  test('Settings: the payment details are shown on the school\'s Fees & payments tab', () => {
    const html = render(h(SettingsTab, { reload: resolved, notify: noop, data: adminOverview([account(1)], [], []), draft: null, onDraft: noop }));
    assert.equal(html.split('Shown to approved schools on their Fees &amp; payments tab.').length - 1, 3);
    assert.equal(/Payments tab/.test(html), false);
  });

  test('README says what a school sees on its Fees & payments tab', () => {
    const readme = source('README.md');
    assert.match(readme, /On its Fees & payments tab, a school sees `Total to pay`, `Paid \(verified\)`, `Not verified yet` and `Left to pay` \(or `Overpaid`\)/);
    assert.equal(/(school's|their|its) (Overview|Payments) tab/i.test(readme), false);
  });
});
