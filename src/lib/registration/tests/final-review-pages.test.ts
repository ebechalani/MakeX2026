// The page fixes of the final review round (fixC): lead decisions E4 and E6 and the phone / first-use review. Static HTML
// (react-dom/server) and the source of the pages: the effects, the focus and the requests are checked in a browser (fixC
// report: the reviewers' probes, run again on a demo server). Kept apart from pages.test.ts, which imports only what
// existed before the fixes, so that its tests still run on the old code.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import AccountsTab from '@/app/registration/admin/AccountsTab';
import AdminPaymentsTab from '@/app/registration/admin/PaymentsTab';
import ReviewModal from '@/app/registration/admin/ReviewModal';
import AdminStudentsTab from '@/app/registration/admin/StudentsTab';
import CategoriesTab from '@/app/registration/admin/CategoriesTab';
import SummaryTab from '@/app/registration/admin/SummaryTab';
import OverviewTab from '@/app/registration/dashboard/OverviewTab';
import SchoolPaymentsTab from '@/app/registration/dashboard/PaymentsTab';
import StudentsTab from '@/app/registration/dashboard/StudentsTab';
import LoginPage from '@/app/registration/login/page';
import StudentForm from '@/app/registration/StudentForm';
import { SCROLL_HINT, isWiderThanFrame } from '@/app/registration/TableFrame';
import { cls, onShownAgain, scrollBehavior, type VisibilityTarget } from '@/app/registration/ui';
import nextConfig from '../../../../next.config';
import { metadata as sectionMetadata } from '@/app/registration/layout';
import { metadata as signupMetadata } from '@/app/registration/signup/layout';
import { metadata as loginMetadata } from '@/app/registration/login/layout';
import { metadata as dashboardMetadata } from '@/app/registration/dashboard/layout';
import { metadata as adminMetadata } from '@/app/registration/admin/layout';
import {
  SETTINGS, TODAY, account, adminOverview, categories, noop, payment, render, resolved, schoolDashboard, student, tagWithId, textOf,
} from './page-fixtures';

const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const adminProps = { reload: resolved, notify: noop };
const notSent = async () => ({ ok: false as const, status: 500, error: 'not sent in this test' });

/** A stand-in for the page's document: its visibility can be changed and its listeners called. */
function fakeDocument() {
  const listeners = new Set<() => void>();
  const doc = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (_type: 'visibilitychange', l: () => void) => { listeners.add(l); },
    removeEventListener: (_type: 'visibilitychange', l: () => void) => { listeners.delete(l); },
  };
  const show = (state: DocumentVisibilityState) => {
    doc.visibilityState = state;
    for (const l of [...listeners]) l();
  };
  return { doc: doc as VisibilityTarget, show, listeners };
}

describe('E3: the site does not say that it runs on Next.js', () => {
  test('next.config.ts turns the X-Powered-By header off and keeps the frame headers of the registration pages', async () => {
    assert.equal(nextConfig.poweredByHeader, false);
    const rules = (await nextConfig.headers?.()) ?? [];
    assert.deepEqual(rules.map((r) => r.source), ['/registration', '/registration/:path*', '/api/registration/:path*']);
    for (const r of rules) assert.deepEqual(r.headers.map((x) => x.key), ['X-Frame-Options', 'Content-Security-Policy']);
  });
});

