// The small rules that the fixes of the page reviews added to the page files, and the two new shared parts (Modal,
// TabPanel). Their markup and behaviour in the pages are in pages.test.ts and in the browser checks of the fixB report.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { firstAccountsView, mailtoHref } from '@/app/registration/admin/AccountsTab';
import { noteToSend } from '@/app/registration/admin/ReviewModal';
import { studentSearchTexts } from '@/app/registration/admin/StudentsTab';
import { owedAndOverpaid } from '@/app/registration/admin/SummaryTab';
import { unansweredRejections } from '@/app/registration/dashboard/OverviewTab';
import { checkedLine } from '@/app/registration/dashboard/StatusScreen';
import { Modal } from '@/app/registration/Modal';
import { TabPanel, describedBy } from '@/app/registration/ui';
import { searchMatches } from '@/lib/registration/logic';
import { validateReview } from '@/lib/registration/validate';
import { account, adminOverview, categories, noop, payment, render, student } from './page-fixtures';

describe('review note (lead decision C8 on the page; UX review 19)', () => {
  test('line breaks and tabs typed in the note become spaces, so the server does not refuse them as hidden characters', () => {
    const pending = payment(1, 1);
    const sent = noteToSend(pending, 'rejected', 'Wrong amount.\nPlease send\tit again.');
    assert.equal(sent, 'Wrong amount. Please send it again.');
    assert.equal(validateReview({ status: 'rejected', note: sent }).ok, true);
    assert.equal(validateReview({ status: 'rejected', note: 'Wrong amount.\nPlease send it again.' }).ok, false, 'the server refuses the raw text');
  });

  test('verifying a rejected payment drops its rejection note when left as it was; a changed note is kept', () => {
    const rejected = payment(2, 1, { status: 'rejected', review_note: 'Wrong amount', reviewed_at: '2026-11-21T09:00:00.000Z' });
    assert.equal(noteToSend(rejected, 'verified', 'Wrong amount'), '');
    assert.equal(noteToSend(rejected, 'verified', ' Wrong amount '), '');
    assert.equal(noteToSend(rejected, 'verified', 'Paid in cash at the office'), 'Paid in cash at the office');
    assert.equal(noteToSend(rejected, 'rejected', 'Wrong amount'), 'Wrong amount', 'a corrected rejection keeps its note');
    const verified = payment(3, 1, { status: 'verified', review_note: 'Paid in cash', reviewed_at: '2026-11-21T09:00:00.000Z' });
    assert.equal(noteToSend(verified, 'verified', 'Paid in cash'), 'Paid in cash', 'a verified payment keeps its note');
  });
});

test('UX 5 and correctness 3: owed and overpaid are summed per school, never netted', () => {
  const cats = categories({ 'fire-fighter-8-9': 10000 });
  const data = adminOverview([account(1), account(2), account(3)],
    [student(1, 1, 'fire-fighter-8-9'), student(2, 1, 'fire-fighter-8-9'), student(3, 2, 'fire-fighter-8-9')],
    [payment(1, 1, { amount_cents: 10000, status: 'verified' }), payment(2, 1, { amount_cents: 4000 }),
      payment(3, 2, { amount_cents: 54000, status: 'verified' }), payment(4, 3, { amount_cents: 2000, status: 'verified' })],
    cats);
  // School 3 has no student: its USD 20 is the simulator fee (decision C1, review P1), so it is neither owed nor overpaid.
  assert.deepEqual(owedAndOverpaid(data), { owed: 10000, overpaid: 44000 });
  assert.equal(data.totals.balance_cents, 10000 - 44000, 'the netted figure the Summary showed before');
  // A school whose only category has no price yet paid in advance: its row reads "—" (3.7), so it is not "overpaid".
  const advance = adminOverview([account(1), account(4)], [student(1, 1, 'fire-fighter-8-9'), student(4, 4, 'drone')],
    [payment(1, 1, { amount_cents: 4000, status: 'verified' }), payment(5, 4, { amount_cents: 3000, status: 'verified' })], cats);
  assert.deepEqual(owedAndOverpaid(advance), { owed: 6000, overpaid: 0 });
});

