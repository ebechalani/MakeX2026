// The school and organiser pages as static HTML (react-dom/server): the fixes of the three reviews of the pages that can
// be seen without a browser. The keyboard, the focus, the dialogs and the requests are checked in a browser (fixB report).
// Only modules and exports that existed before the fixes are imported here, so that each test can be run on the old code.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import AccountsTab from '@/app/registration/admin/AccountsTab';
import AdminPaymentsTab from '@/app/registration/admin/PaymentsTab';
import ReviewModal from '@/app/registration/admin/ReviewModal';
import SettingsTab from '@/app/registration/admin/SettingsTab';
import AdminStudentsTab from '@/app/registration/admin/StudentsTab';
import SummaryTab from '@/app/registration/admin/SummaryTab';
import AccountTab from '@/app/registration/dashboard/AccountTab';
import OverviewTab from '@/app/registration/dashboard/OverviewTab';
import PaymentsTab from '@/app/registration/dashboard/PaymentsTab';
import StatusScreen from '@/app/registration/dashboard/StatusScreen';
import StudentsTab from '@/app/registration/dashboard/StudentsTab';
import SignupPage from '@/app/registration/signup/page';
import StudentForm from '@/app/registration/StudentForm';
import { Tabs, cls } from '@/app/registration/ui';
import {
  SETTINGS, TODAY, account, adminOverview, categories, noop, payment, render, resolved, schoolDashboard, statOf, student,
  tagWithId, textOf,
} from './page-fixtures';

const T1 = '2026-11-21T09:00:00.000Z';
const REJECTED = payment(1, 1, { status: 'rejected', review_note: 'Wrong amount', reviewed_at: '2026-11-21T09:00:00.000Z' });
const schoolProps = { reload: async () => null, notify: noop }; // the school's reload resolves to its dashboard, or null
const adminProps = { reload: resolved, notify: noop };

describe('school Fees & payments tab', () => {
  test('UX 1a: on a phone each payment is a card with its status and note; the table is for sm and up, Receipt not sticky', () => {
    const html = render(h(PaymentsTab, { ...schoolProps, data: schoolDashboard({ payments: [REJECTED] }) }));
    const cards = /<ul class="space-y-3 sm:hidden">(.*?)<\/ul>/.exec(html);
    assert.ok(cards, 'a list of cards for phones');
    assert.match(textOf(cards[1]), /Rejected USD 120\.50 18 November 2026 · OMT · OMT-1 Note: Wrong amount/);
    assert.match(cards[1], /class="mt-2 break-words text-sm text-red-300"/);
    assert.match(html, /<div class="[^"]*hidden sm:block"[^>]*>\s*<table/);
    assert.equal(html.includes('sticky right-0'), false, 'no sticky column over the status and the note');
  });

  test('UX 14: the hints and errors of the receipt form are tied to their fields; UX 21: the fields sit in a fieldset', () => {
    const html = render(h(PaymentsTab, { ...schoolProps, data: schoolDashboard() }));
    assert.match(tagWithId(html, 'reference'), /aria-describedby="reference-hint"/);
    assert.match(tagWithId(html, 'receipt'), /aria-describedby="receipt-hint"/);
    assert.match(html, /<fieldset class="m-0 min-w-0 space-y-4 border-0 p-0">[\s\S]*id="method"[\s\S]*id="receipt"[\s\S]*<\/fieldset>/);
  });

  test('correctness 2: no price anywhere and no student, one verified payment of USD 20: the simulator fee, paid in full (review P1)', () => {
    const paid = render(h(PaymentsTab, { ...schoolProps,
      data: schoolDashboard({ payments: [payment(2, 1, { amount_cents: 2000, status: 'verified', reviewed_at: T1 })] }) }));
    assert.match(textOf(paid), /How to pay Left to pay: USD 0\.00 Bank transfer /);
    assert.deepEqual(statOf(paid, 'Left to pay'), { value: 'USD 0.00', note: 'Paid in full' });
    assert.equal(textOf(paid).includes('Overpaid'), false);
  });

  test('correctness 2: an account without the simulator fee, no price anywhere and no student, one verified payment: "Overpaid", as in Your fees above it', () => {
    const data = schoolDashboard({ account: account(1, { sim_fee_waived: true }),
      payments: [payment(2, 1, { amount_cents: 2000, status: 'verified', reviewed_at: T1 })] });
    const fees = render(h(PaymentsTab, { ...schoolProps, data }));
    const html = textOf(fees);
    assert.match(html, /How to pay Overpaid: USD 20\.00 Bank transfer /);
    assert.equal(html.includes('The prices are not set yet'), false);
    assert.deepEqual(statOf(fees, 'Overpaid'), { value: 'USD 20.00', note: 'You paid more than the total.' });
    assert.equal(html.split('You paid more than the total.').length, 2, 'said once, under Overpaid');
  });

  test('UX 10: registrations without a price are mentioned on the tab where the amount is chosen, once, above How to pay', () => {
    // Your fees now sits on this tab, just above How to pay, and says it; How to pay said it a second time (the lead's
    // browser look), so it gives only the amount left to pay.
    const cats = categories({ 'fire-fighter-8-9': 5000 });
    const students = [student(1, 1, 'fire-fighter-8-9'), ...[2, 3, 4].map((n) => student(n, 1, 'drone'))];
    const html = textOf(render(h(PaymentsTab, { ...schoolProps, data: schoolDashboard({ cats, students }) })));
    assert.match(html, /The price of 1 category is not set yet, so 3 registrations are not counted in the total\. The total will be updated when MakeX Lebanon sets the prices\. .* How to pay Left to pay: USD 50\.00 Bank transfer /);
    assert.equal(html.match(/not set yet|no price yet/g)?.length, 1);
  });

  test('correctness 6: each figure judged by its label (verified, not verified yet, left to pay)', () => {
    const cats = categories({ 'fire-fighter-8-9': 10000 });
    const payments = [payment(4, 1, { amount_cents: 6000, status: 'verified', reviewed_at: T1 }), payment(5, 1, { amount_cents: 4000 })];
    const html = render(h(PaymentsTab, { ...schoolProps, data: schoolDashboard({ cats, students: [student(1, 1, 'fire-fighter-8-9'), student(2, 1, 'fire-fighter-8-9')], payments }) }));
    assert.equal(statOf(html, 'Total to pay')?.value, 'USD 200.00');
    assert.equal(statOf(html, 'Paid (verified)')?.value, 'USD 60.00');
    assert.equal(statOf(html, 'Not verified yet')?.value, 'USD 40.00');
    assert.deepEqual(statOf(html, 'Left to pay'), { value: 'USD 140.00', note: 'USD 40.00 is not verified yet. When it is verified, you will have USD 100.00 left to pay.' });
  });
});