describe('E6: back on the tab, the page asks the server again', () => {
  test('onShownAgain runs once each time the page becomes visible, never when it is hidden, and stops on cleanup', () => {
    const { doc, show, listeners } = fakeDocument();
    let runs = 0;
    const stop = onShownAgain(doc, () => { runs += 1; });
    show('hidden');
    assert.equal(runs, 0);
    show('visible');
    assert.equal(runs, 1);
    show('hidden');
    show('visible');
    assert.equal(runs, 2);
    stop();
    assert.equal(listeners.size, 0);
    show('visible');
    assert.equal(runs, 2);
  });

  test('both pages listen while they show data, and follow the 401 rule of their own reload', () => {
    const school = source('src/app/registration/dashboard/page.tsx');
    assert.match(school, /useEffect\(\(\) => onShownAgain\(document, \(\) => void load\(true\)\), \[load\]\);/);
    // The quiet check still leaves for the log-in page on a 401; it only keeps other errors to itself.
    assert.match(school, /if \(r\.status === 401\) \{\s*router\.replace\(loadedOnce\.current \? '\/registration\/login\?expired=1' : '\/registration\/login'\);/);
    assert.match(school, /if \(!quiet\) setLoadError\(r\.error\);/);
    const organiser = source('src/app/registration/admin/page.tsx');
    assert.match(organiser, /stage === 'dashboard' \? onShownAgain\(document, \(\) => void load\(true\)\) : undefined/);
    assert.match(organiser, /if \(r\.status === 401\) \{\s*setExpired\(shownOnce\.current\);\s*setData\(null\);/);
  });
});

describe('E4 point 4: the student form works with the categories as they are now', () => {
  test('both Students tabs give the form a way to load the categories again', () => {
    for (const file of ['src/app/registration/dashboard/StudentsTab.tsx', 'src/app/registration/admin/StudentsTab.tsx']) {
      assert.match(source(file), /onRefresh=\{async \(\) => \(await reload\(\)\)\?\.categories \?\? null\}/, file);
    }
  });

  test('the form loads them when it opens, before it refuses an age, and after the server refused the age or the category', () => {
    const form = source('src/app/registration/StudentForm.tsx');
    assert.match(form, /useEffect\(\(\) => \{\s*void onRefresh\?\.\(\);\s*\}, \[\]\);/);
    assert.match(form, /if \(live && !live\.ok\) \{[\s\S]*?fresh = await onRefresh\(\);[\s\S]*?if \(fresh === null \|\| refusedIn\(fresh, categoryId, dob \?\? ''\)\) \{/);
    assert.match(form, /if \(!r\.ok && \(r\.field === 'date_of_birth' \|\| r\.field === 'category_id'\)\) \{\s*setRuleStale\(true\);/);
    // The hint is hidden while it may contradict the server.
    assert.match(form, /const shownLive = ruleStale \? null : live;/);
  });

  test('the age hint is the one shown under Category, and the price has a line of its own (finding 15)', () => {
    const cats = categories({ 'fire-fighter-8-9': 5000 });
    const html = render(h(StudentForm, {
      mode: 'add', categories: cats, settings: SETTINGS, today: TODAY, students: [],
      prefill: { category_id: cats.find((c) => c.code === 'fire-fighter-8-9')?.id, date_of_birth: '2018-09-14' },
      onSubmit: notSent, onSaved: noop, onClose: noop, onRefresh: async () => cats,
    }));
    const options = [...html.matchAll(/<option value="[^"]+"[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);
    assert.ok(options.includes('Fire Fighter 8–9'), options.join(' | '));
    assert.equal(options.some((o) => o.includes('per student') || o.includes('to be announced')), false, 'no price in the options');
    assert.match(html, /<p id="category_id-price" class="text-white\/60 text-xs mt-1">USD 50\.00 per student\.<\/p>/);
    assert.match(textOf(html), /Fits Fire Fighter 8–9\./);
  });
});

describe('E4 points 1 and 2: on a phone the contact and the payment details are under the name', () => {
  test('Accounts: contact, grouped phone, e-mail, username, date and status in the first cell; their columns from sm up', () => {
    const data = adminOverview([account(2, { status: 'pending', org_name: 'Pending Test Club' })], [], []);
    const html = render(h(AccountsTab, { ...adminProps, data, view: { filter: 'pending', query: '' }, onView: noop }));
    const phone = /<div class="mt-1 space-y-0\.5 text-sm wrap-anywhere sm:hidden">(.*?)<\/div><\/td>/.exec(html);
    assert.ok(phone, 'a block for phones in the first cell');
    assert.match(phone[1], /<a href="tel:\+96135550101" class="block py-1 text-blue-300 hover:underline wrap-anywhere">\+961 35 550 101<\/a>/);
    assert.match(phone[1], /<a href="mailto:office2@school\.example"/);
    assert.match(phone[1], />office2@<wbr\/>school\.example<\/a>/, 'a narrow cell breaks the address after the @');
    assert.match(textOf(phone[1].replace(/<wbr\/>/g, '')), /^Rana Testperson \+961 35 550 101 office2@school\.example testschool2 · signed up 20 Nov 2026, 12:00 Pending$/);
    for (const head of ['Contact', 'Username', 'Signed up', 'Status']) {
      assert.match(html, new RegExp(`<th class="hidden [^"]*sm:table-cell">${head}</th>`), head);
    }
    assert.match(html, /<th class="[^"]*sticky right-0[^"]*">Actions<\/th>/);
    assert.match(html, /aria-label="Approve Pending Test Club"/);
  });

  test('Payments: amount, method, date paid and receipt under the school in the queue; status and note too in All payments', () => {
    const rejected = payment(2, 1, { status: 'rejected', review_note: 'Wrong amount', reviewed_at: '2026-11-21T09:00:00.000Z' });
    const data = adminOverview([account(1)], [], [payment(1, 1), rejected]);
    const html = render(h(AdminPaymentsTab, { ...adminProps, data }));
    const blocks = [...html.matchAll(/<div class="mt-1 space-y-1 wrap-anywhere sm:hidden">(.*?)<\/div><\/td>/g)].map((m) => textOf(m[1]));
    // The queue (payment 1), then All payments, newest first (both were sent at the same time: by id, 2 then 1).
    // All payments also hides its Sent on column on a phone (its actions column is wider): the date leads the block.
    assert.deepEqual(blocks, [
      'USD 120.50 OMT · paid 18 November 2026 Reference: OMT-1',
      'Sent 20 Nov 2026, 12:00 USD 120.50 OMT · paid 18 November 2026 Reference: OMT-2 Rejected Wrong amount',
      'Sent 20 Nov 2026, 12:00 USD 120.50 OMT · paid 18 November 2026 Reference: OMT-1 Not verified yet',
    ]);
    assert.equal((html.match(/<th class="text-left [^"]*">Sent on<\/th>/g) ?? []).length, 1, 'the queue keeps Sent on (its order)');
    assert.equal((html.match(/<th class="hidden [^"]*sm:table-cell">Sent on<\/th>/g) ?? []).length, 1);
    assert.equal((html.match(/<div class="-ml-3"><button type="button" class="[^"]*"><img src="\/api\/registration\/admin\/payments\/[^"]+\/receipt"/g) ?? []).length, 3);
    for (const head of ['Method', 'Amount', 'Date paid', 'Reference', 'Receipt', 'Status', 'Note']) {
      assert.match(html, new RegExp(`<th class="hidden [^"]*sm:table-cell">${head}</th>`), head);
    }
    assert.match(html, /aria-label="Review the payment of Test School 1"/);
    assert.match(html, /aria-label="Change the decision on the payment of Test School 1"/);
  });

  test('organiser Students: the student comes first on a phone, with the school under the name (finding 6)', () => {
    const data = adminOverview([account(1)], [student(1, 1, 'drone')], []);
    const html = render(h(AdminStudentsTab, { ...adminProps, data }));
    assert.match(html, /<th class="hidden [^"]*sm:table-cell">School or club<\/th><th class="hidden [^"]*sm:table-cell">Account<\/th><th class="[^"]*">Student<\/th>/);
    assert.match(textOf(/<div class="mt-0\.5 space-y-1 text-xs text-white\/60 sm:hidden">(.*?)<\/div><\/td>/.exec(html)?.[1] ?? ''), /^Test School 1 Approved$/);
  });
});

describe('E4 point 3: the review dialog shows the totals and the decision without scrolling', () => {
  test('totals before the receipt, a lower picture on phones, the buttons in a bar stuck to the bottom of the dialog', () => {
    const p1 = payment(1, 1);
    const data = adminOverview([account(1)], [student(1, 1, 'drone')], [p1], categories({ drone: 10000 }));
    const html = render(h(ReviewModal, { ...adminProps, data, paymentId: p1.id, previous: null, nextPending: () => null, onShowNext: noop, onClose: noop }));
    const totals = html.indexOf('Test School 1: total');
    const picture = html.indexOf('<img src=');
    const bar = html.indexOf('<div class="sticky -bottom-6 z-10 -mx-6');
    assert.ok(totals > 0 && picture > totals && bar > picture, `${totals} < ${picture} < ${bar}`);
    assert.match(html, /<img src="[^"]+" alt="Receipt \(opens full size in a new tab\)" class="w-full max-h-\[35dvh\] object-contain rounded-lg md:max-h-\[60vh\]"\/>/);
    const tail = html.slice(bar);
    assert.match(tail, /Verify payment[\s\S]*Reject payment[\s\S]*Cancel/);
    assert.equal(tail.includes('<textarea'), false, 'the note stays in the content, above the bar');
    assert.match(cls.modalPanelWide, /(^| )scroll-pb-24( |$)/);
  });
});

describe('phone and first-use review: the smaller findings', () => {
  test('finding 3: the log-in page says that the username is not the e-mail', () => {
    const html = render(h(LoginPage));
    assert.match(tagWithId(html, 'username'), /aria-describedby="username-hint"/);
    assert.match(html, /<p id="username-hint"[^>]*>The username you chose when you signed up \(not your e-mail\)\.<\/p>/);
  });

  test('findings 7, 9, 12 and 15: the student form explains the star, keeps one status line, has room for the month', () => {
    const html = render(h(StudentForm, {
      mode: 'add', categories: categories(), settings: SETTINGS, today: TODAY, students: [], onSubmit: notSent, onSaved: noop, onClose: noop,
    }));
    assert.match(html, /^<form[^>]*><p role="status" class="sr-only"><\/p><p class="text-white\/60 text-sm">Fields marked \* must be filled in\.<\/p>/);
    for (const id of ['first_name', 'last_name', 'dob_day', 'dob_month', 'dob_year', 'category_id']) {
      assert.match(tagWithId(html, id), /aria-required="true"/, id);
    }
    assert.match(html, /<div class="grid grid-cols-\[3\.5rem_minmax\(0,1fr\)_4\.5rem\] gap-2">/);
    assert.match(tagWithId(html, 'dob_day'), /class="w-full [^"]* px-3 py-2\.5 /);
    const form = source('src/app/registration/StudentForm.tsx');
    assert.match(form, /<button id="lookalike-add" type="button" aria-describedby="lookalike-text"/);
    assert.match(form, /if \(lookalike\) document\.getElementById\('lookalike-add'\)\?\.focus\(\);/);
    assert.match(form, />\s*Do not add\s*</);
    assert.match(form, /\{success && <Notice tone="success" live=\{false\}>\{success\}<\/Notice>\}/);
  });

  test('finding 17: the row buttons of the school say which student they act on', () => {
    const data = schoolDashboard({ students: [student(1, 1, 'fire-fighter-8-9')] });
    const html = render(h(StudentsTab, { reload: async () => null, notify: noop, startAdding: false, data }));
    assert.match(html, /aria-label="Edit Mirab Quillfeather">Edit<\/button>/);
    assert.match(html, /aria-label="Add Mirab Quillfeather to another category"/);
    assert.match(html, /aria-label="Remove Mirab Quillfeather from Fire Fighter 8–9">Remove<\/button>/);
  });

  test('findings 10, 16 and 21: reduced motion, a focus ring on the fields, tabs that fit a 360 px phone', () => {
    assert.equal(scrollBehavior({ matchMedia: (q: string) => ({ matches: q === '(prefers-reduced-motion: reduce)' }) as MediaQueryList }), 'auto');
    assert.equal(scrollBehavior({ matchMedia: () => ({ matches: false }) as unknown as MediaQueryList }), 'smooth');
    assert.equal(scrollBehavior(undefined), 'smooth');
    for (const file of ['src/app/registration/dashboard/page.tsx', 'src/app/registration/admin/page.tsx', 'src/app/registration/admin/SettingsTab.tsx']) {
      const src = source(file);
      assert.equal(src.includes("behavior: 'smooth'"), false, file);
      assert.match(src, /behavior: scrollBehavior\(\)/, file);
    }
    for (const c of [cls.input, cls.select, cls.textarea]) assert.match(c, /focus-visible:ring-2 focus-visible:ring-blue-400/);
    assert.match(cls.tabUnderline, /^px-1 sm:px-4 py-2\.5 text-\[13px\] sm:text-sm /); // the four tabs, "Fees & payments" too, fit at 360 px
  });

  test('finding 11: each screen has its own title in front of the section name', () => {
    assert.deepEqual(sectionMetadata.title, { default: 'Registration 2027 · MakeX Lebanon', template: '%s · Registration 2027 · MakeX Lebanon' });
    assert.deepEqual([signupMetadata.title, loginMetadata.title, dashboardMetadata.title, adminMetadata.title],
      ['Create an account', 'Log in', 'Your registration', 'Organiser']);
  });

  test('finding 14: the home page card of Registration 2027 keeps AA contrast', () => {
    const home = source('src/app/page.tsx');
    assert.match(home, /badge: 'Season 2027',\s*badgeColor: 'bg-blue-600'/);
    assert.match(home, /<p className="text-white\/80 text-sm leading-relaxed">\{p\.description\}<\/p>/);
    assert.match(home, /text-white\/80 text-xs font-medium group-hover:text-white/);
    assert.equal(/(?<![\w:/-])text-white\/40(?![\w/-])/.test(home), false);
  });

  test('findings 18, 19 and 20: category hints read out, a reference iOS leaves alone, plainer sentences', () => {
    const categoriesTab = source('src/app/registration/admin/CategoriesTab.tsx');
    for (const id of ['cat_min_age', 'cat_max_age', 'cat_price']) assert.match(categoriesTab, new RegExp(`aria-describedby=\\{describedBy\\('${id}', true, `), id);
    const payments = source('src/app/registration/dashboard/PaymentsTab.tsx');
    assert.match(payments, /<input id="reference" type="text" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck=\{false\}/);
    assert.match(payments, /sent: 'Receipt sent\. MakeX Lebanon will check it\. Once it is verified, it counts in Paid \(verified\)\.'/);
    for (const file of ['src/app/registration/signup/page.tsx', 'src/app/registration/dashboard/AccountTab.tsx']) {
      assert.match(source(file), /Use a new password: not your MakeX Academy password, and not a password you use on another site\./, file);
    }
  });
});

describe('finding 6: every table is a named region that says when it scrolls sideways', () => {
  test('the frame counts as wider only when its table is wider than it (one pixel allowed for rounding)', () => {
    assert.equal(isWiderThanFrame({ scrollWidth: 802, clientWidth: 356 }), true);
    assert.equal(isWiderThanFrame({ scrollWidth: 357, clientWidth: 356 }), false);
    assert.equal(isWiderThanFrame({ scrollWidth: 356, clientWidth: 356 }), false);
    assert.equal(isWiderThanFrame({ scrollWidth: 0, clientWidth: 0 }), false, 'a frame hidden on a phone');
    assert.equal(SCROLL_HINT, 'Scroll sideways to see all columns.');
  });

  test('each of the eleven tables sits in a frame with role region and the name of the table', () => {
    const cats = categories({ 'fire-fighter-8-9': 5000 });
    const students = [student(1, 1, 'fire-fighter-8-9'), student(2, 1, 'fire-fighter-8-9'), student(3, 1, 'drone')];
    const payments = [payment(1, 1), payment(2, 1, { status: 'verified', reviewed_at: '2026-11-21T09:00:00.000Z' })];
    const admin = adminOverview([account(1)], students, payments, cats);
    const school = schoolDashboard({ cats, students, payments });
    const pages: [string, string[]][] = [
      [render(h(AdminPaymentsTab, { ...adminProps, data: admin })), ['Payments to verify', 'All payments']],
      [render(h(AccountsTab, { ...adminProps, data: admin, view: { filter: 'all', query: '' }, onView: noop })), ['Accounts']],
      [render(h(AdminStudentsTab, { ...adminProps, data: admin })), ['Students']],
      [render(h(CategoriesTab, { ...adminProps, data: admin })), ['Categories']],
      [render(h(SummaryTab, { data: admin })), ['Summary by category', 'Summary by school or club']],
      [render(h(OverviewTab, { data: school, onAddFirst: noop, onShowPayments: noop })), ['Students by category']],
      [render(h(StudentsTab, { data: school, reload: async () => null, notify: noop, startAdding: false })), ['Students in Fire Fighter 8–9', 'Students in Drone (all ages)']],
      [render(h(SchoolPaymentsTab, { data: school, reload: async () => null, notify: noop })), ['Fees by category', 'Your payments']],
    ];
    for (const [html, labels] of pages) {
      const frames = [...html.matchAll(/<div class="([^"]*)" role="region" aria-label="([^"]*)"><table/g)];
      assert.equal(frames.length, (html.match(/<table/g) ?? []).length, `every table of ${labels.join(', ')} is in a frame`);
      assert.deepEqual(frames.map((f) => f[2]), labels);
      for (const [, classes] of frames) {
        assert.match(classes, /(^| )overflow-x-auto( |$)/);
        assert.match(classes, /(^| )relative( |$)/);
        assert.match(classes, /(^| )focus-visible:ring-2( |$)/);
      }
    }
    for (const file of ['admin/AccountsTab', 'admin/CategoriesTab', 'admin/PaymentsTab', 'admin/StudentsTab', 'admin/SummaryTab',
      'dashboard/FeesSummary', 'dashboard/OverviewTab', 'dashboard/PaymentsTab', 'dashboard/StudentsTab']) {
      assert.equal(source(`src/app/registration/${file}.tsx`).includes('cls.tableWrap'), false, `${file} uses TableFrame`);
    }
  });

  test('the frame takes the focus and is described by the hint only while its table is wider (TableFrame source)', () => {
    const frame = source('src/app/registration/TableFrame.tsx');
    assert.match(frame, /tabIndex=\{wide \? 0 : undefined\}/);
    assert.match(frame, /aria-describedby=\{wide \? hintId : undefined\}/);
    assert.match(frame, /\{wide && <p id=\{hintId\}[^>]*>\{SCROLL_HINT\}<\/p>\}/);
    assert.match(frame, /new ResizeObserver\(check\)/);
  });

  test('school Fees & payments on a phone: the category with "3 × USD 50.00" under it, and its amount; the two other columns from sm up', () => {
    const cats = categories({ 'fire-fighter-8-9': 5000 });
    const students = [student(1, 1, 'fire-fighter-8-9'), student(2, 1, 'fire-fighter-8-9'), student(3, 1, 'fire-fighter-8-9'), student(4, 1, 'drone')];
    const html = render(h(SchoolPaymentsTab, { data: schoolDashboard({ cats, students }), reload: async () => null, notify: noop }));
    assert.match(html, /<th class="hidden sm:table-cell [^"]*">Registrations<\/th><th class="hidden sm:table-cell [^"]*">Price per student<\/th><th class="text-right[^"]*">Amount<\/th>/);
    const phoneLines = [...html.matchAll(/<div class="mt-0\.5 text-xs font-normal text-white\/60 sm:hidden">([^<]*)<\/div>/g)].map((m) => m[1]);
    assert.deepEqual(phoneLines, ['3 × USD 50.00', '1 registration, price to be announced', '4 registrations']);
    assert.match(html, /<td class="hidden sm:table-cell [^"]*">3<\/td><td class="hidden sm:table-cell [^"]*">USD 50\.00<\/td><td class="[^"]*">USD 150\.00<\/td>/);
  });

  test('on a 360 px phone a long e-mail and the School or club heading may wrap, so Accounts and the queue fit (fixC walk)', () => {
    const data = adminOverview([account(1, { status: 'pending', email: 'accounts.department.office@kestrelwood-academy.example' })], [], [payment(1, 1)]);
    const accounts = render(h(AccountsTab, { ...adminProps, data, view: { filter: 'all', query: '' }, onView: noop }));
    const phone = /<div class="mt-1 space-y-0\.5 text-sm wrap-anywhere sm:hidden">(.*?)<\/div><\/td>/.exec(accounts)?.[1] ?? '';
    assert.match(phone, /<a href="mailto:accounts\.department\.office@kestrelwood-academy\.example" class="[^"]*(^| )wrap-anywhere"/);
    assert.equal(/break-words/.test(phone), false, 'break-words keeps a table cell as wide as the longest word');
    const payments = render(h(AdminPaymentsTab, { ...adminProps, data }));
    const heads = [...payments.matchAll(/<th class="([^"]*)">School or club<\/th>/g)].map((m) => m[1].split(' '));
    assert.equal(heads.length, 2, 'the queue and All payments');
    for (const classes of heads) {
      assert.ok(classes.includes('sm:whitespace-nowrap'));
      assert.equal(classes.includes('whitespace-nowrap'), false);
    }
  });
});