test('UX 9: "Check again" answers with the time when nothing changed, and says nothing when the status changed', () => {
  assert.equal(checkedLine(null, 'pending'), null);
  assert.equal(checkedLine({ at: '14:05', status: 'pending' }, 'pending'), 'Still waiting for approval (checked at 14:05).');
  assert.equal(checkedLine({ at: '14:05', status: 'suspended' }, 'suspended'), 'No change (checked at 14:05).');
  // Waiting, then suspended by the organiser meanwhile: the new screen is the answer, not "No change".
  assert.equal(checkedLine({ at: '14:05', status: 'pending' }, 'suspended'), null);
});

test('UX 1b: a rejection counts as answered once the school sends a receipt after it', () => {
  const rejected = payment(1, 1, { status: 'rejected', review_note: 'Blurred photo', created_at: '2026-11-20T10:00:00.000Z', reviewed_at: '2026-11-21T09:00:00.000Z' });
  const before = payment(2, 1, { created_at: '2026-11-19T10:00:00.000Z' });
  const after = payment(3, 1, { created_at: '2026-11-21T09:30:00.000Z' });
  assert.deepEqual(unansweredRejections([rejected, before], null).map((p) => p.id), [rejected.id]);
  assert.deepEqual(unansweredRejections([rejected, before, after], null), []);
  assert.deepEqual(unansweredRejections([before, after], null), []);
});

test('correctness 4: a full name, in either order, finds the student (a name pasted from WhatsApp)', () => {
  const s = student(1, 1, 'drone', { first_name: 'Lina', last_name: 'Brackenfield', team_name: 'Comets' });
  const texts = studentSearchTexts(s, 'Test School 1');
  for (const q of ['Lina Brackenfield', '  lina   BRACKENFIELD ', 'Brackenfield Lina', 'Brackenfield', 'Comets', 'test school']) {
    assert.equal(searchMatches(q, texts, []), true, q);
  }
  assert.equal(searchMatches('Lina Comets', texts, []), false);
});

test('security 5: a % in an e-mail is written %25, so a mail client that decodes the link reads the address as typed', () => {
  assert.equal(mailtoHref('x%3fcc%3dother%40mail.example@example.com'), 'mailto:x%253fcc%253dother%2540mail.example@example.com');
  assert.equal(decodeURIComponent(mailtoHref('x%3fcc@example.com').slice(7)), 'x%3fcc@example.com');
  assert.equal(mailtoHref('office.main+reg@school.example'), 'mailto:office.main+reg@school.example');
});

test('UX 17: the first view of Accounts is "Pending" while sign-ups wait, else "All"', () => {
  assert.deepEqual(firstAccountsView(adminOverview([account(1), account(2, { status: 'pending' })], [], [])), { filter: 'pending', query: '' });
  assert.deepEqual(firstAccountsView(adminOverview([account(1)], [], [])), { filter: 'all', query: '' });
});

test('UX 14: describedBy names the hint and the error that are shown', () => {
  assert.equal(describedBy('phone'), undefined);
  assert.equal(describedBy('phone', true), 'phone-hint');
  assert.equal(describedBy('phone', 'x', 'Enter a phone number.'), 'phone-hint phone-error');
  assert.equal(describedBy('phone', false, 'Enter a phone number.'), 'phone-error');
});

test('UX 15 and 4: the tab panel is labelled by its tab; the dialog is a native <dialog> with its title and a large Close', () => {
  assert.equal(render(h(TabPanel, { name: 'school', active: 'payments', className: 'pt-2', children: 'x' })),
    '<div role="tabpanel" id="school-panel" aria-labelledby="school-tab-payments" class="pt-2">x</div>');
  const html = render(h(Modal, { title: 'Add a student', onClose: noop, children: 'body' }));
  assert.match(html, /^<dialog aria-label="Add a student" class="fixed inset-0 m-auto block [^"]*backdrop:bg-black\/70[^"]*">/);
  assert.match(html, /<h2 class="[^"]*">Add a student<\/h2><button type="button" aria-label="Close" class="[^"]*min-h-11 min-w-11[^"]*">×<\/button>/);
});