describe('school Overview tab', () => {
  test('UX 1b: a rejected payment with no later receipt is shown first, with its note and a way to Fees & payments', () => {
    const html = render(h(OverviewTab, { data: schoolDashboard({ payments: [REJECTED] }), onAddFirst: noop, onShowPayments: noop }));
    assert.match(textOf(html), /^Your payment receipt was rejected: "Wrong amount"\. Open Fees & payments to send it again\. Open Fees & payments /);
    assert.match(html, /<button type="button" class="[^"]*">Open Fees &amp; payments<\/button>/);
    // Answered: a receipt sent after the rejection.
    const later = payment(3, 1, { created_at: '2026-11-22T08:00:00.000Z' });
    const answered = render(h(OverviewTab, { data: schoolDashboard({ payments: [REJECTED, later] }), onAddFirst: noop, onShowPayments: noop }));
    assert.equal(textOf(answered).includes('was rejected'), false);
  });
});

describe('school Students tab', () => {
  const students = [student(1, 1, 'fire-fighter-8-9', { team_name: 'Blue' })];

  test('UX 6: on a phone the date of birth, the age and the team are under the name; the buttons are further apart', () => {
    const html = render(h(StudentsTab, { ...schoolProps, startAdding: false, data: schoolDashboard({ students }) }));
    assert.match(html, /<div class="mt-0\.5 text-xs text-white\/60 sm:hidden">12 March 2018 · 8 years · Team Blue<\/div>/);
    // An all-ages category can hold a child of 1: "1 year", not "1 years".
    const toddler = render(h(StudentsTab, { ...schoolProps, startAdding: false,
      data: schoolDashboard({ students: [student(2, 1, 'drone', { date_of_birth: '2025-06-01' })] }) }));
    assert.match(toddler, /sm:hidden">1 June 2025 · 1 year<\/div>/);
    assert.match(html, /<th class="[^"]*hidden sm:table-cell">Date of birth<\/th>/);
    assert.match(html, /class="flex flex-col items-end gap-2 sm:flex-row sm:items-center sm:justify-end sm:gap-1"/);
  });

  test('correctness 6: closed registration shows no Add, Edit, Add to another category or Remove; open shows them', () => {
    const buttons = (open: boolean) => [...render(h(StudentsTab, { ...schoolProps, startAdding: false, data: schoolDashboard({ students, open }) }))
      .matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
    // Simulator sign-up: the Copy buttons of the codes are there in both cases on purpose (the codes keep working when
    // registration is closed): "Copy all codes", then one Copy under the name (below xl) and one in the code column (xl up).
    const copies = ['Copy all codes', 'Copy', 'Copy'];
    assert.deepEqual(buttons(false), copies);
    assert.deepEqual(buttons(true), ['Add a student', ...copies, 'Edit', 'Add to another category', 'Remove']);
  });
});

describe('student form', () => {
  // Fire Cadet narrowed to 5–5 after Mira (4 years old on 1 January 2027) was added (README, age exception D11).
  const cats = categories({}, { 'fire-cadet-4-5': { min_age: 5 } });
  const mira = student(9, 1, 'fire-cadet-4-5', { date_of_birth: '2022-06-15' });
  const form = (mode: 'add' | 'edit') => render(h(StudentForm, {
    mode, categories: cats, settings: SETTINGS, today: TODAY, students: [mira],
    initial: mode === 'edit' ? mira : undefined,
    prefill: mode === 'add' ? { date_of_birth: mira.date_of_birth, category_id: mira.category_id, first_name: 'Mira', last_name: 'Quillfeather' } : undefined,
    onSubmit: async () => ({ ok: false as const, status: 500, error: 'not sent in this test' }), onSaved: noop, onClose: noop,
  }));

  test('correctness 1: an edit that keeps the date of birth and the category shows no age refusal (design 3.2)', () => {
    assert.equal(textOf(form('edit')).includes('cannot be registered'), false);
    assert.match(textOf(form('add')), /is 4 years old on 1 January 2027, so cannot be registered in Fire Cadet 5\./);
  });

  test('WP4 report: in the organiser\'s Add form, two schools with the same name are told apart by their username', () => {
    const accounts = [account(1, { org_name: 'Cedar Test School' }), account(2, { org_name: 'cedar test school' }), account(3)];
    const html = render(h(StudentForm, {
      mode: 'add', categories: cats, settings: SETTINGS, today: TODAY, students: [], accounts, organiser: true,
      onSubmit: async () => ({ ok: false as const, status: 500, error: 'not sent in this test' }), onSaved: noop, onClose: noop,
    }));
    const options = [...html.matchAll(/<option value="[^"]*">([^<]*)<\/option>/g)].map((m) => m[1]);
    for (const label of ['Cedar Test School (testschool1)', 'cedar test school (testschool2)', 'Test School 3']) {
      assert.ok(options.includes(label), label);
    }
  });

  test('UX 14: hints, errors and the live age hint are tied to their fields', () => {
    const html = form('add');
    assert.match(tagWithId(html, 'team_name'), /aria-describedby="team_name-hint"/);
    assert.match(tagWithId(html, 'parent_phone'), /aria-describedby="parent_phone-hint"/);
    // The price line under the select is read too (final review, finding 15).
    assert.match(tagWithId(html, 'category_id'), /aria-describedby="category_id-price category_id-live"/);
    assert.match(html, /<p id="category_id-live" role="status"/);
  });
});

describe('sign-up, account and waiting screen', () => {
  test('UX 14: sign-up and password fields read their hints; UX 20: the School/Club radios are taller', () => {
    const signup = render(h(SignupPage));
    for (const id of ['phone', 'username', 'password']) assert.match(tagWithId(signup, id), new RegExp(`aria-describedby="${id}-hint"`));
    assert.match(signup, /<label for="org_type_school" class="flex items-start gap-2 text-sm text-white\/80 py-2">/);
    const accountTab = render(h(AccountTab, { data: schoolDashboard(), notify: noop }));
    assert.match(tagWithId(accountTab, 'new_password'), /aria-describedby="new_password-hint"/);
  });

  test('UX 9 and 23: the waiting screen shows a failed check and the phone grouped; its status line is always there', () => {
    const html = render(h(StatusScreen, {
      data: schoolDashboard({ account: account(1, { status: 'pending' }) }), onReload: async () => false, onLogout: async () => true,
      loadError: 'No connection. Check your internet and try again.', logoutError: null,
    }));
    assert.match(textOf(html), /on \+961 35 550 101 when it is approved/);
    assert.match(textOf(html), /No connection\. Check your internet and try again\./);
    assert.match(html, /<p role="status" class="text-sm text-slate-300"><\/p>/);
  });
});

describe('organiser tabs', () => {
  test('UX 5 and correctness 3: Summary shows what owing schools still owe; overpayments are a note, not netted', () => {
    const cats = categories({ 'fire-fighter-8-9': 10000 });
    const accounts = [account(1, { org_name: 'Kestrel Test School' }), account(2, { org_name: 'Larch Test Club', org_type: 'club' })];
    const students = [student(1, 1, 'fire-fighter-8-9'), student(2, 1, 'fire-fighter-8-9'), student(3, 2, 'fire-fighter-8-9')];
    const payments = [payment(1, 1, { amount_cents: 10000, status: 'verified', reviewed_at: T1 }), payment(2, 1, { amount_cents: 4000 }),
      payment(3, 2, { amount_cents: 54000, status: 'verified', reviewed_at: T1 })];
    const html = render(h(SummaryTab, { data: adminOverview(accounts, students, payments, cats) }));
    assert.deepEqual(statOf(html, 'Still to receive'), { value: 'USD 100.00', note: 'Overpaid by some schools: USD 440.00' });
    assert.equal(statOf(html, 'Overpaid'), null);
    assert.equal(statOf(html, 'Not verified yet')?.value, 'USD 40.00');
  });

  test('UX 3, 19 and 4: the review shows the receipt as a link to the full size, starts from the stored note, in a <dialog>', () => {
    const data = adminOverview([account(1)], [], [REJECTED]);
    const html = render(h(ReviewModal, { ...adminProps, data, paymentId: REJECTED.id, previous: null, nextPending: () => null, onShowNext: noop, onClose: noop }));
    const href = `/api/registration/admin/payments/${REJECTED.id}/receipt`;
    assert.match(html, new RegExp(`<a href="${href}" target="_blank" rel="noopener noreferrer" class="block cursor-zoom-in"><img src="${href}"`));
    assert.match(html, new RegExp(`<a href="${href}" target="_blank" rel="noopener noreferrer" class="[^"]*">Open the receipt in a new tab</a>`));
    assert.match(html, /<textarea id="note"[^>]*>Wrong amount<\/textarea>/);
    assert.match(textOf(html), /Verifying removes this rejection note unless you change it\./);
    assert.match(html, /<dialog aria-label="Payment of Test School 1"/);
    assert.match(html, /<button type="button" aria-label="Close" class="[^"]*min-h-11 min-w-11[^"]*">×<\/button>/);
  });

  test('UX 11: All payments has no Reviewed column (the date is under the status); Students has no Added column', () => {
    const data = adminOverview([account(1)], [student(1, 1, 'drone')], [REJECTED]);
    const payments = render(h(AdminPaymentsTab, { ...adminProps, data }));
    assert.equal(/<th[^>]*>Reviewed<\/th>/.test(payments), false);
    assert.match(payments, /Rejected<\/span><div class="mt-1 text-xs text-white\/60"><span class="sr-only">Reviewed on <\/span><span class="whitespace-nowrap">21 Nov 2026,<\/span> <span class="whitespace-nowrap">11:00<\/span><\/div>/);
    assert.match(payments, /<span class="whitespace-nowrap">20 Nov 2026,<\/span> <span class="whitespace-nowrap">12:00<\/span>/);
    const students = render(h(AdminStudentsTab, { ...adminProps, data }));
    assert.equal(/<th[^>]*>Added<\/th>/.test(students), false);
  });

  test('UX 11 on a phone: the hidden "Reviewed on" label stays inside the scrolling table frame, so the page does not widen', () => {
    // A scrolling frame clips an absolutely placed label (sr-only) only when the frame is its containing block. Without
    // `relative`, the labels of the Status column made the 390 px page 802 px wide and pushed the review dialog off the
    // screen (fixB browser walk).
    assert.match(cls.tableWrap, /(^| )relative( |$)/);
    const data = adminOverview([account(1)], [student(1, 1, 'drone')], [REJECTED, payment(2, 1)]);
    const payments = render(h(AdminPaymentsTab, { ...adminProps, data }));
    assert.match(payments, /<span class="sr-only">Reviewed on <\/span>/);
    const frames = payments.match(/<div class="[^"]*overflow-x-auto[^"]*"[^>]*>/g) ?? [];
    assert.equal(frames.length, 2, 'the queue and All payments');
    for (const frame of frames) assert.match(frame, /[" ]relative[ "]/);
  });

  test('UX 16: Settings shows the values typed before a visit to another tab (kept by the page)', () => {
    const data = adminOverview([account(1)], [], []);
    const draft = { contact_details: SETTINGS.contact_details, registration_open: true, closing_date: '', reference_date: '2027-01-01',
      currency: 'USD', allow_multi_category: true, bank_details: 'Typed, not saved yet', omt_details: '', whish_details: '' };
    const html = render(h(SettingsTab, { ...adminProps, data, draft, onDraft: noop }));
    assert.match(html, /<textarea id="bank_details"[^>]*>Typed, not saved yet<\/textarea>/);
  });

  test('UX 17: Accounts shows the filter and search the page kept; sec 5: a % in an e-mail is written %25 in the mailto link', () => {
    const accounts = [account(1, { email: 'x%3fcc%3dother%40mail.example@example.com' }), account(2, { status: 'pending', org_name: 'Pending Test Club', phone: '+9613000222' })];
    const data = adminOverview(accounts, [], []);
    const all = render(h(AccountsTab, { ...adminProps, data, view: { filter: 'all', query: '' }, onView: noop }));
    assert.match(textOf(all), /Test School 1/);
    assert.match(textOf(all), /Pending Test Club/);
    assert.match(all, /href="mailto:x%253fcc%253dother%2540mail\.example@example\.com"/);
    const pending = render(h(AccountsTab, { ...adminProps, data, view: { filter: 'pending', query: '' }, onView: noop }));
    assert.equal(textOf(pending).includes('Test School 1'), false);
  });
});

describe('shared parts', () => {
  test('UX 15: tabs follow the ARIA tab pattern (one tab in the Tab order, aria-controls on the active one)', () => {
    const html = render(h(Tabs<'a' | 'b'>, {
      name: 't', label: 'Sections', tabs: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', count: 2 }], active: 'a', onChange: noop, variant: 'underline',
    }));
    assert.match(html, /^<div role="tablist" aria-label="Sections"/);
    assert.match(html, /<button id="t-tab-a" type="button" role="tab" aria-selected="true" aria-controls="t-panel" tabindex="0"/);
    assert.match(html, /<button id="t-tab-b" type="button" role="tab" aria-selected="false" tabindex="-1"/);
  });

  test('UX 7, 8, 12 and 20: tokens with AA contrast, a visible focus ring, tabs that fit a phone, bigger row buttons', () => {
    assert.equal(cls.muted, 'text-white/60 text-sm');
    assert.match(cls.hint, /^text-white\/60 /);
    assert.equal(cls.backLink, 'text-slate-400 hover:text-slate-200 text-sm');
    assert.match(cls.count, /bg-amber-400 text-amber-950/);
    assert.match(cls.btnExport, /bg-emerald-700 hover:bg-emerald-800/);
    assert.match(cls.btnPrimary, /hover:bg-blue-700/);
    assert.match(cls.authInput, /focus:ring-2 focus:ring-blue-500 focus:border-blue-500/);
    assert.match(cls.input, /placeholder-white\/50/);
    // Final review, finding 21: px-2.5 cut the Account tab at 360; the longer "Fees & payments" needs 13 px text on a phone.
    assert.match(cls.tabUnderline, /^px-1 sm:px-4 py-2\.5 text-\[13px\] sm:text-sm /);
    assert.match(cls.btnRow, /px-3 py-2 sm:px-2\.5 sm:py-1/);
    // No page of the portal keeps a colour that failed the measurement.
    const root = join(process.cwd(), 'src/app/registration');
    const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
    for (const file of files(root).filter((f) => f.endsWith('.tsx'))) {
      const src = readFileSync(file, 'utf8');
      for (const bad of ['text-white/40', 'text-white/30', 'placeholder-white/30', 'text-slate-500', 'ring-blue-500/30', 'bg-amber-500 text-white',
        'hover:bg-emerald-500', 'hover:bg-blue-500']) {
        // A whole class: hover:bg-blue-500/10 (a light hover tint behind blue-300 text) is another class.
        const re = new RegExp(`(?<![\\w:/-])${bad.replace(/[/.]/g, '\\$&')}(?![\\w/-])`);
        assert.equal(re.test(src), false, `${file}: ${bad}`);
      }
    }
  });
});

