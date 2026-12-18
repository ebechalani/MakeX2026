// Payments received outside the portal on the pages: the simulator fee line and "Record a payment" in the organiser's
// Accounts tab, the record window, "Recorded by you" and "Remove" in the organiser's Payments tab, the review window of
// such a payment, "Recorded by MakeX Lebanon" in the club's Fees & payments tab, and the WhatsApp text. Static HTML
// (react-dom/server), in the way of class-code-pages.test.ts; the requests themselves are tested in routes.test.ts (20).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import AccountsTab, { simFeeLine } from '@/app/registration/admin/AccountsTab';
import { AdminNoticeBox } from '@/app/registration/admin/page';
import AdminPaymentsTab, { RECORDED_BY_YOU, shownSchool } from '@/app/registration/admin/PaymentsTab';
import RecordPaymentModal, {
  ANSWER_WAIT_MS, changeLost, feeLeftCents, forgetUnanswered, keptText, lastPress, lastSavedText, newPaymentId, paymentRemoved, recordAnswer,
  reloadWithin, rememberSaved, rememberUnanswered, settlesId, startPayment, stillKept, savedNotice, waitingText, wasRemoved,
} from '@/app/registration/admin/RecordPaymentModal';
import ReviewModal, { lookalikeLines, paymentMessage } from '@/app/registration/admin/ReviewModal';
import OverviewTab, { unansweredRejections } from '@/app/registration/dashboard/OverviewTab';
import SchoolPaymentsTab, { RECORDED_BY_ORGANISER } from '@/app/registration/dashboard/PaymentsTab';
import { Modal } from '@/app/registration/Modal';
import { api } from '@/app/registration/request';
import { WA, formatDateTime } from '@/lib/registration/format';
import {
  cheapestAssignment, computeStatement, otherTransferNumber, paymentLookalikes, paymentNumber, referenceNumbers, sameTransferNumber,
  simFeeCovered,
} from '@/lib/registration/logic';
import type { Payment } from '@/lib/registration/types';
import { UUID_RE } from '@/lib/registration/validate';
import { T0, TODAY, account, adminOverview, categories, noop, payment, render, resolved, schoolDashboard, statOf, student, tagWithId, textOf } from './page-fixtures';

const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const adminProps = { reload: resolved, notify: noop };
const view = { filter: 'all' as const, query: '' };

/** A payment the organiser recorded: no receipt, verified from the start. */
const recordedPayment = (n: number, accountN: number, over: Partial<Payment> = {}): Payment =>
  payment(n, accountN, { method: 'cash', amount_cents: 2000, reference: 'Cash received at the training', receipt_type: null,
    status: 'verified', reviewed_at: T0, ...over });

describe('recorded payments: the simulator fee state (logic and the words of a row)', () => {
  test('simFeeCovered: no fee owed, or USD 20 or more verified', () => {
    assert.equal(simFeeCovered(account(1), 0), false);
    assert.equal(simFeeCovered(account(1), 1999), false);
    assert.equal(simFeeCovered(account(1), 2000), true);
    assert.equal(simFeeCovered(account(1), 12050), true);
    assert.equal(simFeeCovered(account(1, { status: 'suspended' }), 0), false);
    assert.equal(simFeeCovered(account(1, { sim_fee_waived: true }), 0), true, 'waived');
    assert.equal(simFeeCovered(account(1, { status: 'pending' }), 0), true, 'a pending account owes nothing yet');
    assert.equal(simFeeCovered(account(1, { status: 'rejected' }), 0), true);
  });

  test('feeLeftCents: what is left of the USD 20, 0 when it is covered or not owed', () => {
    assert.equal(feeLeftCents(account(1), 0), 2000);
    assert.equal(feeLeftCents(account(1), 500), 1500);
    assert.equal(feeLeftCents(account(1), 2000), 0);
    assert.equal(feeLeftCents(account(1), 9000), 0);
    assert.equal(feeLeftCents(account(1, { sim_fee_waived: true }), 0), 0);
    assert.equal(feeLeftCents(account(1, { status: 'pending' }), 0), 0);
  });

  test('simFeeLine: none, paid, receipt to verify, not paid yet with the last day, then the last day was and the codes paused', () => {
    const a = account(1, { sim_fee_stop_on: '2026-12-19' });
    const s = (verified_cents: number, pending_cents = 0) => ({ verified_cents, pending_cents });
    assert.deepEqual(simFeeLine(account(1, { sim_fee_waived: true }), s(0), TODAY), { text: 'Simulator fee: none', tone: 'none' });
    assert.deepEqual(simFeeLine(a, s(2000), TODAY), { text: 'Simulator fee: paid', tone: 'paid' });
    assert.deepEqual(simFeeLine(a, s(12050), '2027-03-01'), { text: 'Simulator fee: paid', tone: 'paid' });
    // a receipt that makes up the fee: to verify by the last day (only what is verified counts at the stop day)
    assert.deepEqual(simFeeLine(a, s(500, 1500), TODAY), { text: 'Simulator fee: receipt to verify by 3 January 2027', tone: 'wait' });
    assert.deepEqual(simFeeLine(a, s(0, 12050), '2026-12-25'), { text: 'Simulator fee: receipt to verify by 3 January 2027', tone: 'wait' });
    // step 2A: no stop before Monday 4 January 2027, so the last day of a club approved by 12 December is Sunday 3 January
    const notYet = { text: 'Simulator fee: not paid yet, last day 3 January 2027', tone: 'wait' };
    assert.deepEqual(simFeeLine(a, s(1999), TODAY), notYet);
    assert.deepEqual(simFeeLine(a, s(500, 1000), '2026-12-18'), notYet, 'USD 15 in all is not enough');
    assert.deepEqual(simFeeLine(a, null, TODAY), notYet, 'no statement: nothing paid');
    assert.deepEqual(simFeeLine(a, s(0), '2026-12-19'), notYet, 'the date of the row has come: no stop before 4 January');
    assert.deepEqual(simFeeLine(a, s(0), '2027-01-03'), notYet, 'the last day');
    const paused = { text: 'Simulator fee: not paid, last day was 3 January 2027 (codes paused)', tone: 'late' };
    assert.deepEqual(simFeeLine(a, s(0), '2027-01-04'), paused, 'the stop day');
    assert.deepEqual(simFeeLine(a, s(1999, 0), '2027-02-01'), paused);
    assert.deepEqual(simFeeLine(a, s(0, 2000), '2027-01-04'), { text: 'Simulator fee: receipt to verify (codes paused)', tone: 'late' });
    assert.deepEqual(simFeeLine(a, s(2000), '2027-01-04'), { text: 'Simulator fee: paid', tone: 'paid' });
    assert.deepEqual(simFeeLine(account(1, { sim_fee_stop_on: '2027-01-20' }), s(0), '2027-01-19'),
      { text: 'Simulator fee: not paid yet, last day 19 January 2027', tone: 'wait' }, 'approved on 13 January: its own 7 days');
    // no date written (the write failed at approval): 7 days after the day of the approval (its last status change)
    assert.deepEqual(simFeeLine(account(1), s(0), TODAY), notYet);
    assert.deepEqual(simFeeLine(account(1, { status_changed_at: '2027-01-10T08:00:00Z' }), s(0), '2027-01-16'),
      { text: 'Simulator fee: not paid yet, last day 16 January 2027', tone: 'wait' });
  });
});

describe('recorded payments: organiser Accounts tab', () => {
  const accounts = [
    account(1),                                                                    // paid by a recorded payment
    account(2, { sim_fee_stop_on: '2026-12-19' }),                                 // nothing paid
    account(3, { status: 'suspended', sim_fee_stop_on: '2026-12-19' }),            // a receipt to verify
    account(4, { status: 'pending' }),
    account(5, { status: 'rejected' }),
    account(6, { sim_fee_waived: true }),
  ];
  const payments = [recordedPayment(1, 1), payment(2, 3)];
  const tab = (today = TODAY) => {
    const data = adminOverview(accounts, [], payments);
    return render(h(AccountsTab, { ...adminProps, view, onView: noop, data: { ...data, window: { ...data.window, today } } }));
  };

  test('approved and suspended accounts: the fee state and "Record a payment"; pending and rejected ones: neither', () => {
    const html = tab();
    const text = textOf(html);
    assert.ok(text.includes('Simulator fee: paid Record a payment'), text);
    assert.ok(text.includes('Simulator fee: not paid yet, last day 3 January 2027 Record a payment Fee reminder'), text);
    assert.ok(text.includes('Simulator fee: receipt to verify by 3 January 2027 Record a payment'), text);
    assert.ok(text.includes('Simulator fee: none Record a payment'), text);
    assert.equal(text.split('Simulator fee:').length - 1, 4);
    const labels = [...html.matchAll(/aria-label="Record a payment from ([^"]+)"/g)].map((m) => m[1]).sort();
    assert.deepEqual(labels, ['Test School 1', 'Test School 2', 'Test School 3', 'Test School 6']);
    assert.ok(html.includes('<span class="text-emerald-300">Simulator fee: paid</span>'));
    assert.ok(html.includes('<span class="text-amber-300">Simulator fee: receipt to verify by 3 January 2027</span>'));
    assert.ok(html.includes('<span class="text-white/60">Simulator fee: none</span>'));
  });

  test('after the last day, an unpaid fee is in red with the day it was and the codes paused', () => {
    assert.ok(tab('2027-01-03').includes('<span class="text-amber-300">Simulator fee: not paid yet, last day 3 January 2027</span>'));
    const html = tab('2027-01-04');
    assert.ok(html.includes('<span class="text-red-300">Simulator fee: not paid, last day was 3 January 2027 (codes paused)</span>'), textOf(html));
    assert.ok(html.includes('<span class="text-red-300">Simulator fee: receipt to verify (codes paused)</span>'), textOf(html));
    assert.ok(textOf(html).includes('Simulator fee: paid'), 'a paid fee stays paid');
  });
});

describe('recorded payments: the "Record a payment" window', () => {
  const modal = (acc = account(1), payments: Payment[] = []) => {
    const data = adminOverview([acc], [], payments);
    return render(h(RecordPaymentModal, { ...adminProps, data, account: acc, onClose: noop }));
  };

  test('nothing paid yet: the words, the totals, the rest of the fee in the amount, cash and today', () => {
    const html = modal();
    const text = textOf(html);
    assert.ok(text.includes('Record a payment from Test School 1'), text);
    assert.ok(text.includes('For money that Test School 1 paid you outside the portal: cash in hand, or a transfer whose receipt they did '
      + 'not send here. It counts as verified at once, in their Fees & payments tab and in your totals. They see it without a receipt.'), text);
    assert.ok(text.includes('Now: total USD 20.00 · verified USD 0.00 · left to pay USD 20.00'), text);
    assert.ok(text.includes('Their simulator fee of USD 20.00 is paid once USD 20.00 or more is verified: USD 20.00 to go.'), text);
    assert.match(tagWithId(html, 'record_amount'), /value="20\.00"/);
    assert.match(html, /<option value="cash" selected="">Cash<\/option>/);
    assert.match(tagWithId(html, 'record_paid_on'), new RegExp(`max="${TODAY}"`));
    assert.match(tagWithId(html, 'record_paid_on'), new RegExp(`value="${TODAY}"`));
    assert.match(tagWithId(html, 'record_reference'), /value=""/);
    assert.ok(text.includes('Optional, and shown to them. Example: cash received at the training.'), text);
    assert.ok(text.includes('Cancel Record the payment'), text);
  });

  test('part paid: the rest of the fee; already paid or waived: an empty amount and the words that say so', () => {
    assert.match(tagWithId(modal(account(1), [recordedPayment(1, 1, { amount_cents: 500 })]), 'record_amount'), /value="15\.00"/);
    const paid = modal(account(1), [recordedPayment(1, 1)]);
    assert.ok(textOf(paid).includes('Their simulator fee is already paid.'));
    assert.match(tagWithId(paid, 'record_amount'), /value=""/);
    const waived = modal(account(1, { sim_fee_waived: true }));
    assert.ok(textOf(waived).includes('This account has no simulator fee.'));
    assert.match(tagWithId(waived, 'record_amount'), /value=""/);
  });

  test('a suspended account with nothing yet (no row in the totals): no "Now" line, the whole fee in the amount', () => {
    const html = modal(account(1, { status: 'suspended' }));
    assert.equal(textOf(html).includes('Now:'), false);
    assert.match(tagWithId(html, 'record_amount'), /value="20\.00"/);
  });

  test('a suspended account: the window says that they will see the payment once you reactivate their account', () => {
    const text = textOf(modal(account(1, { status: 'suspended' }), [payment(2, 1, { status: 'verified', reviewed_at: T0, amount_cents: 500 })]));
    assert.ok(text.includes('For money that Test School 1 paid you outside the portal: cash in hand, or a transfer whose receipt they did '
      + 'not send here. It counts as verified at once, in their fees and in your totals. Their account is suspended: they will see it, '
      + 'without a receipt, in their Fees & payments tab once you reactivate it.'), text);
    assert.equal(text.includes('They see it without a receipt.'), false);
  });

  test('a receipt they sent waits: the window says so, the totals show it, and the amount counts it (review finding)', () => {
    // USD 20 waiting: the fee would be paid once it is verified, so nothing is prefilled
    const one = modal(account(1), [payment(2, 1, { amount_cents: 2000 })]);
    const text = textOf(one);
    assert.ok(text.includes('Now: total USD 20.00 · verified USD 0.00 · not verified yet USD 20.00 · left to pay USD 20.00'), text);
    assert.ok(text.includes('A receipt of USD 20.00 that Test School 1 sent is waiting in the Payments tab. If this is the same money, '
      + 'verify it there instead of recording it here.'), text);
    assert.match(one, /<div class="[^"]*border-amber-500\/30[^"]*">A receipt of USD 20\.00/, 'shown as a warning');
    assert.match(tagWithId(one, 'record_amount'), /value=""/);
    assert.ok(text.includes('USD 20.00 to go.'), 'the fee itself counts verified money only');
    // USD 5 waiting: the rest after it
    assert.match(tagWithId(modal(account(1), [payment(2, 1, { amount_cents: 500 })]), 'record_amount'), /value="15\.00"/);
    // two receipts
    assert.ok(textOf(modal(account(1), [payment(2, 1, { amount_cents: 500 }), payment(3, 1, { amount_cents: 700 })]))
      .includes('2 receipts (USD 12.00 in all) that Test School 1 sent are waiting in the Payments tab.'));
    // none waiting: no sentence, and no "not verified yet"
    const none = textOf(modal());
    assert.equal(/waiting in the Payments tab|not verified yet/.test(none), false, none);
  });

  test('waitingText and newPaymentId', () => {
    assert.equal(waitingText('Club A', 0, 0, 'USD'), null);
    assert.equal(waitingText('Club A', 1, 12050, 'USD'), 'A receipt of USD 120.50 that Club A sent is waiting in the Payments tab. '
      + 'If this is the same money, verify it there instead of recording it here.');
    const ids = Array.from({ length: 50 }, () => newPaymentId());
    for (const id of ids) assert.match(id, UUID_RE);
    assert.equal(new Set(ids).size, 50);
    // a browser without crypto.randomUUID: the same form, from getRandomValues
    const original = Object.getOwnPropertyDescriptor(globalThis.crypto, 'randomUUID');
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      const made = Array.from({ length: 50 }, () => newPaymentId());
      for (const id of made) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      assert.equal(new Set(made).size, 50);
    } finally {
      if (original) Object.defineProperty(globalThis.crypto, 'randomUUID', original);
      else delete (globalThis.crypto as { randomUUID?: unknown }).randomUUID;
    }
    assert.equal(typeof crypto.randomUUID, 'function');
  });

  test('pressed again after a change: the notice says the first press was kept, with no WhatsApp text (second review)', () => {
    assert.equal(keptText('Club A', { amount_cents: 20000, method: 'cash', paid_on: '2026-12-10' }, 'USD'),
      'Your first press had already recorded a payment of USD 200.00 for Club A (Cash, paid on 10 December 2026), so your change was '
      + 'not saved. If that payment is wrong, remove it in the Payments tab and record it again.');
    assert.equal(keptText('Club A', { amount_cents: 20000, method: 'cash', paid_on: '2026-12-10' }, 'USD', false),
      'Your first press had already recorded a payment of USD 200.00 for Club A (Cash, paid on 10 December 2026), so your change was '
      + 'not saved.', 'an account without fees: it cannot be recorded again (savedNotice says what to do)');
  });

  test('savedNotice: what the notice says once the payment is saved (fourth review, W4-2 for an account rejected meanwhile)', () => {
    const rec = recordedPayment(1, 1);
    const st = adminOverview([account(1)], [], [rec]).schools.find((r) => r.account.id === account(1).id)?.statement ?? null;
    assert.ok(st);
    const sent = { amount_cents: rec.amount_cents, method: rec.method, paid_on: rec.paid_on, reference: rec.reference };
    const base = { org: 'Test School 1', saved: rec, sent, latest: account(1), statement: st, feeLeftAtOpen: 2000, currency: 'USD' };
    assert.deepEqual(savedNotice(base), { text: 'Payment of USD 20.00 recorded for Test School 1. Their simulator fee is paid.',
      phone: account(1).phone, whatsapp: WA.paymentRecorded(account(1), rec, 'USD', st) });
    assert.equal(savedNotice({ ...base, feeLeftAtOpen: 0 }).text, 'Payment of USD 20.00 recorded for Test School 1.', 'the fee was paid before');
    const suspended = account(1, { status: 'suspended' });
    assert.deepEqual(savedNotice({ ...base, latest: suspended }), { text: 'Payment of USD 20.00 recorded for Test School 1. Their simulator fee '
      + 'is paid. Their account is still suspended: press Reactivate to open it again.', phone: suspended.phone,
    whatsapp: WA.paymentRecorded(suspended, rec, 'USD', st) });
    // the reload failed: no fee sentence and no WhatsApp text with the totals from before
    assert.deepEqual(savedNotice({ ...base, statement: null }), { text: 'Payment of USD 20.00 recorded for Test School 1.',
      phone: account(1).phone, whatsapp: undefined });
    // pressed again after the account was rejected (route 28 answers the payment of the first press): said, no fee, no WhatsApp
    for (const status of ['rejected', 'pending'] as const) {
      const gone = account(1, { status });
      assert.deepEqual(savedNotice({ ...base, latest: gone }), { text: `Payment of USD 20.00 recorded for Test School 1. Their account is ${status} `
        + 'now: approve it again if they still take part, or remove this payment in the Payments tab.', phone: gone.phone, whatsapp: undefined,
      tone: 'warning' });
    }
    // a field changed before the second press: amber, the first values, no WhatsApp text
    const changed = { ...sent, amount_cents: 2500 };
    assert.deepEqual(savedNotice({ ...base, sent: changed }), { text: keptText('Test School 1', rec, 'USD'), tone: 'warning' });
    assert.deepEqual(savedNotice({ ...base, sent: { ...sent, reference: 'Other note' } }).tone, 'warning');
    // and the account rejected or set back to pending meanwhile, or suspended: its status is said too (fifth review, W5-3)
    assert.deepEqual(savedNotice({ ...base, sent: changed, latest: account(1, { status: 'rejected' }) }),
      { text: 'Your first press had already recorded a payment of USD 20.00 for Test School 1 (Cash, paid on 18 November 2026), so your '
        + 'change was not saved. Their account is rejected now: approve it again if they still take part, or remove this payment in the '
        + 'Payments tab.', tone: 'warning' });
    assert.deepEqual(savedNotice({ ...base, sent: changed, latest: suspended }),
      { text: `${keptText('Test School 1', rec, 'USD')} Their account is still suspended: press Reactivate to open it again.`, tone: 'warning' });
    const code = source('src/app/registration/admin/RecordPaymentModal.tsx');
    assert.match(code, /notify\(savedNotice\(\{ org: account\.org_name, saved: answer\.payment, sent: checked\.value, latest: row\?\.account \?\? account,\s+statement: row\?\.statement \?\? null, feeLeftAtOpen, currency \}\)\);/);
  });

  test('that notice is amber, not green; a payment recorded is green (third review, finding W3)', () => {
    const kept = render(h(AdminNoticeBox, { notice: { text: 'Your first press had already recorded…', tone: 'warning' }, onDismiss: noop }));
    assert.match(kept, /^<div class="rounded-xl px-4 py-3 text-sm border bg-amber-500\/10 border-amber-500\/30 text-amber-200">/);
    assert.match(kept, /text-amber-200\/80">Dismiss<\/button>/);
    assert.equal(kept.includes('emerald'), false, kept);
    const done = render(h(AdminNoticeBox, { notice: { text: 'Payment of USD 20.00 recorded.', phone: account(1).phone, whatsapp: 'Hello' }, onDismiss: noop }));
    assert.match(done, /^<div class="rounded-xl px-4 py-3 text-sm border bg-emerald-500\/10 border-emerald-500\/30 text-emerald-300">/);
    assert.match(done, /text-emerald-200\/80">Dismiss<\/button>/);
    assert.equal(textOf(done), 'Payment of USD 20.00 recorded. Send on WhatsApp Dismiss');
    assert.match(source('src/app/registration/admin/page.tsx'), /<AdminNoticeBox notice=\{notice\} onDismiss=\{\(\) => setNotice\(null\)\} \/>/);
  });

  test('the window keeps one id while it is open and sends it, so that a second press never records twice (route 28)', () => {
    const code = source('src/app/registration/admin/RecordPaymentModal.tsx');
    assert.match(code, /const \[\{ id: paymentId, lastSaved \}\] = useState\(\(\) => startPayment\(account\.id, data\.payments\)\);/);
    assert.match(code, /json: \{ id: paymentId, account_id: account\.id, method, amount, paid_on: paidOn, reference \}/);
    // a lost answer (recordAnswer) says that pressing again is safe and reloads the totals behind and above; the notice
    // still says when this payment paid the fee (savedNotice); a failed reload sends no WhatsApp text with old totals
    assert.match(code, /setFormError\(lost \? `\$\{answer\.error\} Pressing the button again never records the payment twice\.` : answer\.error\)/);
    assert.match(code, /if \(lost \|\| answer\.reload \|\| answer\.removed\) void reload\(\);/); // and after a 410 (tenth review, S10-2)
    assert.match(code, /const \[feeLeftAtOpen\] = useState\(feeLeft\);/);
    assert.match(code, /const row = fresh\?\.schools\.find/);
  });

  test('a window opened again for a club whose payment has no answer yet sends the same id (fourth review, W4-1)', () => {
    const a = account(1).id, b = account(2).id;
    const idFor = (accountId: string, known: Payment[] = []) => startPayment(accountId, known).id;
    const first = idFor(a);
    assert.notEqual(idFor(a), first, 'nothing kept: a new id each time');
    assert.equal(startPayment(a, []).lastSaved, null);
    rememberUnanswered(a, first); // pressed, then the answer was lost, or the browser closed the window while it saved
    try {
      assert.deepEqual(startPayment(a, []), { id: first, lastSaved: null },
        'opened again: the same id, so route 28 answers the payment that may be saved');
      assert.notEqual(idFor(b), first, 'another club: its own id');
      forgetUnanswered(a, 'another id');
      assert.equal(idFor(a), first, 'only its own answer forgets it');
      // the page shows that payment: it was saved; the window says so and makes a new id, for another payment
      const saved = { ...recordedPayment(1, 1), id: first };
      const opened = startPayment(a, [recordedPayment(2, 2), saved]);
      assert.notEqual(opened.id, first);
      assert.equal(opened.lastSaved, saved);
      assert.deepEqual(startPayment(a, [saved]).lastSaved, null, 'said once: then nothing is kept');
      assert.notEqual(idFor(a, [saved]), first);
      // the answer says it is saved before the page shows it (the browser closed the window while the page reloaded)
      rememberUnanswered(a, first);
      rememberSaved(a, saved);
      const meanwhile = startPayment(a, []);
      assert.notEqual(meanwhile.id, first, 'a new id: a new payment is recorded, not answered with the old one');
      assert.equal(meanwhile.lastSaved, saved, 'and the window says that the last one is saved');
      assert.equal(startPayment(a, []).lastSaved, null, 'once');
      // a window on screen said it (or the id is another payment's): nothing is kept, nothing is said
      rememberUnanswered(a, first);
      rememberSaved(a, saved);
      forgetUnanswered(a, first);
      assert.deepEqual(startPayment(a, [saved]).lastSaved, null);
      rememberUnanswered(a, first);
      forgetUnanswered(a, first);
      assert.notEqual(idFor(a), first);
    } finally {
      forgetUnanswered(a, first);
    }
    const code = source('src/app/registration/admin/RecordPaymentModal.tsx');
    assert.match(code, /rememberUnanswered\(account\.id, paymentId\);\s+const answer = recordAnswer\(await api/);
    assert.match(code, /\}\)\);\s+if \(answer\.kind === 'saved'\) rememberSaved\(account\.id, answer\.payment\);/);
    assert.match(code, /\{lastSaved && <Notice tone="warning" live=\{false\}>\{lastSavedText\(account\.org_name, lastSaved, currency\)\}<\/Notice>\}/);
    assert.equal(lastSavedText('Cedar Robotics Club', { amount_cents: 2000, method: 'cash', paid_on: '2026-12-12' }, 'USD'),
      'The last payment you recorded for Cedar Robotics Club is saved: USD 20.00 (Cash, paid on 12 December 2026). '
      + 'Record another one only if they paid you again.');
  });

  test('what is kept for the next window is settled only by a window on screen that said it (fifth and sixth reviews)', () => {
    const p = recordedPayment(1, 1);
    const saved: Parameters<typeof settlesId>[0] = { kind: 'saved', payment: p };
    assert.equal(settlesId(saved, true), true, 'said in the window, whatever the reload did (W6-1): a new window, a new id');
    // the browser closed the window: the notice under the tabs is easily missed, so the next window says it (W5-1)
    assert.equal(settlesId(saved, false), false);
    // a lost answer, a log-out or a refusal says nothing of an earlier press with that id: it may be saved (W5-2)
    assert.equal(settlesId({ kind: 'lost', error: 'E' }, true), false);
    assert.equal(settlesId({ kind: 'logged_out' }, true), false);
    for (const reload of [false, true]) {
      assert.equal(settlesId({ kind: 'refused', error: 'E', reload, idTaken: false, removed: false }, true), false);
    }
    // 409: that id is another payment's, never this account's: a new window makes a new one
    assert.equal(settlesId({ kind: 'refused', error: 'E', reload: false, idTaken: true, removed: false }, false), true);
    // 410: the payment of that id was removed, and route 28 never records it again: a new window makes a new id (W8-1)
    assert.equal(settlesId({ kind: 'refused', error: 'E', reload: false, idTaken: false, removed: true }, false), true);
    const code = source('src/app/registration/admin/RecordPaymentModal.tsx');
    assert.equal(code.match(/forgetUnanswered\(account\.id, paymentId\)/g)?.length, 3,
      'only where settlesId says so, and for a late answer whose payment is gone');
    assert.match(code, /if \(lost\) lostBefore\.current = true;[^]*?const told = shown\.current \|\| \(lastPress\(paymentId, press\) && stillKept\(account\.id, paymentId\)\);\s+if \(settlesId\(answer, shown\.current\)\) forgetUnanswered\(account\.id, paymentId\);/);
    assert.match(code, /statement: row\?\.statement \?\? null, feeLeftAtOpen, currency \}\)\);\s+\}\s+if \(gone && !shown\.current\) forgetUnanswered\(account\.id, paymentId\);[^\n]*\s+if \(settlesId\(answer, shown\.current\)\) forgetUnanswered\(account\.id, paymentId\);[^\n]*\s+close\(\);/);
    // a window the browser closed, refused after an earlier lost press: the payment may be recorded, not "was not recorded"
    assert.match(code, /: lost \|\| lostBefore\.current\s+\? `The payment from \$\{account\.org_name\} may not be recorded:/);
    // its payment was removed meanwhile (410): said as such, not as an error of the form (W8-1)
    assert.match(code, /text: !lost && answer\.removed\s+\? `The payment from \$\{account\.org_name\} was not recorded again: it was removed in the Payments tab\.`/);
  });

  test('a removed payment, a late answer and a window the browser closed never undo what a window on screen said (seventh review)', () => {
    const a = account(1).id;
    const id1 = newPaymentId(), id3 = newPaymentId();
    const p1 = { ...recordedPayment(1, 1), id: id1 };
    try {
      // W7-1: saved after the browser closed the window, then removed in the Payments tab: nothing is said, a new id
      rememberUnanswered(a, id1);
      rememberSaved(a, p1);
      assert.equal(stillKept(a, id1), true);
      assert.equal(wasRemoved(id1), false);
      paymentRemoved(a, id1); // what Remove does once route 29 answers (also "not found", W8-3)
      assert.equal(wasRemoved(id1), true, 'a late answer of a window the browser closed says nothing of it');
      const after = startPayment(a, []);
      assert.equal(after.lastSaved, null);
      assert.notEqual(after.id, id1);
      // W7-2: the late answer of a closed window never comes back once a window on screen said it ...
      rememberUnanswered(a, id1);
      forgetUnanswered(a, id1);
      rememberSaved(a, p1);
      assert.equal(stillKept(a, id1), false);
      assert.equal(startPayment(a, []).lastSaved, null, 'not said again');
      // ... nor replaces a later press whose answer is not known yet
      rememberUnanswered(a, id3);
      rememberSaved(a, p1);
      assert.deepEqual(startPayment(a, []), { id: id3, lastSaved: null }, 'that press is still answered by its own id');
      assert.equal(stillKept(a, id1), false);
    } finally {
      forgetUnanswered(a, id1);
      forgetUnanswered(a, id3);
    }
    const tab = source('src/app/registration/admin/PaymentsTab.tsx');
    assert.match(tab, /if \(r\.status === 404\) paymentRemoved\(p\.account_id, p\.id\);\s+if \(r\.status === 400 \|\| r\.status === 404\) void reload\(\);\s+return;\s+\}\s+paymentRemoved\(p\.account_id, p\.id\);[^\n]*\s+notify\(\{ text: `The payment of \$\{amount\} that you recorded for \$\{org\} is removed\.` \}\);/);
    assert.doesNotMatch(tab, /forgetUnanswered/);
    // W7-3: a window the browser closed says its answer under the tabs only while its id is still kept (or when its change
    // was lost, W8-2), for the last press of its id, and never of a payment removed since
    const code = source('src/app/registration/admin/RecordPaymentModal.tsx');
    assert.match(code, /if \(!shown\.current\) \{\s+if \(told\) \{\s+notify\(/);
    assert.match(code, /const gone = wasRemoved\(paymentId\) \|\| \(fresh !== null && !fresh\.payments\.some\(\(p\) => p\.id === paymentId\)\);\s+if \(shown\.current \|\| \(lastPress\(paymentId, press\) && !gone\s+&& \(stillKept\(account\.id, paymentId\) \|\| changeLost\(answer\.payment, checked\.value\)\)\)\) \{\s+notify\(savedNotice\(/);
    assert.match(code, /export function rememberSaved\(accountId: string, payment: Payment\): void \{\s+if \(stillKept\(accountId, payment\.id\)\) kept\.set/);
  });

  test('a late answer speaks for the last press of its id only; a lost change is said even after a new window (eighth review, W8-2)', () => {
    const a = account(1).id;
    const id = newPaymentId();
    try {
      const first = rememberUnanswered(a, id);
      const second = rememberUnanswered(a, id);
      assert.equal(second, first + 1);
      assert.equal(lastPress(id, first), false, 'a later press of the id: the earlier one says nothing late (W7-3)');
      assert.equal(lastPress(id, second), true);
      assert.equal(lastPress(newPaymentId(), 1), false);
      // the page shows the first press: a new window says it at the top and makes a new id ...
      const p = { ...recordedPayment(1, 1), id, amount_cents: 2500 };
      const next = startPayment(a, [p]);
      assert.equal(next.lastSaved, p);
      assert.notEqual(next.id, id);
      assert.equal(stillKept(a, id), false);
      // ... and the corrected press, answered later with the values of the first press, still says that its change was lost
      assert.equal(changeLost(p, { ...p }), false);
      for (const change of [{ amount_cents: 2000 }, { method: 'omt' as const }, { paid_on: '2026-12-01' }, { reference: 'Ref 0123456' }]) {
        assert.equal(changeLost(p, { ...p, ...change }), true, JSON.stringify(change));
      }
    } finally {
      forgetUnanswered(a, id);
    }
  });

  test('recordAnswer: what the window does with each answer; an answer cut short is lost, never stuck on Saving (third review, W0)', () => {
    const p = recordedPayment(1, 1);
    assert.deepEqual(recordAnswer({ ok: true, status: 201, data: { payment: p } }), { kind: 'saved', payment: p });
    for (const data of [null, {}]) {
      assert.deepEqual(recordAnswer({ ok: true, status: 201, data }), { kind: 'lost', error: 'Something went wrong. Please try again.' });
    }
    assert.deepEqual(recordAnswer({ ok: false, status: 401, error: 'Log in.' }), { kind: 'logged_out' });
    for (const status of [0, 500, 502, 504]) assert.deepEqual(recordAnswer({ ok: false, status, error: 'E' }), { kind: 'lost', error: 'E' });
    // refused: nothing was saved (503: the database is not ready); about the account, the page behind reloads
    assert.deepEqual(recordAnswer({ ok: false, status: 503, error: 'Not ready.' }),
      { kind: 'refused', error: 'Not ready.', field: undefined, reload: false, idTaken: false, removed: false });
    assert.deepEqual(recordAnswer({ ok: false, status: 400, error: 'Approve first.', field: 'account_id' }),
      { kind: 'refused', error: 'Approve first.', field: 'account_id', reload: true, idTaken: false, removed: false });
    assert.deepEqual(recordAnswer({ ok: false, status: 400, error: 'Amount.', field: 'amount' }),
      { kind: 'refused', error: 'Amount.', field: 'amount', reload: false, idTaken: false, removed: false });
    assert.deepEqual(recordAnswer({ ok: false, status: 409, error: 'This record already exists.' }),
      { kind: 'refused', error: 'This record already exists.', field: undefined, reload: false, idTaken: true, removed: false });
    // 410: the payment of this id was removed in the Payments tab, and it is not recorded again (W8-1)
    assert.deepEqual(recordAnswer({ ok: false, status: 410, error: 'Removed.' }),
      { kind: 'refused', error: 'Removed.', field: undefined, reload: false, idTaken: false, removed: true });
  });

  test('the request gives up after a while: no answer, or an answer that stops half-way, ends like a lost connection (W0)', async () => {
    assert.equal(ANSWER_WAIT_MS, 30_000);
    const TOO_LONG = { ok: false, status: 0, error: 'The server did not answer in time. Check your connection and try again.' };
    const aborted = () => new DOMException('The operation was aborted.', 'AbortError');
    const realFetch = globalThis.fetch;
    try {
      globalThis.fetch = ((_: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(aborted()));
      })) as typeof fetch;
      assert.deepEqual(await api('/x', { method: 'POST', json: {}, timeoutMs: 20 }), TOO_LONG, 'no answer');
      globalThis.fetch = ((_: unknown, init?: RequestInit) => Promise.resolve(new Response(new ReadableStream({
        start(c) { init?.signal?.addEventListener('abort', () => c.error(aborted())); },
      }), { status: 201 }))) as typeof fetch;
      assert.deepEqual(await api('/x', { method: 'POST', json: {}, timeoutMs: 20 }), TOO_LONG, 'a 201 whose body never ends');
      let signal: AbortSignal | null | undefined;
      globalThis.fetch = ((_: unknown, init?: RequestInit) => {
        signal = init?.signal;
        return Promise.resolve(Response.json({ payment: null }, { status: 201 }));
      }) as typeof fetch;
      assert.deepEqual(await api('/x', { method: 'POST', json: {}, timeoutMs: 20 }), { ok: true, status: 201, data: { payment: null } });
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(signal?.aborted, false, 'once the answer is in, the timer is cleared');
      await api('/x');
      assert.equal(signal, undefined, 'without timeoutMs, a request is never given up');
      globalThis.fetch = (() => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch;
      assert.deepEqual(await api('/x', { timeoutMs: 20 }), { ok: false, status: 0, error: 'Could not reach the server. Check your connection and try again.' });
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  test('reloadWithin: the reloaded overview, or null when the reload fails or takes too long (W0)', async () => {
    assert.equal(await reloadWithin(async () => 'fresh', 50), 'fresh');
    assert.equal(await reloadWithin(async () => null, 50), null);
    assert.equal(await reloadWithin(async () => { throw new Error('offline'); }, 50), null);
    assert.equal(await reloadWithin(() => new Promise<string | null>(() => {}), 20), null);
  });

  test('the window cannot be closed while it saves, and a window the browser closed never closes another one (W0)', () => {
    assert.match(render(h(Modal, { title: 'Record', onClose: noop, children: 'body' })), /<button type="button" aria-label="Close" class="/);
    assert.match(render(h(Modal, { title: 'Record', onClose: noop, busy: true, children: 'body' })),
      /<button type="button" aria-label="Close" disabled="" class="/);
    const modal = source('src/app/registration/Modal.tsx');
    assert.match(modal, /e\.preventDefault\(\); \/\/ the page decides: it unmounts the dialog in onClose\s+if \(!busyRef\.current\) closeRef\.current\(\);/);
    assert.match(modal, /if \(!closing\.current && !e\.currentTarget\.open\) closeRef\.current\(\);/, 'closed by the browser: the page is told');
    const code = source('src/app/registration/admin/RecordPaymentModal.tsx');
    assert.match(code, /<Modal title=\{`Record a payment from \$\{account\.org_name\}`\} onClose=\{onClose\} busy=\{busy\}>/);
    assert.match(code, /<button type="button" onClick=\{onClose\} disabled=\{busy\} className=\{cls\.btnSecondary\}>Cancel<\/button>/);
    assert.match(code, /timeoutMs: ANSWER_WAIT_MS,/);
    assert.match(code, /const fresh = await reloadWithin\(reload, ANSWER_WAIT_MS\);/);
    assert.equal(code.match(/onClose\(\)/g)?.length, 1, 'onClose is called only through close()');
    assert.match(code, /const close = \(\) => \{\s+if \(shown\.current\) onClose\(\);\s+\};/);
  });
});

describe('recorded payments: organiser Payments tab and review window', () => {
  const rec = recordedPayment(1, 1);
  const sentByClub = payment(2, 1); // pending, with a receipt
  const data = adminOverview([account(1)], [], [rec, sentByClub]);

  test('"Recorded by you" in place of the receipt and "Remove" in place of a decision; the queue has only the sent payment', () => {
    const html = render(h(AdminPaymentsTab, { ...adminProps, data }));
    const text = textOf(html);
    assert.equal(text.split(RECORDED_BY_YOU).length - 1, 2, 'in the table and in the lines a phone shows');
    assert.ok(html.includes('aria-label="Remove the payment you recorded for Test School 1"'));
    assert.equal((html.match(/>Remove</g) ?? []).length, 1);
    assert.equal(html.includes(`/api/registration/admin/payments/${rec.id}/receipt`), false, 'no receipt link');
    assert.ok(html.includes(`/api/registration/admin/payments/${sentByClub.id}/receipt`));
    assert.equal(html.includes('aria-label="Change the decision on the payment of Test School 1"'), false);
    assert.equal((html.match(/aria-label="Review the payment of Test School 1"/g) ?? []).length, 2, 'the sent payment: in the queue and in the table');
  });

  test('the School or club filter goes back to All schools once the club chosen has no payment left (eleventh review, W11-1)', () => {
    const payers = [account(2)];
    assert.equal(shownSchool(payers, account(1).id), '', 'its last payment removed: no longer an option');
    assert.equal(shownSchool(payers, account(2).id), account(2).id);
    assert.equal(shownSchool(payers, ''), '');
    assert.equal(shownSchool([], account(1).id), '');
    // the list and the select use the club shown, and the choice follows it, so that a later payment of that club does not
    // filter the list again (walk 9: Remove on this page, or on another one and then Refresh)
    const tab = source('src/app/registration/admin/PaymentsTab.tsx');
    assert.match(tab, /const school = shownSchool\(payers, schoolId\);\s+if \(school !== schoolId\) setSchoolId\(school\);/);
    assert.match(tab, /\.filter\(\(p\) => \(school === '' \|\| p\.account_id === school\) && \(status === '' \|\| p\.status === status\)/);
    assert.match(tab, /<select id="payment_school" value=\{school\} onChange=\{\(e\) => setSchoolId\(e\.target\.value\)\}/);
    assert.doesNotMatch(tab, /p\.account_id === schoolId|value=\{schoolId\}/, 'not the club once chosen');
  });

  test('next to a VERIFIED payment the club sent: that one keeps its receipt, "Change decision" and its review window', () => {
    const verifiedSent = payment(3, 1, { status: 'verified', reviewed_at: T0 });
    const both = adminOverview([account(1)], [], [rec, verifiedSent]);
    const html = render(h(AdminPaymentsTab, { ...adminProps, data: both }));
    assert.ok(html.includes(`/api/registration/admin/payments/${verifiedSent.id}/receipt`), 'its receipt link');
    assert.equal(html.includes(`/api/registration/admin/payments/${rec.id}/receipt`), false);
    assert.equal((html.match(/aria-label="Change the decision on the payment of Test School 1"/g) ?? []).length, 1);
    assert.equal((html.match(/>Remove</g) ?? []).length, 1, 'Remove only on the recorded one');
    assert.equal(textOf(html).split(RECORDED_BY_YOU).length - 1, 2, 'only the recorded one, in the table and on a phone');
    const review = textOf(render(h(ReviewModal, { ...adminProps, data: both, paymentId: verifiedSent.id, previous: null, nextPending: () => null,
      onShowNext: noop, onClose: noop })));
    assert.match(review, /Verify payment Reject payment Cancel/);
    assert.equal(review.includes('No receipt'), false);
    const club = render(h(SchoolPaymentsTab, { data: schoolDashboard({ payments: [rec, verifiedSent] }), reload: async () => null, notify: noop }));
    assert.ok(club.includes(`/api/registration/payments/${verifiedSent.id}/receipt`));
    assert.equal(textOf(club).split(RECORDED_BY_ORGANISER).length - 1, 2);
  });

  test('its WhatsApp text says the payment was received; a verified payment the club sent keeps its own words', () => {
    const s = computeStatement([], categories(), [rec], 2000);
    const msg = paymentMessage(rec, data);
    assert.ok(msg);
    assert.equal(msg.text, WA.paymentRecorded(account(1), rec, 'USD', s));
    assert.equal(msg.text, 'Hello Rana Testperson, MakeX Lebanon received your payment of USD 20.00 made on 18 November 2026 (Cash). '
      + 'It is in the Fees & payments tab of your team portal. You do not need to send a receipt for it. Left to pay: USD 0.00. Thank you. '
      + 'MakeX Lebanon');
    const verifiedSent = payment(3, 1, { status: 'verified', reviewed_at: T0 });
    const both = adminOverview([account(1)], [], [verifiedSent]);
    // a suspended club cannot open its tabs until it is reactivated: the text says when it will see the payment
    assert.equal(WA.paymentRecorded(account(1, { status: 'suspended' }), rec, 'USD', s), 'Hello Rana Testperson, MakeX Lebanon received your '
      + 'payment of USD 20.00 made on 18 November 2026 (Cash). You will see it in the Fees & payments tab of your team portal once your '
      + 'account is active again. You do not need to send a receipt for it. Left to pay: USD 0.00. Thank you. MakeX Lebanon');
    assert.match(paymentMessage(verifiedSent, both)?.text ?? '', /^Hello Rana Testperson, your payment of USD 120.50 made on 18 November 2026 \(OMT\) is verified\. /);
  });

  test('the review window of a recorded payment: no receipt, no Verify or Reject, a Close button', () => {
    const html = render(h(ReviewModal, { ...adminProps, data, paymentId: rec.id, previous: null, nextPending: () => null, onShowNext: noop, onClose: noop }));
    const text = textOf(html);
    assert.ok(text.includes('No receipt: you recorded this payment (paid outside the portal). It counts as verified.'), text);
    assert.equal(/Verify payment|Reject payment|Open the PDF/.test(text), false, text);
    assert.equal(html.includes('<img src='), false);
    assert.match(html, />Close<\/button>/);
    const sent = render(h(ReviewModal, { ...adminProps, data, paymentId: sentByClub.id, previous: null, nextPending: () => null, onShowNext: noop, onClose: noop }));
    assert.match(textOf(sent), /Verify payment Reject payment Cancel/);
  });
});

describe('recorded payments: club Fees & payments tab', () => {
  test('"Recorded by MakeX Lebanon" in place of the receipt link, verified, and counted in the totals', () => {
    const rec = recordedPayment(1, 1);
    const data = schoolDashboard({ students: [student(1, 1, 'drone')], payments: [rec, payment(2, 1)] });
    const html = render(h(SchoolPaymentsTab, { data, reload: async () => null, notify: noop }));
    const text = textOf(html);
    assert.equal(text.split(RECORDED_BY_ORGANISER).length - 1, 2, 'on a phone and in the table');
    assert.equal(html.includes(`/api/registration/payments/${rec.id}/receipt`), false);
    assert.ok(html.includes(`/api/registration/payments/${payment(2, 1).id}/receipt`));
    // on the page itself (second review, finding 4): counted as paid, and shown as verified
    assert.deepEqual(statOf(html, 'Paid (verified)'), { value: 'USD 20.00', note: null });
    assert.ok(text.includes('Cash received at the training Verified'), text);
  });
});

describe('recorded payments: the notice of a rejected receipt (Overview and Fees & payments)', () => {
  // a receipt of USD 120.50 paid on 18 November, sent on 20 November, rejected on 21 November
  const rejected = payment(1, 1, { status: 'rejected', review_note: 'Blurred photo', created_at: '2026-11-20T10:00:00.000Z',
    reviewed_at: '2026-11-21T09:00:00.000Z' });
  // cash that MakeX Lebanon recorded, paid on 22 November (not the date of the receipt)
  const cash = (n: number, amount_cents: number, created_at = `2026-11-2${n}T09:00:00.000Z`) =>
    recordedPayment(n, 1, { amount_cents, paid_on: '2026-11-22', created_at });
  // the receipts still asked for, in the order given, and the same ones in the order of the server (newest first)
  const open = (payments: Payment[]) => {
    const ids = unansweredRejections(payments, null).map((p) => p.id);
    const newestFirst = unansweredRejections([...payments].reverse(), null).map((p) => p.id);
    assert.deepEqual([...newestFirst].sort(), [...ids].sort(), 'whatever the order of the list');
    return ids;
  };

  test('a smaller payment MakeX Lebanon records, such as the simulator fee, leaves it unanswered (review finding)', () => {
    assert.deepEqual(open([rejected, cash(2, 2000)]), [rejected.id]);
    assert.deepEqual(open([rejected, cash(2, 12049)]), [rejected.id]);
  });

  test('the club paid that money another way: payments recorded after the receipt was sent that reach its amount answer it', () => {
    assert.deepEqual(open([rejected, cash(2, 12050)]), []);
    assert.deepEqual(open([rejected, cash(2, 20000)]), []);
    assert.deepEqual(open([rejected, cash(2, 2000), cash(3, 10050)]), [], 'in two payments');
    // in either order: the cash recorded first, the receipt rejected afterwards (second review, finding 0)
    assert.deepEqual(open([rejected, cash(4, 12050, '2026-11-20T11:00:00.000Z')]), []);
    // "Change decision" on the rejection later moves reviewed_at: still answered
    assert.deepEqual(open([{ ...rejected, reviewed_at: '2026-11-25T09:00:00.000Z' }, cash(2, 12050)]), []);
    // recorded before the receipt was sent, on another date: not that money
    assert.deepEqual(open([rejected, cash(5, 12050, '2026-11-19T09:00:00.000Z')]), [rejected.id]);
  });

  test('a copy of money MakeX Lebanon recorded before it was sent (its amount, and its method or date), rejected, is not asked for again', () => {
    const copy = payment(6, 1, { status: 'rejected', review_note: 'Already recorded: paid in cash', amount_cents: 2000,
      paid_on: '2026-11-22', created_at: '2026-11-23T10:00:00.000Z', reviewed_at: '2026-11-23T11:00:00.000Z' });
    assert.deepEqual(open([cash(2, 2000), copy]), [], 'same amount and date');
    // both forms start on today, so a copy sent on another day often has another date (third review, finding 2)
    assert.deepEqual(open([cash(2, 2000), { ...copy, method: 'cash', paid_on: '2026-11-23' }]), [], 'same amount and method');
    assert.deepEqual(open([cash(2, 2000), { ...copy, paid_on: '2026-11-21' }]), [copy.id], 'another method and another date');
    assert.deepEqual(open([cash(2, 2500), { ...copy, method: 'cash' }]), [copy.id], 'another amount');
  });

  test('each payment MakeX Lebanon records answers one receipt only, the oldest receipt first (third review, finding 0)', () => {
    // two receipts of USD 120.50, both rejected before the club sent anything else: two sums of money
    const second = payment(7, 1, { status: 'rejected', review_note: 'Wrong amount', created_at: '2026-11-20T10:30:00.000Z',
      reviewed_at: '2026-11-21T09:05:00.000Z' });
    assert.deepEqual(open([rejected, second]), [rejected.id, second.id]);
    assert.deepEqual(open([rejected, second, cash(2, 12050)]), [second.id], 'one payment: the older receipt is answered');
    assert.deepEqual(open([rejected, second, cash(2, 12050), cash(3, 12050)]), []);
    assert.deepEqual(open([rejected, second, cash(2, 20000), cash(3, 4100)]), [second.id], 'USD 200 answers one receipt, not two');
    // a payment of exactly its amount is used before the others, so that a smaller receipt keeps its own
    const small = payment(8, 1, { status: 'rejected', amount_cents: 2000, created_at: '2026-11-20T11:00:00.000Z',
      reviewed_at: '2026-11-21T09:30:00.000Z' });
    assert.deepEqual(open([rejected, small, cash(2, 2000), cash(3, 12050)]), []);
  });

  test('the same receipt sent twice and rejected twice is one sum of money: one payment answers both (third review, finding 0)', () => {
    const twice = { ...rejected, id: payment(9, 1).id, created_at: '2026-11-20T10:01:00.000Z', reviewed_at: '2026-11-21T09:01:00.000Z' };
    assert.deepEqual(open([rejected, twice]), [rejected.id, twice.id]);
    assert.deepEqual(open([rejected, twice, cash(2, 12050)]), []);
    assert.deepEqual(open([rejected, { ...twice, reference: 'OMT-77' }, cash(2, 12050)]), [twice.id], 'another reference: another receipt');
  });

  test('a copy is matched before money paid another way, so that the receipt that is not a copy is still asked for (third review)', () => {
    // a receipt of USD 20 by OMT, then USD 20 paid in cash and recorded, then a photo of that cash receipt; both rejected
    const blurred = payment(10, 1, { status: 'rejected', review_note: 'Blurred photo', amount_cents: 2000,
      created_at: '2026-11-20T10:00:00.000Z', reviewed_at: '2026-11-21T09:00:00.000Z' });
    const photo = payment(11, 1, { status: 'rejected', review_note: 'Already recorded: paid in cash', method: 'cash', amount_cents: 2000,
      paid_on: '2026-11-20', reference: '', created_at: '2026-11-20T14:00:00.000Z', reviewed_at: '2026-11-21T09:10:00.000Z' });
    assert.deepEqual(open([blurred, cash(2, 2000, '2026-11-20T12:00:00.000Z'), photo]), [blurred.id]);
  });

  test('a payment of exactly the amount of a receipt goes to it, whatever the order of recording (fourth review, R4-1)', () => {
    // USD 120.50 by OMT and USD 20 by Whish, both rejected; the club then paid both in cash
    const a = payment(12, 1, { status: 'rejected', review_note: 'Wrong amount: USD 150', created_at: '2026-11-20T10:00:00.000Z',
      reviewed_at: '2026-11-21T09:00:00.000Z' });
    const b = payment(13, 1, { status: 'rejected', review_note: 'Blurred photo', method: 'whish', amount_cents: 2000, reference: 'W-9',
      created_at: '2026-11-20T11:00:00.000Z', reviewed_at: '2026-11-21T09:05:00.000Z' });
    const rec = (n: number, amount_cents: number, at: string) => recordedPayment(n, 1, { amount_cents, paid_on: '2026-11-22',
      created_at: `2026-11-22T${at}:00.000Z` });
    assert.deepEqual(open([a, b, rec(2, 2000, '09:00'), rec(3, 15000, '09:05')]), [], 'USD 20 first, then USD 150');
    assert.deepEqual(open([a, b, rec(2, 15000, '09:00'), rec(3, 2000, '09:05')]), [], 'USD 150 first, then USD 20');
    assert.deepEqual(open([a, b, rec(2, 2000, '09:00'), rec(3, 6000, '09:05'), rec(4, 6050, '09:10')]), [], 'USD 20, then 60 and 60.50');
    assert.deepEqual(open([a, b, rec(2, 2000, '09:00'), rec(3, 6000, '09:05')]), [a.id], 'USD 60 does not reach USD 120.50');
  });

  test('a payment whose note is the number on the receipt answers it, whatever its amount, date or time (fourth review, R4-2)', () => {
    // you noted the transfer OMT-1 when you recorded it; the club then sent a second transfer, OMT-2, and a copy of OMT-1
    const noted = recordedPayment(14, 1, { method: 'omt', amount_cents: 12050, reference: 'OMT-1', paid_on: '2026-11-18',
      created_at: '2026-11-19T08:00:00.000Z' });
    const omt2 = payment(15, 1, { status: 'rejected', review_note: 'Blurred photo', reference: 'OMT-2', paid_on: '2026-11-25',
      created_at: '2026-11-25T10:00:00.000Z', reviewed_at: '2026-11-25T11:00:00.000Z' });
    const omt1 = payment(16, 1, { status: 'rejected', review_note: 'Already recorded', reference: 'OMT-1',
      created_at: '2026-11-25T10:05:00.000Z', reviewed_at: '2026-11-25T11:05:00.000Z' });
    assert.deepEqual(open([noted, omt2, omt1]), [omt2.id]);
    assert.deepEqual(open([noted, omt1, omt2]), [omt2.id], 'in any order');
    // the bank took its fees: USD 118 received for a receipt of USD 120.50 with that number, recorded before or after it was sent
    const trx = payment(17, 1, { status: 'rejected', review_note: 'Already recorded: transfer TRX-4411', method: 'bank_transfer',
      reference: 'TRX-4411', paid_on: '2026-11-21', created_at: '2026-11-23T10:00:00.000Z', reviewed_at: '2026-11-23T11:00:00.000Z' });
    const bank = (created_at: string) => recordedPayment(18, 1, { method: 'bank_transfer', amount_cents: 11800, reference: 'trx-4411 ',
      paid_on: '2026-11-22', created_at });
    assert.deepEqual(open([bank('2026-11-22T09:00:00.000Z'), trx]), []);
    assert.deepEqual(open([bank('2026-11-24T09:00:00.000Z'), trx]), []);
    // a note with no number names no transfer: it answers nothing by itself
    const note = recordedPayment(19, 1, { reference: 'Cash', created_at: '2026-11-19T08:00:00.000Z' });
    assert.deepEqual(open([note, { ...trx, reference: 'cash' }]), [trx.id]);
    assert.equal(paymentNumber(' OMT-\u0667\u0667\u0663\u0661 '), 'omt7731', 'Arabic digits are digits');
    assert.equal(paymentNumber('Cash received at the training'), '');
  });

  test('the same receipt sent again after its money was recorded is still that money (fourth review, R4-3)', () => {
    const first = payment(20, 1, { status: 'rejected', review_note: 'OMT not received', reference: 'OMT-3',
      created_at: '2026-11-20T10:00:00.000Z', reviewed_at: '2026-11-21T09:00:00.000Z' });
    const paidCash = cash(2, 12050); // recorded on 22 November with the defaults of the record window (cash, its own date)
    assert.deepEqual(open([first, paidCash]), []);
    const again = { ...first, id: payment(21, 1).id, review_note: 'Already recorded: paid in cash', created_at: '2026-11-23T10:00:00.000Z',
      reviewed_at: '2026-11-23T11:00:00.000Z' };
    assert.deepEqual(open([first, paidCash, again]), []);
    assert.deepEqual(open([first, paidCash, { ...again, reference: 'OMT-9' }]), [again.id], 'another receipt is not that money');
    // a payment of exactly its amount is looked for from the first time it was sent too, before other receipts add up theirs
    const other = payment(22, 1, { status: 'rejected', review_note: 'Wrong amount', amount_cents: 9000, reference: 'OMT-22',
      created_at: '2026-11-20T12:00:00.000Z', reviewed_at: '2026-11-23T12:00:00.000Z' });
    assert.deepEqual(open([first, other, cash(2, 10000), cash(3, 12050, '2026-11-22T09:05:00.000Z'), again]), []);
  });

  test('a payment noted with another number of the same kind of transfer is not a copy of the receipt (fifth review, R5-1)', () => {
    // you recorded the transfer OMT 0123456781; the club sent its second transfer, OMT 0123456782, of the same amount;
    // you rejected its photo
    const noted = recordedPayment(23, 1, { method: 'omt', amount_cents: 12050, reference: 'OMT 0123456781', paid_on: '2026-11-18',
      created_at: '2026-11-19T08:00:00.000Z' });
    const omt2 = payment(24, 1, { status: 'rejected', review_note: 'Blurred photo', reference: 'OMT 0123456782', paid_on: '2026-11-25',
      created_at: '2026-11-25T10:00:00.000Z', reviewed_at: '2026-11-25T11:00:00.000Z' });
    assert.deepEqual(open([noted, omt2]), [omt2.id]);
    assert.deepEqual(open([{ ...noted, reference: 'omt-012 345 6782' }, omt2]), [], 'the same number: that transfer');
    assert.deepEqual(open([{ ...noted, reference: 'Received at the office' }, omt2]), [], 'no number: a copy, as before');
    assert.deepEqual(open([{ ...noted, method: 'whish' }, omt2]), [omt2.id], 'another method and another date: not a copy, as before');
    // a cash or "other" reference is a free note: another number there does not tell two payments apart
    for (const method of ['cash', 'other'] as const) {
      assert.deepEqual(open([{ ...noted, method, reference: 'Receipt 1234567' }, { ...omt2, method, reference: 'Paid at the training, receipt 7654321' }]), []);
    }
    // a number of another kind of transfer, on the same date: a copy, as before
    assert.deepEqual(open([{ ...noted, method: 'bank_transfer', paid_on: '2026-11-25', reference: 'TRX 99887766' }, omt2]), []);
  });

  test('two transfers only when both notes hold a number of 5 digits or more and neither holds the other (sixth review, R6-1)', () => {
    const noted = recordedPayment(37, 1, { method: 'omt', amount_cents: 12050, reference: 'OMT 0123456 received at the office, USD 120',
      paid_on: '2026-11-18', created_at: '2026-11-19T08:00:00.000Z' });
    const sent = payment(38, 1, { status: 'rejected', review_note: 'Already recorded', reference: 'Ref: 0123456', paid_on: '2026-11-25',
      created_at: '2026-11-25T10:00:00.000Z', reviewed_at: '2026-11-25T11:00:00.000Z' });
    assert.deepEqual(open([noted, sent]), [], 'the number inside a longer note: that transfer');
    assert.deepEqual(open([{ ...noted, amount_cents: 11800 }, sent]), [], 'whatever its amount (the bank took its fees)');
    assert.deepEqual(open([{ ...noted, amount_cents: 11800 }, { ...sent, reference: 'Ref: 0123457' }]), [sent.id]);
    // fewer than 5 digits on either side, a date or an amount: nothing tells two transfers apart, so a copy, as before
    for (const [mine, theirs] of [['OMT-1', 'OMT-2'], ['OMT 18/11/2026', 'OMT 0123457'], ['OMT, USD 120.50', 'OMT 0123457'],
      ['OMT 1,800,000 LBP', 'Ref 0123457'], ['OMT 0123456', 'paid on 25.11.2026']]) {
      assert.deepEqual(open([{ ...noted, reference: mine }, { ...sent, reference: theirs }]), [], `${mine} / ${theirs}`);
    }
    assert.deepEqual(open([{ ...noted, reference: 'OMT 0123456, 18/11' }, { ...sent, reference: 'OMT 0123457' }]), [sent.id], 'two numbers');
  });

  test('another transfer of the same kind, paid before the receipt was sent, is never that money (sixth review, R6-3)', () => {
    // the club sent the photo of its second OMT transfer; you rejected it, then recorded its first transfer, late
    const omt2 = payment(35, 1, { status: 'rejected', review_note: 'Blurred photo', reference: 'OMT 0123456782', paid_on: '2026-11-25',
      created_at: '2026-11-25T10:00:00.000Z', reviewed_at: '2026-11-25T11:00:00.000Z' });
    const late = recordedPayment(36, 1, { method: 'omt', amount_cents: 12050, reference: 'OMT 0123456781', paid_on: '2026-11-18',
      created_at: '2026-11-26T08:00:00.000Z' });
    assert.deepEqual(open([omt2, late]), [omt2.id]);
    const cashAfter = recordedPayment(41, 1, { amount_cents: 2000, paid_on: '2026-11-26', created_at: '2026-11-26T09:00:00.000Z' });
    assert.deepEqual(open([omt2, { ...late, amount_cents: 10050 }, cashAfter]), [omt2.id], 'nor part of a sum');
    // a transfer paid on or after the day the receipt was sent replaces it; so does money paid another way
    assert.deepEqual(open([omt2, { ...late, paid_on: '2026-11-25' }]), []);
    assert.deepEqual(open([omt2, { ...late, method: 'cash', reference: 'Cash received at the office' }]), []);
    // no number, or a short one: nothing says it is another transfer, as before
    for (const reference of ['OMT', 'OMT-1']) assert.deepEqual(open([omt2, { ...late, reference }]), [], reference);
  });

  test('the same receipt sent again on another day, with its number, is still that money (fifth review, R5-2)', () => {
    // OMT 0333333 sent and rejected; then cash recorded with the defaults of the record window; then the same receipt sent
    // again with the date of that day (the form starts on today), rejected again
    const first = payment(25, 1, { status: 'rejected', review_note: 'OMT not received', reference: 'OMT 0333333',
      created_at: '2026-11-20T10:00:00.000Z', reviewed_at: '2026-11-21T09:00:00.000Z' });
    const again = { ...first, id: payment(26, 1).id, paid_on: '2026-11-23', review_note: 'Already recorded: paid in cash',
      created_at: '2026-11-23T10:00:00.000Z', reviewed_at: '2026-11-23T11:00:00.000Z' };
    assert.deepEqual(open([first, cash(2, 12050), again]), []);
    assert.deepEqual(open([first, cash(2, 12050), { ...again, reference: 'omt 033 3333' }]), [], 'typed another way');
    assert.deepEqual(open([first, cash(2, 12050), { ...again, reference: 'OMT 0333334' }]), [again.id], 'another number: another receipt');
    assert.deepEqual(open([first, cash(2, 12050), { ...again, method: 'whish' }]), [again.id], 'another method: another receipt');
    // with no number, a short one, or no copy dated the day it was sent, nothing says it is the same receipt: asked for
    assert.deepEqual(open([{ ...first, reference: '' }, cash(2, 12050), { ...again, reference: '' }]), [again.id]);
    assert.deepEqual(open([{ ...first, reference: 'OMT-3' }, cash(2, 12050), { ...again, reference: 'OMT-3' }]), [again.id]);
    assert.deepEqual(open([first, cash(2, 12050), { ...again, paid_on: '2026-11-21' }]), [again.id]);
    // the day it was sent is the day in Beirut: sent at 01:30 on 23 November there (23:30 UTC the day before), dated 23 November
    assert.deepEqual(open([first, cash(2, 12050), { ...again, created_at: '2026-11-22T23:30:00.000Z' }]), []);
    // both copies rejected together, and the number noted on the payment you recorded: one sum of money, answered by it
    const a = payment(27, 1, { status: 'rejected', review_note: 'Already recorded', reference: 'OMT 0555555',
      created_at: '2026-11-20T10:00:00.000Z', reviewed_at: '2026-11-24T09:00:00.000Z' });
    const b = { ...a, id: payment(28, 1).id, paid_on: '2026-11-23', created_at: '2026-11-23T10:00:00.000Z', reviewed_at: '2026-11-24T09:05:00.000Z' };
    const p5 = recordedPayment(29, 1, { method: 'omt', amount_cents: 12050, reference: 'OMT 0555555', paid_on: '2026-11-18',
      created_at: '2026-11-22T09:00:00.000Z' });
    assert.deepEqual(open([a, b, p5]), []);
    assert.deepEqual(open([a, b]), [a.id, b.id]);
  });

  test('a copy is matched by the date of any copy of the receipt, and a copy of a copy is that receipt (sixth review, R6-2)', () => {
    // you recorded the Whish money as "other", dated the day it was paid; the club then sent its receipt twice, the second
    // time dated the day it sent it; both rejected as already recorded
    const first = payment(32, 1, { status: 'rejected', review_note: 'Already recorded', method: 'whish', reference: 'Whish 0777777',
      created_at: '2026-11-20T10:00:00.000Z', reviewed_at: '2026-11-24T09:00:00.000Z' });
    const again = { ...first, id: payment(33, 1).id, paid_on: '2026-11-23', created_at: '2026-11-23T10:00:00.000Z',
      reviewed_at: '2026-11-24T09:05:00.000Z' };
    const other = recordedPayment(34, 1, { method: 'other', amount_cents: 12050, reference: 'Whish', paid_on: '2026-11-18',
      created_at: '2026-11-19T08:00:00.000Z' });
    assert.deepEqual(open([first, again, other]), []);
    assert.deepEqual(open([again, first, other]), []);
    assert.deepEqual(open([first, again, { ...other, paid_on: '2026-11-17' }]), [first.id, again.id], 'another method and another date');
    // the first copy dated the day it was sent, the second one with the day it was paid: the date of the second one counts
    const today1 = { ...first, paid_on: '2026-11-20' };
    assert.deepEqual(open([today1, { ...again, paid_on: '2026-11-18' }, other]), []);
    // sent three times: dated 18/11 (sent 20/11), the day it was sent (22/11), then 25/11 (sent 26/11); the first and the
    // last are copies of the middle one, so one receipt whatever the order of the list; the cash recorded on 21/11 is that money
    const c1 = payment(42, 1, { status: 'rejected', review_note: 'OMT not received', reference: 'OMT 0999999',
      created_at: '2026-11-20T10:00:00.000Z', reviewed_at: '2026-11-21T09:00:00.000Z' });
    const c2 = { ...c1, id: payment(43, 1).id, paid_on: '2026-11-22', created_at: '2026-11-22T10:00:00.000Z', reviewed_at: '2026-11-23T09:00:00.000Z' };
    const c3 = { ...c1, id: payment(44, 1).id, paid_on: '2026-11-25', created_at: '2026-11-26T10:00:00.000Z', reviewed_at: '2026-11-26T11:00:00.000Z' };
    const paid = recordedPayment(45, 1, { amount_cents: 12050, paid_on: '2026-11-21', created_at: '2026-11-21T12:00:00.000Z' });
    for (const order of [[c1, c2, c3, paid], [c2, c1, c3, paid], [c3, c1, paid, c2]]) assert.deepEqual(open(order), []);
    assert.deepEqual(open([c2, c1, c3]), [c3.id], 'asked once: the last copy');
  });

  test('money recorded after the receipts were sent goes to the receipt of its method first, then of its date, else to the oldest one', () => {
    // an OMT receipt and a Whish receipt of the same amount, both rejected; you then received and recorded the Whish money
    const omt = payment(50, 1, { status: 'rejected', review_note: 'OMT not received', reference: 'OMT 0123456',
      created_at: '2026-11-20T10:00:00.000Z', reviewed_at: '2026-11-21T11:05:00.000Z' });
    const whish = payment(51, 1, { status: 'rejected', review_note: 'Blurred photo', method: 'whish', reference: 'Whish 0654321',
      paid_on: '2026-11-21', created_at: '2026-11-21T10:00:00.000Z', reviewed_at: '2026-11-21T11:00:00.000Z' });
    const got = (method: Payment['method'], paid_on = '2026-11-22') => recordedPayment(52, 1, { method, amount_cents: 12050,
      reference: '', paid_on, created_at: '2026-11-22T09:00:00.000Z' });
    assert.deepEqual(open([omt, whish, got('whish')]), [omt.id], 'the Whish money: the Whish receipt');
    assert.deepEqual(open([omt, whish, got('omt')]), [whish.id], 'the OMT money: the OMT receipt');
    // cash on the date of the newer receipt: that receipt (ninth review, R9-2); on another date, the oldest receipt
    assert.deepEqual(open([omt, whish, got('cash', '2026-11-21')]), [omt.id]);
    assert.deepEqual(open([omt, whish, got('cash')]), [whish.id]);
  });

  test('small figures of a note are not a transfer number; the same number next to other figures is that number (seventh review, R7-1)', () => {
    // an OMT receipt rejected for its photo; you then received the OMT money and recorded it, with its number in the note
    const sent = payment(53, 1, { status: 'rejected', review_note: 'Blurred photo', reference: 'MakeX 2026, team 3',
      created_at: '2026-11-20T10:00:00.000Z', reviewed_at: '2026-11-21T09:00:00.000Z' });
    const got = recordedPayment(54, 1, { method: 'omt', amount_cents: 12050, reference: 'OMT 0123456', paid_on: '2026-11-18',
      created_at: '2026-11-22T09:00:00.000Z' });
    assert.deepEqual(open([sent, got]), []);
    for (const [theirs, mine] of [['OMT 0123456', 'MakeX 2026 fees, 2 teams'], ['OMT 0123456', 'OMT received on 22 November 2026'],
      ['OMT 0123456 (2 students)', 'OMT 0123456, USD 120'], ['OMT 0123456 2 students', 'OMT 0123456 at 10:30']]) {
      assert.deepEqual(open([{ ...sent, reference: theirs }, { ...got, reference: mine }]), [], `${theirs} / ${mine}`);
    }
    // another number in the note, paid before the receipt was sent: another transfer, still asked for
    assert.deepEqual(open([{ ...sent, reference: 'OMT 0123456 (2 students)' }, { ...got, reference: 'OMT 0654321, USD 120' }]), [sent.id]);
    // the warnings: the bank took its fees, and the number is in both notes with other figures
    const trx = payment(55, 1, { method: 'bank_transfer', reference: 'TRX 0123456 for 2 teams' });
    const bank = recordedPayment(56, 1, { method: 'bank_transfer', amount_cents: 11800, reference: 'TRX 0123456, USD 118', paid_on: '2026-11-20' });
    assert.deepEqual(paymentLookalikes(trx, [trx, bank]).map((l) => l.kind), ['same_reference']);
  });

  test('a payment recorded before two receipts of its amount is a copy of the one of its method (seventh review, R7-2)', () => {
    // Whish money recorded at 08:00; at 10:00 an OMT receipt of that amount (blurred photo), at 10:05 the Whish receipt (a copy)
    const whishMoney = recordedPayment(57, 1, { method: 'whish', amount_cents: 12050, reference: 'Whish received', paid_on: '2026-11-20',
      created_at: '2026-11-20T08:00:00.000Z' });
    const omt = payment(58, 1, { status: 'rejected', review_note: 'Blurred photo', reference: '', paid_on: '2026-11-20',
      created_at: '2026-11-20T10:00:00.000Z', reviewed_at: '2026-11-20T11:00:00.000Z' });
    const whish = payment(59, 1, { status: 'rejected', review_note: 'Already recorded', method: 'whish', reference: '',
      paid_on: '2026-11-20', created_at: '2026-11-20T10:05:00.000Z', reviewed_at: '2026-11-20T11:05:00.000Z' });
    assert.deepEqual(open([whishMoney, omt, whish]), [omt.id]);
    assert.deepEqual(open([whishMoney, { ...whish, created_at: '2026-11-20T09:55:00.000Z' }, omt]), [omt.id], 'whatever the order they were sent');
  });

  test('each receipt finds its own payment, whatever the order they were sent or recorded (eighth review, R8-1)', () => {
    // cash recorded for the 18th (the window starts on Cash), Whish for the 19th; then a Whish receipt for each, rejected
    const q18 = recordedPayment(60, 1, { amount_cents: 12050, reference: '', paid_on: '2026-11-18', created_at: '2026-11-18T15:00:00.000Z' });
    const q19 = recordedPayment(61, 1, { method: 'whish', amount_cents: 12050, reference: '', paid_on: '2026-11-19',
      created_at: '2026-11-19T15:00:00.000Z' });
    const r18 = payment(62, 1, { status: 'rejected', review_note: 'Already recorded', method: 'whish', reference: '', amount_cents: 12050,
      paid_on: '2026-11-18', created_at: '2026-11-20T10:00:00.000Z', reviewed_at: '2026-11-20T12:00:00.000Z' });
    const r19 = { ...r18, id: payment(63, 1).id, paid_on: '2026-11-19', created_at: '2026-11-20T10:05:00.000Z' };
    assert.deepEqual(open([q18, q19, r18, r19]), []);
    assert.deepEqual(open([q18, q19, { ...r18, created_at: '2026-11-20T10:06:00.000Z' }, r19]), [], 'the receipt of the 19th sent first');
    // both recorded as Whish, and the club chose OMT on the receipt of the 18th: in either order of recording
    const w18 = { ...q18, method: 'whish' as const };
    const o18 = { ...r18, method: 'omt' as const };
    assert.deepEqual(open([w18, q19, o18, r19]), []);
    assert.deepEqual(open([{ ...w18, created_at: '2026-11-19T16:00:00.000Z' }, q19, o18, r19]), [], 'the 18th recorded after the 19th');
    // two payments recorded on the 19th, Whish and cash; Whish receipts of the 17th and of the 19th
    const c19 = recordedPayment(64, 1, { amount_cents: 12050, reference: '', paid_on: '2026-11-19', created_at: '2026-11-19T15:30:00.000Z' });
    const r17 = { ...r18, id: payment(65, 1).id, paid_on: '2026-11-17' };
    assert.deepEqual(open([q19, c19, r17, r19]), []);
    // that money paid another way: Whish receipts sent on the 1st and the 3rd; cash recorded on the 2nd, Whish on the 4th
    const s1 = payment(66, 1, { status: 'rejected', review_note: 'Blurred photo', method: 'whish', reference: '', amount_cents: 12050,
      paid_on: '2026-11-01', created_at: '2026-11-01T10:00:00.000Z', reviewed_at: '2026-11-05T10:00:00.000Z' });
    const s3 = { ...s1, id: payment(67, 1).id, paid_on: '2026-11-03', created_at: '2026-11-03T10:00:00.000Z' };
    const cash2 = recordedPayment(68, 1, { amount_cents: 12050, reference: '', paid_on: '2026-11-02', created_at: '2026-11-02T10:00:00.000Z' });
    const whish4 = recordedPayment(69, 1, { method: 'whish', amount_cents: 12050, reference: '', paid_on: '2026-11-04',
      created_at: '2026-11-04T10:00:00.000Z' });
    assert.deepEqual(open([s1, s3, cash2, whish4]), []);
    assert.deepEqual(open([s1, s3, whish4]), [s3.id], 'one payment answers one receipt: the oldest one');
    // still one receipt each: three receipts for two payments leave one asked for
    assert.equal(open([q18, q19, r17, r18, r19]).length, 1);
    // when one has to stay asked for, the payment answers the receipt of its method and date, then of its method, then of
    // its date, whichever was sent first
    assert.deepEqual(open([q19, r18, r19]), [r18.id], 'the payment of the 19th answers the receipt of the 19th');
    const omt18 = { ...r18, method: 'omt' as const };
    const whish20 = { ...r19, paid_on: '2026-11-20' };
    assert.deepEqual(open([w18, omt18, whish20]), [omt18.id], 'a receipt of its method before one of its date');
  });

  test('a payment goes to the receipt it fits most closely, recorded before or after it; as many as possible (ninth review)', () => {
    const rejectedAt = '2026-11-22T18:00:00.000Z';
    const receipt = (n: number, method: Payment['method'], paid_on: string, created_at: string, review_note: string, reference = '') =>
      payment(n, 1, { status: 'rejected', review_note, method, reference, amount_cents: 12050, paid_on, created_at, reviewed_at: rejectedAt });
    const got = (n: number, method: Payment['method'], paid_on: string, created_at: string, reference = '') =>
      recordedPayment(n, 1, { method, amount_cents: 12050, reference, paid_on, created_at });
    // R9-1: three teams. Team 1's cash recorded on 20 November, then its receipt (a copy); team 2's OMT receipt of the 20th;
    // team 3's cash receipt of the 22nd; all rejected. Then team 3's cash is recorded: team 2's OMT money is the one missing.
    const cash20 = got(70, 'cash', '2026-11-20', '2026-11-20T12:00:00.000Z');
    const team1 = receipt(71, 'cash', '2026-11-20', '2026-11-21T10:00:00.000Z', 'Already recorded');
    const team2 = receipt(72, 'omt', '2026-11-20', '2026-11-21T11:00:00.000Z', 'OMT not received');
    const team3 = receipt(73, 'cash', '2026-11-22', '2026-11-22T10:00:00.000Z', 'Blurred photo');
    const cash23 = got(74, 'cash', '2026-11-23', '2026-11-23T09:00:00.000Z');
    assert.deepEqual(open([cash20, team1, team2, team3]), [team2.id, team3.id]);
    assert.deepEqual(open([cash20, team1, team2, team3, cash23]), [team2.id], 'the OMT receipt is still asked for');
    assert.deepEqual(open([cash20, team1, { ...team2, created_at: '2026-11-20T15:00:00.000Z' }, team3, cash23]), [team2.id], 'sent earlier');
    // what the club sees (three students at USD 120.50): the OMT receipt is asked for again, with its note
    const data = schoolDashboard({ cats: categories({ 'fire-fighter-8-9': 12050 }), students: [1, 2, 3].map((n) => student(n, 1, 'fire-fighter-8-9')),
      payments: [cash20, team1, team2, team3, cash23] });
    const shown = textOf(render(h(OverviewTab, { data, onAddFirst: noop, onShowPayments: noop })));
    assert.ok(shown.includes('Your payment receipt was rejected: "OMT not received".'), shown);
    // R9-2: two OMT receipts, of the 15th and of the 21st, rejected; the OMT money of the 21st is then recorded
    const omt15 = receipt(75, 'omt', '2026-11-15', '2026-11-15T10:00:00.000Z', 'OMT not received yet');
    const omt21 = receipt(76, 'omt', '2026-11-21', '2026-11-21T10:00:00.000Z', 'OMT not received yet');
    assert.deepEqual(open([omt15, omt21, got(77, 'omt', '2026-11-21', '2026-11-22T09:00:00.000Z')]), [omt15.id], 'its method and date');
    assert.deepEqual(open([omt15, omt21, got(77, 'omt', '2026-11-22', '2026-11-22T09:00:00.000Z')]), [omt21.id], 'else the oldest');
    // a cash receipt of the 19th; cash recorded on the 20th; then an OMT receipt dated the 20th: the cash is the cash receipt's
    const cashReceipt = receipt(78, 'cash', '2026-11-19', '2026-11-19T10:00:00.000Z', 'Cash not received yet');
    const omtOf20 = receipt(79, 'omt', '2026-11-20', '2026-11-20T14:00:00.000Z', 'Blurred photo');
    assert.deepEqual(open([cashReceipt, got(80, 'cash', '2026-11-20', '2026-11-20T12:00:00.000Z'), omtOf20]), [omtOf20.id],
      'its method before the date of a copy');
    // R9-3: a note with the Whish number answers that receipt, and the bank money the bank receipt: the cash receipt is left
    const whishNo = receipt(81, 'whish', '2026-11-13', '2026-11-17T09:24:00.000Z', 'Blurred photo', 'Whish 0780071');
    const bank18 = receipt(82, 'bank_transfer', '2026-11-18', '2026-11-18T08:25:00.000Z', 'Not received');
    const cash14 = receipt(83, 'cash', '2026-11-14', '2026-11-14T16:43:00.000Z', 'Blurred photo');
    assert.deepEqual(open([whishNo, bank18, cash14, got(84, 'cash', '2026-11-17', '2026-11-17T14:38:00.000Z', 'Whish 0780071'),
      got(85, 'bank_transfer', '2026-11-22', '2026-11-22T09:00:00.000Z')]), [cash14.id]);
    // three receipts, three payments that can answer them all only one way
    const w6 = receipt(86, 'whish', '2026-11-06', '2026-11-07T10:00:00.000Z', 'Blurred photo');
    const w11 = receipt(87, 'whish', '2026-11-11', '2026-11-11T16:46:00.000Z', 'Blurred photo', 'Whish 0502414');
    const trx = receipt(88, 'bank_transfer', '2026-11-11', '2026-11-11T14:11:00.000Z', 'Blurred photo', 'TRX 11988248');
    const three = [w6, w11, trx, got(89, 'whish', '2026-11-06', '2026-11-16T09:00:00.000Z', 'Whish 0249418'),
      got(90, 'whish', '2026-11-14', '2026-11-14T09:00:00.000Z'), got(91, 'cash', '2026-11-11', '2026-11-11T13:11:00.000Z')];
    assert.deepEqual(open(three.map((x) => ({ ...x, reviewed_at: x.receipt_type === null ? x.reviewed_at : '2026-11-12T10:00:00.000Z' }))), []);
    // the older payments answer first, so that newer ones are left for a receipt that they reach together: USD 50 in
    // cash rejected on the 1st, USD 100 by OMT rejected on the 5th; then USD 50 in cash recorded on the 2nd, 6th and 7th
    const fifty = receipt(92, 'cash', '2026-11-01', '2026-11-01T10:00:00.000Z', 'Blurred photo');
    const hundred = receipt(93, 'omt', '2026-11-05', '2026-11-05T10:00:00.000Z', 'OMT not received');
    const cashOn = (n: number, d: string) => got(n, 'cash', `2026-11-${d}`, `2026-11-${d}T10:00:00.000Z`);
    const both = [{ ...fifty, amount_cents: 5000 }, { ...hundred, amount_cents: 10000 }, { ...cashOn(94, '02'), amount_cents: 5000 },
      { ...cashOn(95, '06'), amount_cents: 5000 }, { ...cashOn(96, '07'), amount_cents: 5000 }];
    assert.deepEqual(open(both), [], 'the cash of the 2nd answers USD 50; the 6th and 7th add up to USD 100');
  });

  test('as closely: the copy of a payment before money paid another way, then the older receipt; each rule of the order checked (tenth review)', () => {
    const receipt = (n: number, method: Payment['method'], paid_on: string, created_at: string, reviewed_at: string, review_note: string,
      reference = '') => payment(n, 1, { status: 'rejected', review_note, method, reference, amount_cents: 12050, paid_on, created_at, reviewed_at });
    const got = (n: number, method: Payment['method'], paid_on: string, created_at: string, reference = '') =>
      recordedPayment(n, 1, { method, amount_cents: 12050, reference, paid_on, created_at });
    // R10-1: team 1 sends a cash receipt; team 2's cash is then recorded, and team 2 still sends a photo of that cash; the
    // organiser rejects both ("Blurred photo", "Already recorded"). Both fit the cash by its method: the photo, sent after
    // the cash was recorded, is the copy of it, so team 1's receipt is still asked for (the same data could be the other
    // way round, team 1's cash recorded and team 2's never paid: a receipt sent after the money was recorded is most often
    // a copy of it).
    const at23 = '2026-11-23T09:00:00.000Z';
    const team1 = receipt(100, 'cash', '2026-11-20', '2026-11-20T10:00:00.000Z', at23, 'Blurred photo');
    const team2 = receipt(102, 'cash', '2026-11-22', '2026-11-22T10:00:00.000Z', at23, 'Already recorded: paid in cash');
    assert.deepEqual(open([team1, got(101, 'cash', '2026-11-21', '2026-11-21T12:00:00.000Z'), team2]), [team1.id], 'by its method');
    // the same on one day: both fit by its method and date
    const at22 = '2026-11-22T18:00:00.000Z';
    const falcons = receipt(103, 'cash', '2026-11-21', '2026-11-21T09:00:00.000Z', at22, 'Blurred photo', 'Team Falcons');
    const comets = receipt(105, 'cash', '2026-11-21', '2026-11-21T15:00:00.000Z', at22, 'Already recorded: paid in cash', 'Team Comets');
    const sameDay = [falcons, got(104, 'cash', '2026-11-21', '2026-11-21T12:00:00.000Z'), comets];
    assert.deepEqual(open(sameDay), [falcons.id], 'by its method and date');
    // what the club sees (three students at USD 120.50): the receipt whose money was not recorded, with its note
    const data = schoolDashboard({ cats: categories({ 'fire-fighter-8-9': 12050 }), students: [1, 2, 3].map((n) => student(n, 1, 'fire-fighter-8-9')),
      payments: sameDay });
    const shown = textOf(render(h(OverviewTab, { data, onAddFirst: noop, onShowPayments: noop })));
    assert.ok(shown.includes('Your payment receipt was rejected: "Blurred photo".'), shown);
    // as closely, and neither is a copy: the older receipt (cash receipts of the 1st, 2nd and 3rd; cash of the 3rd
    // recorded on the 6th and the 7th: the receipt of its date, then the oldest)
    const at5 = '2026-11-05T18:00:00.000Z';
    const a = receipt(106, 'cash', '2026-11-01', '2026-11-01T10:00:00.000Z', at5, 'Not received');
    const b = receipt(107, 'cash', '2026-11-02', '2026-11-03T10:00:00.000Z', at5, 'Not received');
    const c = receipt(108, 'cash', '2026-11-03', '2026-11-05T10:00:00.000Z', at5, 'Not received');
    assert.deepEqual(open([a, b, c, got(109, 'cash', '2026-11-03', '2026-11-06T10:00:00.000Z'),
      got(110, 'cash', '2026-11-03', '2026-11-07T10:00:00.000Z')]), [b.id], 'the oldest of the two left');
    // the older receipt also when the payments are copies of a third one (cash receipts of the 3rd and 9th, an OMT receipt
    // of the 15th; OMT money of the 11th and 13th, recorded before it was sent)
    const c3 = receipt(114, 'cash', '2026-11-03', '2026-11-03T10:00:00.000Z', at22, 'Not received');
    const c9 = receipt(115, 'cash', '2026-11-09', '2026-11-09T10:00:00.000Z', at22, 'Not received');
    const o15 = receipt(116, 'omt', '2026-11-15', '2026-11-15T10:00:00.000Z', at22, 'Not received');
    assert.deepEqual(open([c3, c9, o15, got(117, 'omt', '2026-11-11', '2026-11-11T12:00:00.000Z'),
      got(118, 'omt', '2026-11-13', '2026-11-13T12:00:00.000Z')]), [c9.id]);
    // the number before its method and date: two OMT receipts of the 20th, one with the number noted on the payment
    const at20 = '2026-11-20T18:00:00.000Z';
    const plain = receipt(111, 'omt', '2026-11-20', '2026-11-20T10:00:00.000Z', at20, 'OMT not received');
    const numbered = receipt(112, 'omt', '2026-11-20', '2026-11-20T11:00:00.000Z', at20, 'OMT not received', 'OMT 0123456');
    assert.deepEqual(open([plain, numbered, got(113, 'omt', '2026-11-20', '2026-11-21T09:00:00.000Z', 'OMT 0123456')]), [plain.id]);
    // one fit of 3 and one of 5 before two of 4: USD 50 in cash (the 1st), by bank (dated the 2nd, sent the 3rd) and by OMT
    // (dated the 4th, sent the 6th); OMT money of the 2nd recorded on the 2nd, Whish money of the 4th on the 4th
    const at6 = '2026-11-06T18:00:00.000Z';
    const fifty = (x: Payment) => ({ ...x, amount_cents: 5000 });
    const cash1 = fifty(receipt(119, 'cash', '2026-11-01', '2026-11-01T10:00:00.000Z', at6, 'Not received'));
    const bank2 = fifty(receipt(120, 'bank_transfer', '2026-11-02', '2026-11-03T10:00:00.000Z', at6, 'Not received'));
    const omt4 = fifty(receipt(121, 'omt', '2026-11-04', '2026-11-06T10:00:00.000Z', at6, 'Not received'));
    assert.deepEqual(open([cash1, bank2, omt4, fifty(got(122, 'omt', '2026-11-02', '2026-11-02T10:00:00.000Z')),
      fifty(got(123, 'whish', '2026-11-04', '2026-11-04T10:00:00.000Z'))]), [bank2.id]);
    // the closer payment before the older one: a cash receipt of USD 120.50 (the 1st) and a Whish receipt of USD 50 (the
    // 6th); OMT money of USD 120.50 recorded on the 4th, cash of USD 120.50 on the 8th. The cash answers the cash receipt;
    // the OMT money, recorded before the Whish receipt was sent, is not its money: the Whish receipt is still asked for
    const cashFirst = receipt(124, 'cash', '2026-11-01', '2026-11-01T10:00:00.000Z', at22, 'Not received');
    const whish50 = { ...receipt(125, 'whish', '2026-11-06', '2026-11-06T11:00:00.000Z', at22, 'Not received'), amount_cents: 5000 };
    assert.deepEqual(open([cashFirst, whish50, got(126, 'omt', '2026-11-03', '2026-11-04T11:00:00.000Z'),
      got(127, 'cash', '2026-11-07', '2026-11-08T14:00:00.000Z')]), [whish50.id]);
  });

  test('a copy is of the amount of the payment, recorded before the receipt was LAST sent (eleventh review, R11-1 and R11-2)', () => {
    const receipt = (n: number, method: Payment['method'], paid_on: string, created_at: string, reviewed_at: string, review_note: string,
      reference = '') => payment(n, 1, { status: 'rejected', review_note, method, reference, amount_cents: 12050, paid_on, created_at, reviewed_at });
    const got = (n: number, method: Payment['method'], paid_on: string, created_at: string, reference = '') =>
      recordedPayment(n, 1, { method, amount_cents: 12050, reference, paid_on, created_at });
    // R11-1: a Whish receipt of USD 241 (sent the 21st) rejected as already recorded: its money, USD 241 noted with its
    // number, was recorded on the 22nd. A receipt of USD 120.50 with the same number, sent the 23rd, is rejected as not
    // received. The payment fits both by the number; it is a copy of neither (not after the first was sent; not of the
    // amount of the second): it answers the older one, of its amount, and the USD 120.50 is still asked for
    const at25 = '2026-11-25T09:00:00.000Z';
    const two = { ...receipt(132, 'whish', '2026-11-21', '2026-11-21T10:00:00.000Z', at25, 'Already recorded: Whish received', 'Whish 70123456'),
      amount_cents: 24100 };
    const third = receipt(134, 'whish', '2026-11-23', '2026-11-23T10:00:00.000Z', at25, 'Not received yet', 'Whish 70123456');
    const whish = { ...got(133, 'whish', '2026-11-21', '2026-11-22T12:00:00.000Z', 'Whish from 70 123 456'), amount_cents: 24100 };
    assert.deepEqual(open([two, whish, third]), [third.id]);
    // R11-2: two OMT receipts of the 21st; the money recorded on the 22nd; the second receipt, with a number, sent again on
    // the 23rd. Both fit by method and date; the second was last sent after the money was recorded: a copy of it, so
    // the first is still asked for
    const at24 = '2026-11-24T09:00:00.000Z';
    const first = receipt(128, 'omt', '2026-11-21', '2026-11-21T09:00:00.000Z', at24, 'OMT not received');
    const second = receipt(129, 'omt', '2026-11-21', '2026-11-21T10:00:00.000Z', at24, 'Already recorded', 'OMT 0123456');
    const sentAgain = receipt(131, 'omt', '2026-11-21', '2026-11-23T10:00:00.000Z', at24, 'Already recorded', 'OMT 0123456');
    assert.deepEqual(open([first, second, got(130, 'omt', '2026-11-21', '2026-11-22T12:00:00.000Z', 'OMT received'), sentAgain]), [first.id]);
  });

  test('between receipts that hold the number of a payment, the one of its amount first, whenever they were sent (twelfth review)', () => {
    const receipt = (n: number, method: Payment['method'], paid_on: string, created_at: string, review_note: string, reference = '') =>
      payment(n, 1, { status: 'rejected', review_note, method, reference, amount_cents: 12050, paid_on, created_at,
        reviewed_at: '2026-11-25T09:00:00.000Z' });
    const got = (n: number, method: Payment['method'], paid_on: string, created_at: string, reference = '') =>
      recordedPayment(n, 1, { method, amount_cents: 12050, reference, paid_on, created_at });
    // R12-1: the eleventh-review flow with the receipts sent in the other order. A club sends two Whish transfers from one
    // number: a receipt of USD 120.50 (the 20th), then one of USD 241 (the 21st); the USD 241 arrives and is recorded with
    // that number (the 22nd). Neither receipt is a copy of it (both were sent before): the USD 241 one is answered, and the
    // USD 120.50 one, whose money never came, is still asked for
    const first = receipt(135, 'whish', '2026-11-20', '2026-11-20T10:00:00.000Z', 'Not received yet', 'Whish 70123456');
    const second = { ...receipt(136, 'whish', '2026-11-21', '2026-11-21T10:00:00.000Z', 'Already recorded: Whish received', 'Whish 70123456'),
      amount_cents: 24100 };
    const money = { ...got(137, 'whish', '2026-11-21', '2026-11-22T12:00:00.000Z', 'Whish from 70 123 456'), amount_cents: 24100 };
    assert.deepEqual(open([first, second, money]), [first.id]);
    // R12-2: USD 120.50 recorded with the window's defaults (cash, the day it is recorded) and the sender's number; the club
    // still sends its Whish receipt of USD 120.50 the next day (rejected as already recorded): not a copy (another method
    // and date), but of its amount, so the earlier USD 20 receipt with that number is still asked for
    const twenty = { ...receipt(138, 'whish', '2026-11-17', '2026-11-17T10:00:00.000Z', 'Not received yet', 'Whish 70123456'), amount_cents: 2000 };
    const cash = got(139, 'cash', '2026-11-19', '2026-11-19T12:00:00.000Z', 'Whish from 70 123 456');
    const sentAfter = receipt(140, 'whish', '2026-11-20', '2026-11-20T10:00:00.000Z', 'Already recorded: Whish received', 'Whish 70123456');
    assert.deepEqual(open([twenty, cash, sentAfter]), [twenty.id]);
    // what the club sees (two students at USD 120.50): the USD 20 receipt, with its note
    const data = schoolDashboard({ cats: categories({ 'fire-fighter-8-9': 12050 }), students: [1, 2].map((n) => student(n, 1, 'fire-fighter-8-9')),
      payments: [twenty, cash, sentAfter] });
    const shown = textOf(render(h(OverviewTab, { data, onAddFirst: noop, onShowPayments: noop })));
    assert.ok(shown.includes('Your payment receipt was rejected: "Not received yet".'), shown);
    assert.equal(shown.includes('Already recorded'), false, shown);
    // the number and the amount before a closer fit of another payment: USD 120.50 noted with the bank account of a USD
    // 120.50 bank receipt and of a USD 241 one; cash of USD 120.50 recorded later, dated as the first bank receipt. The noted
    // payment answers the bank receipt of its amount, the cash the OMT receipt: the USD 241 one is asked for
    const bank = receipt(141, 'bank_transfer', '2026-11-07', '2026-11-07T10:00:00.000Z', 'Not received yet', 'Acct 0012345678');
    const omt = receipt(142, 'omt', '2026-11-09', '2026-11-09T10:00:00.000Z', 'Not received yet', 'OMT 04612856');
    const bank241 = { ...receipt(143, 'bank_transfer', '2026-11-10', '2026-11-10T10:00:00.000Z', 'Not received yet', 'Acct 0012345678'),
      amount_cents: 24100 };
    assert.deepEqual(open([bank, omt, bank241, got(144, 'cash', '2026-11-05', '2026-11-08T10:00:00.000Z', 'Acct from 0012345678'),
      got(145, 'cash', '2026-11-07', '2026-11-12T10:00:00.000Z', 'Received')]), [bank241.id]);
    // or by its method only (thirteenth review, C13-1): the later money by bank, dated the 8th (the date of neither bank
    // receipt). Still the bank receipt of its amount for the noted payment, the later money for the OMT receipt
    assert.deepEqual(open([bank, omt, bank241, got(156, 'bank_transfer', '2026-11-05', '2026-11-08T10:00:00.000Z', 'Acct from 0012345678'),
      got(157, 'bank_transfer', '2026-11-08', '2026-11-12T10:00:00.000Z', 'Received')]), [bank241.id]);
    // of neither amount: not a copy of either (a copy is of its amount), so the older receipt
    const w120 = receipt(146, 'whish', '2026-11-21', '2026-11-21T10:00:00.000Z', 'Not received yet', 'Whish 70123456');
    const w50 = { ...receipt(147, 'whish', '2026-11-23', '2026-11-23T10:00:00.000Z', 'Not received yet', 'Whish 70123456'), amount_cents: 5000 };
    const w241 = { ...got(148, 'whish', '2026-11-22', '2026-11-22T12:00:00.000Z', 'Whish from 70 123 456'), amount_cents: 24100 };
    assert.deepEqual(open([w120, w50, w241]), [w50.id]);
    // its number still goes first, whatever the amount: USD 120.50 noted with the number of a USD 241 OMT receipt answers it
    // before a USD 120.50 OMT receipt of its method and date
    const numbered = { ...receipt(149, 'omt', '2026-11-20', '2026-11-20T10:00:00.000Z', 'OMT not received', 'OMT 0123456'), amount_cents: 24100 };
    const plain = receipt(150, 'omt', '2026-11-20', '2026-11-20T11:00:00.000Z', 'OMT not received');
    assert.deepEqual(open([numbered, plain, got(151, 'omt', '2026-11-20', '2026-11-21T09:00:00.000Z', 'OMT 0123456')]), [plain.id]);
    // but as many receipts as possible first: a USD 120.50 OMT receipt with a number (the 2nd), USD 120.50 by OMT recorded
    // the 3rd, a USD 50 cash receipt (the 4th), then USD 50 noted with the OMT receipt's number (the 5th). The USD 50
    // answers the cash receipt and the OMT money the OMT receipt: neither is asked for (the USD 50 on the OMT receipt
    // would leave the cash receipt open, with no money recorded after it)
    const omt120 = receipt(152, 'omt', '2026-11-02', '2026-11-02T10:00:00.000Z', 'Not received yet', 'OMT 0123456');
    const cash50 = { ...receipt(153, 'cash', '2026-11-04', '2026-11-04T10:00:00.000Z', 'Not received yet'), amount_cents: 5000 };
    assert.deepEqual(open([omt120, got(154, 'omt', '2026-11-03', '2026-11-03T10:00:00.000Z', 'Received'), cash50,
      { ...got(155, 'omt', '2026-11-05', '2026-11-05T10:00:00.000Z', 'OMT 0123456'), amount_cents: 5000 }]), []);
  });

  test('a receipt typed with another amount than its money: the outcomes accepted, and the advice of the README (thirteenth and fourteenth reviews, L13-1, D14-1)', () => {
    const receipt = (n: number, method: Payment['method'], paid_on: string, review_note: string, reference = '', amount_cents = 12050) =>
      payment(n, 1, { status: 'rejected', review_note, method, reference, amount_cents, paid_on, created_at: `${paid_on}T10:00:00.000Z`,
        reviewed_at: '2026-11-07T09:00:00.000Z' });
    const got = (n: number, paid_on: string, created_at: string, reference: string) =>
      recordedPayment(n, 1, { method: 'whish', amount_cents: 12050, reference, paid_on, created_at });
    const noted = 'Whish from 70 123 456';
    // V1, the trade-off of the amount (twelfth review): two fees of USD 120.50 sent by Whish from one number. The receipt of
    // the 3rd is typed USD 241 (the "Left to pay" figure); the Whish of the 5th never comes. The USD 120.50 of the 3rd is
    // recorded with that number, the first receipt rejected for its amount, the second as not received. By its amount, the
    // money answers the second receipt: the first is asked for, though its money was recorded. It looks like a real USD 241
    // that never came (R12-1), where this is right; so the README asks to reject a receipt typed with another amount than
    // its money asking for the right amount, rather than record that money
    const wrong = receipt(163, 'whish', '2026-11-03', 'Wrong amount: we received USD 120.50 on 3 Nov and recorded it', 'Whish 70123456', 24100);
    const never = receipt(164, 'whish', '2026-11-05', 'Not received yet', 'Whish 70123456');
    assert.deepEqual(open([wrong, never, got(165, '2026-11-03', '2026-11-06T12:00:00.000Z', noted)]), [wrong.id]);
    // sent in the other order (the receipt of USD 120.50 the 3rd, the typed one the 5th): the same
    const neverFirst = receipt(166, 'whish', '2026-11-03', 'Not received yet', 'Whish 70123456');
    const wrongAfter = receipt(167, 'whish', '2026-11-05', 'Wrong amount: we received USD 120.50 on 5 Nov and recorded it', 'Whish 70123456', 24100);
    assert.deepEqual(open([neverFirst, wrongAfter, got(168, '2026-11-05', '2026-11-06T12:00:00.000Z', noted)]), [wrongAfter.id]);
    // rejected asking for the right amount, its money not recorded (the README's advice): both receipts are asked for
    assert.deepEqual(open([wrong, never]).sort(), [wrong.id, never.id].sort());
    // D14-1: the same with another receipt of theirs from that number of neither amount, sent before the typed one (a USD 20
    // Whish of the 1st that never came): of another amount both, the older one is answered and the typed one is asked for.
    // Sent after it (the 5th), the USD 20 one is asked for while that money is noted with the number. Recorded without it,
    // or with the window's date and no note, the money answers neither receipt by itself (of another amount both), and it
    // reaches the USD 20 one (money paid another way, recorded after it was sent): the typed one is asked for. So the README
    // no longer says which of their receipts the money may answer (fifteenth review, D15-1)
    const twenty = receipt(169, 'whish', '2026-11-01', 'Not received yet', 'Whish 70123456', 2000);
    const typed3 = receipt(170, 'whish', '2026-11-03', 'Wrong amount: we received USD 120.50 on 3 Nov and recorded it', 'Whish 70123456', 24100);
    const money3 = got(171, '2026-11-03', '2026-11-06T12:00:00.000Z', noted);
    assert.deepEqual(open([twenty, typed3, money3]), [typed3.id]);
    const twentyAfter = receipt(172, 'whish', '2026-11-05', 'Not received yet', 'Whish 70123456', 2000);
    assert.deepEqual(open([typed3, twentyAfter, money3]), [twentyAfter.id]);
    assert.deepEqual(open([typed3, twentyAfter, got(195, '2026-11-03', '2026-11-06T12:00:00.000Z', 'Whish received')]), [typed3.id]);
    assert.deepEqual(open([typed3, twentyAfter, got(196, '2026-11-06', '2026-11-06T12:00:00.000Z', '')]), [typed3.id]);
    // V2, three students at USD 120.50, reviewed on the 7th. A Whish receipt of the 3rd, not received yet: its money comes on
    // the 8th and is recorded with its method and date, without a number. A Whish receipt of the 5th, from the same number,
    // typed USD 241: its USD 120.50 is recorded with that number, and it is rejected for its amount. An OMT receipt of the
    // 6th, whose money never comes. The noted money answers the receipt of its amount (the 3rd), the later money the OMT
    // receipt (as money paid another way), and the typed receipt is asked for: accepted as V1 (fourteenth review, M14-1:
    // putting a fit of 2 before the amount lost more flows than it won)
    const first = receipt(158, 'whish', '2026-11-03', 'Not received yet', 'Whish 70123456');
    const typed = receipt(159, 'whish', '2026-11-05', 'Wrong amount: we received USD 120.50 on 5 Nov and recorded it', 'Whish 70123456', 24100);
    const omt = receipt(160, 'omt', '2026-11-06', 'OMT not received yet');
    const money5 = got(161, '2026-11-05', '2026-11-06T12:00:00.000Z', noted);
    assert.deepEqual(open([first, typed, omt, money5, got(162, '2026-11-03', '2026-11-08T12:00:00.000Z', 'Whish received')]), [typed.id]);
    // recorded as the README says, the later money noted with the sender's number too: the OMT receipt is asked for
    assert.deepEqual(open([first, typed, omt, money5, got(173, '2026-11-03', '2026-11-08T12:00:00.000Z', noted)]), [omt.id]);
    // or the typed receipt's money not recorded (the README's advice): the typed receipt and the OMT one are asked for
    assert.deepEqual(open([first, typed, omt, got(174, '2026-11-03', '2026-11-08T12:00:00.000Z', 'Whish received')]).sort(),
      [typed.id, omt.id].sort());
  });

  test('the amount before a fit of 2 of another payment; fits of 1 before fits of 2; the fewest fits of 5 before the most copies (fourteenth and fifteenth reviews, M14-1, M14-3, T15-1)', () => {
    const receipt = (n: number, method: Payment['method'], amount_cents: number, paid_on: string, created_at: string, reviewed_at: string,
      review_note: string, reference = '') =>
      payment(n, 1, { status: 'rejected', review_note, method, reference, amount_cents, paid_on, created_at, reviewed_at });
    const got = (n: number, method: Payment['method'], amount_cents: number, paid_on: string, created_at: string, reference: string) =>
      recordedPayment(n, 1, { method, amount_cents, reference, paid_on, created_at });
    // M14-1: two fees of USD 120.50 sent by bank on the 5th, one from the club's account (its receipt holds that number),
    // one from a parent's (a receipt with no number, sent the 7th with the date of that day); a USD 241 receipt from the
    // club's account (the 8th) whose money never comes. All rejected on the 9th as not received. On the 12th both USD 120.50
    // arrive and are recorded, dated the 5th: one noted with the club's account, one not. The noted money answers the
    // receipt of its amount, the other the receipt with no number (by its method): the USD 241 one is asked for. The money
    // that is not noted has the club's receipt's method and date (a fit of 2), but the amount goes first
    const at9 = '2026-11-09T09:00:00.000Z';
    const club = receipt(175, 'bank_transfer', 12050, '2026-11-05', '2026-11-05T10:00:00.000Z', at9, 'Not received yet', 'Acct 0012345678');
    const parent = receipt(176, 'bank_transfer', 12050, '2026-11-07', '2026-11-07T10:00:00.000Z', at9, 'Not received yet');
    const big = receipt(177, 'bank_transfer', 24100, '2026-11-08', '2026-11-08T10:00:00.000Z', at9, 'Not received yet', 'Acct 0012345678');
    assert.deepEqual(open([club, parent, big, got(178, 'bank_transfer', 12050, '2026-11-05', '2026-11-12T12:00:00.000Z', 'Acct from 0012345678'),
      got(179, 'bank_transfer', 12050, '2026-11-05', '2026-11-12T12:05:00.000Z', 'Received')]), [big.id]);
    // also when the parent's money is recorded first, noted with the parent's account, and the club then sends a receipt
    // for it (no number, dated the 8th), rejected as already recorded: the club still reads that the USD 241 one is not
    // received, never "Already recorded" (four students at USD 120.50)
    const club2 = receipt(180, 'bank_transfer', 12050, '2026-11-05', '2026-11-05T10:00:00.000Z', at9, 'Not received yet', 'Acct 0012345678');
    const big2 = receipt(181, 'bank_transfer', 24100, '2026-11-06', '2026-11-06T10:00:00.000Z', '2026-11-09T09:05:00.000Z', 'Not received yet',
      'Acct 0012345678');
    const parentMoney = got(182, 'bank_transfer', 12050, '2026-11-05', '2026-11-07T12:00:00.000Z', 'Acct from 0098765432');
    const parent2 = receipt(183, 'bank_transfer', 12050, '2026-11-08', '2026-11-08T10:00:00.000Z', '2026-11-09T09:10:00.000Z',
      'Already recorded: bank transfer of 5 Nov');
    const clubMoney = got(184, 'bank_transfer', 12050, '2026-11-05', '2026-11-10T12:00:00.000Z', 'Acct from 0012345678');
    const payments = [club2, big2, parentMoney, parent2, clubMoney];
    assert.deepEqual(open(payments), [big2.id]);
    const data = schoolDashboard({ cats: categories({ 'fire-fighter-8-9': 12050 }),
      students: [1, 2, 3, 4].map((n) => student(n, 1, 'fire-fighter-8-9')), payments });
    const shown = textOf(render(h(OverviewTab, { data, onAddFirst: noop, onShowPayments: noop })));
    assert.ok(shown.includes('Your payment receipt was rejected: "Not received yet".'), shown);
    assert.equal(shown.includes('Already recorded'), false, shown);
    // M14-3: the most fits of 1 before the most fits of 2. OMT receipts of USD 120.50, all rejected on the 12th: one with a
    // number, dated the 10th; one with no number, sent the 11th with the date of that day (a transfer of the 10th); one with
    // no number, dated and sent the 12th, whose money never comes. That afternoon the first one's money is recorded with
    // the window's date (the 12th) and its number, the second one's with its real date (the 10th). Both would fit by method
    // and date elsewhere (the first receipt, the last one); the number goes first: the noted money answers the first
    // receipt, and the money of the 10th, which fits the other two by its method only, the older one (sent the 11th): the
    // last receipt is asked for (fifteenth review, T15-2)
    const at12 = '2026-11-12T11:00:00.000Z';
    const withNumber = receipt(185, 'omt', 12050, '2026-11-10', '2026-11-10T10:00:00.000Z', at12, 'Not received yet', 'OMT 0123456');
    const sentNext = receipt(186, 'omt', 12050, '2026-11-11', '2026-11-11T10:00:00.000Z', at12, 'Not received yet');
    const sentToday = receipt(187, 'omt', 12050, '2026-11-12', '2026-11-12T10:00:00.000Z', at12, 'Not received yet');
    assert.deepEqual(open([withNumber, sentNext, sentToday, got(188, 'omt', 12050, '2026-11-12', '2026-11-12T14:00:00.000Z', 'OMT 0123456'),
      got(189, 'omt', 12050, '2026-11-10', '2026-11-12T14:05:00.000Z', 'Received')]), [sentToday.id]);
    // M14-3: the fewest fits of 5 before the most copies. USD 50 receipts, all rejected on the 25th: by bank (the 3rd, sent
    // the 4th), whose money never comes; by Whish (the 6th), whose money came in cash, recorded on the 8th and dated the 6th
    // (its date, not its method); in cash (dated the 10th, sent the 13th), its cash recorded that afternoon (its method).
    // Alone, the cash of the 8th answers the cash receipt (its method, and a copy of it); here the cash of the 13th would
    // then fit only the bank or Whish receipt, by neither method nor date (a fit of 5), so the cash of the 8th answers the
    // Whish receipt (its date) and the cash of the 13th the cash receipt: the bank receipt is asked for (fifteenth review,
    // T15-1)
    const at25 = '2026-11-25T09:00:00.000Z';
    const bank = receipt(190, 'bank_transfer', 5000, '2026-11-03', '2026-11-04T10:00:00.000Z', at25, 'Not received yet', 'Acct 04835731');
    const whish = receipt(191, 'whish', 5000, '2026-11-06', '2026-11-06T10:00:00.000Z', at25, 'Not received yet', 'Whish 70123456');
    const cashReceipt = receipt(192, 'cash', 5000, '2026-11-10', '2026-11-13T10:00:00.000Z', at25, 'Not received yet');
    const cash8 = got(193, 'cash', 5000, '2026-11-06', '2026-11-08T12:00:00.000Z', 'Received');
    assert.deepEqual(open([bank, whish, cashReceipt, cash8]).sort(), [bank.id, whish.id].sort());
    assert.deepEqual(open([bank, whish, cashReceipt, cash8, got(194, 'cash', 5000, '2026-11-13', '2026-11-13T14:00:00.000Z', 'Received')]),
      [bank.id]);
  });

  test('a receipt for money already recorded, typed with the amount of another payment of theirs: rejected asking for the right amount (seventeenth review, R17-1)', () => {
    // Four students at USD 120.50. The club pays USD 120.50 by Whish on the 4th and USD 241 (two students) on the 7th, both
    // from one number; you record both on the 7th, noted with it. On the 8th the club sends a receipt for each anyway, with
    // no number: USD 241 dated the 7th, and one dated the 4th typed USD 241 (the amount of its other payment). The window
    // names the USD 241 payment next to both, and nothing next to the USD 120.50 one
    const noted = 'Whish from 76 543 210';
    const big = recordedPayment(197, 1, { method: 'whish', amount_cents: 24100, paid_on: '2026-11-07', reference: noted,
      created_at: '2026-11-07T12:00:00.000Z' });
    const small = recordedPayment(198, 1, { method: 'whish', amount_cents: 12050, paid_on: '2026-11-04', reference: noted,
      created_at: '2026-11-07T12:01:00.000Z' });
    const sent = (n: number, paid_on: string, created_at: string, amount_cents = 24100) =>
      payment(n, 1, { method: 'whish', amount_cents, paid_on, created_at, reference: '' });
    const rejected = (p: Payment, reviewed_at: string, review_note: string): Payment => ({ ...p, status: 'rejected', reviewed_at, review_note });
    const forBig = sent(199, '2026-11-07', '2026-11-08T10:00:00.000Z');
    const typed = sent(200, '2026-11-04', '2026-11-08T10:05:00.000Z');
    const data = adminOverview([account(1)], [], [big, small, forBig, typed]);
    assert.deepEqual(lookalikeLines(forBig, data),
      [`Possible duplicate: same amount and date as the payment you recorded on ${formatDateTime(big.created_at)}.`]);
    assert.deepEqual(lookalikeLines(typed, data), [`Possible duplicate: same amount as the payment you recorded on ${formatDateTime(big.created_at)}.`]);
    // both rejected as already recorded: the typed one is still asked for (the USD 241 payment answers the other one, of its
    // date; the USD 120.50 one is of another amount, recorded before it was sent)
    const forBigRejected = rejected(forBig, '2026-11-09T09:00:00.000Z', 'Already recorded: paid on 7 Nov');
    assert.deepEqual(open([big, small, forBigRejected, rejected(typed, '2026-11-09T09:05:00.000Z', 'Already recorded: paid on 4 Nov')]),
      [typed.id]);
    // the rule of the README: the typed one rejected asking for the right amount (still asked for: they are told on
    // WhatsApp too); the receipt they send again, of USD 120.50 dated the 4th, is flagged next to the USD 120.50 payment and
    // rejected as already recorded: nothing is asked for, and only the two payments you recorded are counted
    const typedRejected = rejected(typed, '2026-11-09T09:05:00.000Z', 'The receipt shows USD 120.50. Please send it again with this amount.');
    assert.deepEqual(open([big, small, forBigRejected, typedRejected]), [typed.id]);
    const again = sent(201, '2026-11-04', '2026-11-10T10:00:00.000Z', 12050);
    assert.deepEqual(lookalikeLines(again, adminOverview([account(1)], [], [big, small, forBigRejected, typedRejected, again])),
      [`Possible duplicate: same amount and date as the payment you recorded on ${formatDateTime(small.created_at)}.`]);
    assert.deepEqual(open([big, small, forBigRejected, typedRejected,
      rejected(again, '2026-11-10T11:00:00.000Z', 'Already recorded: paid on 4 Nov')]), []);
  });

  test('two receipts of one money, one typed with another amount: one verified, the other rejected as sent twice (eighteenth review, R18-1)', () => {
    // Four students at USD 120.50. The club pays USD 120.50 by Whish on the 3rd; on the 4th it sends the receipt typed
    // USD 241, then at once the same picture typed USD 120.50 (a club cannot correct a receipt it sent). On the 5th the
    // right one is verified and the other rejected as sent twice, as the README says: USD 120.50 is counted once. The
    // rejected one is still asked for (the right one was sent before the rejection): the README has them told on WhatsApp
    const cats = categories({ 'fire-fighter-8-9': 12050 });
    const students = [1, 2, 3, 4].map((n) => student(n, 1, 'fire-fighter-8-9'));
    const typo = payment(202, 1, { method: 'whish', amount_cents: 24100, paid_on: '2026-11-03', created_at: '2026-11-04T10:00:00.000Z',
      reference: '', status: 'rejected', reviewed_at: '2026-11-05T09:00:00.000Z',
      review_note: 'Sent twice: your receipt of USD 120.50 is verified. Nothing more to send.' });
    const right = payment(203, 1, { method: 'whish', amount_cents: 12050, paid_on: '2026-11-03', created_at: '2026-11-04T10:01:00.000Z',
      reference: '', status: 'verified', reviewed_at: '2026-11-05T09:01:00.000Z' });
    assert.deepEqual(open([typo, right]), [typo.id]);
    const once = schoolDashboard({ cats, students, payments: [typo, right] }).statement;
    assert.deepEqual([once?.verified_cents, once?.balance_cents], [12050, 36150]);
    // had the typo been rejected asking for the right amount, the receipt sent again (dated the 6th) would be a second
    // receipt of that money: verified, it would count it twice. So the README verifies at most one receipt per money
    const twice = schoolDashboard({ cats, students, payments: [typo, right, payment(204, 1, { method: 'whish', amount_cents: 12050,
      paid_on: '2026-11-06', created_at: '2026-11-06T10:00:00.000Z', reference: '', status: 'verified', reviewed_at: '2026-11-07T09:00:00.000Z' })] }).statement;
    assert.deepEqual([twice?.verified_cents, twice?.balance_cents], [24100, 24100]);
  });

  test('payments that reach receipts only together: the oldest receipt first; a number noted in a part answers another receipt (nineteenth and twentieth reviews, R19-1, R20-1)', () => {
    // Two receipts of USD 241, by Whish and by OMT, sent on the 4th, rejected on the 5th: neither transfer came. Each team
    // then pays its USD 241 in cash at trainings, in two parts, recorded on their days. Recorded as 141, 141, 100 and 100,
    // the Whish receipt (the oldest) takes 141 + 141 and the OMT one is still asked for, though its money was recorded (the
    // README's example: tell them on WhatsApp)
    const note = 'Not received on our account. Please check with your bank and send it again.';
    const whish = payment(205, 1, { method: 'whish', amount_cents: 24100, paid_on: '2026-11-03', created_at: '2026-11-04T10:00:00.000Z',
      reference: 'TX 55501234', status: 'rejected', reviewed_at: '2026-11-05T09:00:00.000Z', review_note: note });
    const omt = payment(206, 1, { method: 'omt', amount_cents: 24100, paid_on: '2026-11-03', created_at: '2026-11-04T10:05:00.000Z',
      reference: 'OMT 0123456', status: 'rejected', reviewed_at: '2026-11-05T09:05:00.000Z', review_note: note });
    const part = (n: number, amount_cents: number, day: number, reference = 'Cash received at the training') =>
      recordedPayment(n, 1, { amount_cents, reference, paid_on: `2026-11-0${day}`, created_at: `2026-11-0${day}T13:00:00.000Z` });
    assert.deepEqual(open([whish, omt, part(207, 14100, 6), part(208, 14100, 7), part(209, 10000, 8), part(210, 10000, 9)]), [omt.id]);
    // recorded as 141, 100, 141 and 100: both are answered
    assert.deepEqual(open([whish, omt, part(207, 14100, 6), part(208, 10000, 7), part(209, 14100, 8), part(210, 10000, 9)]), []);
    // a third receipt, USD 120.50 by bank, rejected too: its money never comes. With no number in the notes, the parts
    // answer the first two receipts and the bank one is asked for. With the number of each of the first two in the note of
    // one of its parts, that part alone answers it, and the other parts answer the bank receipt: no longer asked for,
    // though its money never came. So the README says not to note the number on a receipt in a part of its money
    const bank = payment(211, 1, { method: 'bank_transfer', amount_cents: 12050, paid_on: '2026-11-03', created_at: '2026-11-04T10:10:00.000Z',
      reference: 'BT 66778899', status: 'rejected', reviewed_at: '2026-11-05T09:10:00.000Z', review_note: note });
    assert.deepEqual(open([whish, omt, bank, part(207, 14100, 6), part(208, 10000, 7), part(209, 14100, 8), part(210, 10000, 9)]), [bank.id]);
    assert.deepEqual(open([whish, omt, bank, part(207, 14100, 6, 'Cash for TX 55501234'), part(208, 10000, 7),
      part(209, 14100, 8, 'Cash for OMT 0123456'), part(210, 10000, 9)]), []);
  });

  test('cheapestAssignment: the cheapest of all the ways on random tables, and on tables built as for the receipts of a club (tenth review, A10-1)', () => {
    // An exact generator (31 bits, its high bits read), so that the tables really vary: 1 to 5 rows, up to 3 more columns,
    // costs of 1 to 9 numbers, as many as unansweredRejections compares (thirteenth review, C13-2).
    let seed = 20261213;
    const next = (k: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return (seed >>> 16) % k;
    };
    const compare = (a: number[], b: number[]) => {
      for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k];
      return 0;
    };
    const total = (cost: number[][][], columns: number[]) =>
      columns.reduce((sum, j, i) => sum.map((x, k) => x + cost[i][j][k]), cost[0][0].map(() => 0));
    // the cheapest total of all the ways, row by row over the sets of columns taken (exact)
    const cheapest = (cost: number[][][]) => {
      let best = new Map<number, number[]>([[0, cost[0][0].map(() => 0)]]);
      for (const row of cost) {
        const after = new Map<number, number[]>();
        for (const [taken, sum] of best) {
          row.forEach((c, j) => {
            if (taken & (1 << j)) return;
            const t = sum.map((x, k) => x + c[k]);
            const old = after.get(taken | (1 << j));
            if (!old || compare(t, old) < 0) after.set(taken | (1 << j), t);
          });
        }
        best = after;
      }
      return [...best.values()].reduce((a, b) => (compare(b, a) < 0 ? b : a));
    };
    const check = (cost: number[][][], what: string) => {
      const got = cheapestAssignment(cost);
      assert.equal(new Set(got).size, cost.length, `${what}: one column each`);
      assert.ok(got.every((j) => j >= 0 && j < cost[0].length), what);
      assert.deepEqual(total(cost, got), cheapest(cost), what);
    };
    const shapes = new Set<string>();
    for (let round = 0; round < 600; round++) {
      const rows = 1 + next(5);
      const columns = rows + next(4);
      const size = 1 + next(9);
      const span = 1 + next(5);
      shapes.add(`${rows}x${columns}x${size}`);
      check(Array.from({ length: rows }, () => Array.from({ length: columns }, () =>
        Array.from({ length: size }, () => next(span) - (round % 2)))), `round ${round}`);
    }
    assert.ok(shapes.size >= 100, `the tables vary: ${shapes.size} shapes`);
    // as unansweredRejections builds them: one row per receipt, one column per payment then one per receipt to stay open;
    // a fit from 0 (none) to 5; of a fit of 1, another amount or not; a copy or not (never of another amount, nor at a fit
    // of 5: a copy has the receipt's method or the date of one of its copies)
    for (let round = 0; round < 600; round++) {
      const receipts = 1 + next(5);
      const paid = next(6);
      check(Array.from({ length: receipts }, (_, i) => [
        ...Array.from({ length: paid }, (_, j) => {
          const f = next(3) === 0 ? 0 : 1 + next(5);
          const other = f === 1 && next(2) === 0;
          return f === 0 ? [2, 0, 0, 0, 0, 0, 0, 0, 0]
            : [0, f > 1 ? 1 : 0, other ? 1 : 0, f > 2 ? 1 : 0, f > 3 ? 1 : 0, f > 4 ? 1 : 0, other || f === 5 ? 1 : next(2), i, j];
        }),
        ...Array.from({ length: receipts }, () => [1, 0, 0, 0, 0, 0, 0, 0, 0]),
      ]), `club ${round}`);
    }
    // the ninth number decides against the order of the columns: the older payment (age 0) is the second column, so a
    // solver that compared 8 numbers only would keep the first (fourteenth review, M14-3)
    assert.deepEqual(cheapestAssignment([[[0, 0, 0, 0, 0, 0, 1, 0, 1], [0, 0, 0, 0, 0, 0, 1, 0, 0], [1, 0, 0, 0, 0, 0, 0, 0, 0]]]), [1]);
    assert.deepEqual(cheapestAssignment([]), []);
    assert.throws(() => cheapestAssignment([[[1]], [[2]]]), /more rows than columns/);
  });

  test('two receipts on two dates with the same short label are two receipts (sixth review, R6-4)', () => {
    const a = payment(39, 1, { status: 'rejected', review_note: 'Blurred photo', method: 'whish', reference: 'Fees 2026',
      paid_on: '2026-11-18', created_at: '2026-11-20T10:00:00.000Z', reviewed_at: '2026-11-24T09:00:00.000Z' });
    const b = { ...a, id: payment(40, 1).id, paid_on: '2026-11-23', created_at: '2026-11-23T10:00:00.000Z', reviewed_at: '2026-11-24T09:05:00.000Z' };
    assert.deepEqual(open([a, b, cash(2, 12050)]), [b.id], 'one payment answers one of them');
    assert.deepEqual(open([a, { ...b, paid_on: a.paid_on }, cash(2, 12050)]), [], 'the same label on the same date: one receipt sent twice');
    // with a number of 5 digits or more, one of them dated the day it was sent: the same receipt sent again
    assert.deepEqual(open([{ ...a, reference: 'Whish 0888888' }, { ...b, reference: 'whish 088 8888' }, cash(2, 12050)]), []);
  });

  test('a transfer number compares whatever spaces, dashes and capitals; 5 digits or more by its digits (fifth review, R5-3)', () => {
    for (const r of ['TRX-4411', 'trx 4411', 'TRX4411', 'TRX\u20134411', ' trx-4411 ']) assert.equal(paymentNumber(r), 'trx4411', r);
    assert.equal(paymentNumber('4411'), '4411', 'fewer than 5 digits: the letters count');
    assert.equal(paymentNumber('Transfer TRX-4411'), 'transfertrx4411');
    for (const r of ['OMT 012 3456', 'Ref: 0123456', 'omt-0123456', '\u0660\u0661\u0662\u0663\u0664\u0665\u0666']) {
      assert.equal(paymentNumber(r), '0123456', r);
    }
    assert.equal(paymentNumber('\u062d\u0648\u0627\u0644\u0629 \u0661\u0662\u0663'), '\u062d\u0648\u0627\u0644\u0629123', 'Arabic letters count');
    assert.notEqual(paymentNumber('MakeX 2026'), paymentNumber('Cash 2026'), 'a year is not a transfer number');
    for (const r of ['', '   ', 'Cash received at the training', '---']) assert.equal(paymentNumber(r), '', r);
    // the bank took its fees: USD 118 received for a receipt of USD 120.50; the number typed another way still says so
    const trx = payment(30, 1, { status: 'pending', method: 'bank_transfer', reference: 'TRX-4411', paid_on: '2026-11-21',
      created_at: '2026-11-23T10:00:00.000Z', reviewed_at: null });
    const bank = recordedPayment(31, 1, { method: 'bank_transfer', amount_cents: 11800, reference: 'TRX 4411', paid_on: '2026-11-22',
      created_at: '2026-11-22T09:00:00.000Z' });
    assert.deepEqual(paymentLookalikes(trx, [trx, bank]).map((l) => l.kind), ['same_reference']);
    const rejectedTrx = { ...trx, status: 'rejected' as const, review_note: 'Already recorded: transfer', reviewed_at: '2026-11-23T11:00:00.000Z' };
    assert.deepEqual(open([bank, rejectedTrx]), []);
    assert.deepEqual(open([{ ...bank, reference: 'TRX 4412' }, rejectedTrx]), [rejectedTrx.id]);
  });

  test('sameTransferNumber and otherTransferNumber: one number typed two ways, a number inside a note, dates and amounts left out', () => {
    for (const [a, b] of [['OMT 012 3456', 'Ref: 0123456'], ['OMT 0123456 received at the office, USD 120.50', '0123456'],
      ['OMT 0123456 received at 10:30, USD 120', 'Ref: 0123456'], ['Ref: 0123456', 'Transfer 0123456 of 18/11, branch 12'],
      ['OMT 0123456789', 'Ref 123456789'], ['OMT 0123456, receipt 7654321', 'Ref: 7654321'], ['OMT 0123456 (2 students)', 'OMT 0123456, USD 120'],
      ['TRX-4411', 'trx 4411'], ['Paid 18/11/2026, transfer 7766554', 'transfer 7766554'], ['\u0660\u0661\u0662\u0663\u0664\u0665\u0666', '0123456']]) {
      assert.equal(sameTransferNumber(a, b), true, `${a} / ${b}`);
      assert.equal(sameTransferNumber(b, a), true, `${b} / ${a}`);
      assert.equal(otherTransferNumber(a, b), false, `${a} / ${b}`);
    }
    for (const [a, b] of [['4411', 'TRX-4411'], ['Cash', 'cash'], ['', ''], ['18/11/2026', '18/11/2026'], ['USD 120.50', '120.50'],
      ['OMT 0123456781', 'OMT 0123456782']]) {
      assert.equal(sameTransferNumber(a, b), false, `${a} / ${b}`);
    }
    assert.equal(otherTransferNumber('OMT 0123456781', 'OMT 0123456782'), true);
    for (const [a, b] of [['OMT-1', 'OMT-2'], ['Received 18/11/2026', 'OMT 0123456'], ['USD 120.50', 'OMT 0123456'],
      ['1,800,000 LBP', '0123456'], ['Paid at the training', 'OMT 0123456'], ['\u0661\u0662\u0660\u066B\u0665\u0660', '0123456']]) {
      assert.equal(otherTransferNumber(a, b), false, `${a} / ${b}`);
      assert.equal(otherTransferNumber(b, a), false, `${b} / ${a}`);
    }
    assert.equal(paymentNumber('Paid on 18/11/2026'), '', 'a date is not a transfer number');
    // the numbers of a note: groups of 2 to 4 digits joined by one space or dash, maybe after one digit; a longer group, one
    // digit after a group and a year apart (R8-2)
    const cases: [string, string[]][] = [['OMT 012 3456', ['0123456']], ['123-456-7890', ['1234567890']],
      ['Whish 76 123 456', ['76123456']], ['LB62 0999 0000 0001', ['62099900000001']], ['OMT 0123456 2 students', ['0123456']],
      ['OMT 0123456 (2 students)', ['0123456']], ['OMT 0123456, receipt 7654321', ['0123456', '7654321']],
      ['OMT 0123456 22 students', ['0123456']], ['Bus 12 0123456', ['0123456']], ['1234 5 teams', []],
      ['MakeX 2026, team 3', []], ['Fees 2026 12 students', []], ['OMT received on 22 November 2026', []],
      ['at 10:30 for 2 teams', []], ['2026-12-13', []], ['13-12-2026', []], ['18/11/2026', []], ['USD 1,800,000', []], ['012  3456', []],
      ['team 3 012 3456', ['30123456']], ['+961 3 123 456', ['3123456']]];
    for (const [r, numbers] of cases) assert.deepEqual(referenceNumbers(r), numbers, r);
    for (const r of ['MakeX 2026, team 3', 'Fees 2026 12 students', 'at 10:30 for 2 teams']) {
      assert.equal(/^[0-9]+$/.test(paymentNumber(r)), false, `${r}: a label, not a number`);
      assert.equal(otherTransferNumber(r, 'OMT 0123456'), false, r);
    }
    assert.equal(paymentNumber('USD 120.50, OMT 0123456'), '0123456', 'nor an amount');
  });

  test('receipts of one school compare by number for the warnings; across schools by their text (sixth review, R6-5)', () => {
    const a = payment(46, 1, { reference: 'OMT 012 3456' });
    const b = payment(47, 1, { reference: 'Ref: 0123456', amount_cents: 5000, paid_on: '2026-11-19' });
    assert.deepEqual(paymentLookalikes(a, [a, b]).map((l) => l.kind), ['same_reference']);
    const elsewhere = { ...b, id: payment(48, 2).id, account_id: account(2).id };
    assert.deepEqual(paymentLookalikes(a, [a, elsewhere]).map((l) => l.kind), [], 'another school: the text only');
    assert.deepEqual(paymentLookalikes(a, [a, { ...elsewhere, reference: ' omt 012 3456' }]).map((l) => l.kind), ['same_reference']);
    // a note with the number in a sentence, next to the receipt of its school
    const rec = recordedPayment(49, 1, { reference: 'OMT 0123456 received at 10:30', amount_cents: 5000, paid_on: '2026-11-20' });
    assert.deepEqual(paymentLookalikes(b, [b, rec]).map((l) => l.kind), ['same_reference']);
    assert.deepEqual(paymentLookalikes(b, [b, { ...rec, reference: 'Paid on 19/11/2026' }]).map((l) => l.kind), ['same_amount'],
      'a date is not that number: only the same amount');
  });

  test('a receipt the club sends after it answers it, whatever its amount; two rejections are answered one by one', () => {
    assert.deepEqual(open([rejected, cash(2, 2000), payment(3, 1, { amount_cents: 100, created_at: '2026-11-23T09:00:00.000Z' })]), []);
    const small = payment(5, 1, { status: 'rejected', amount_cents: 2000, created_at: '2026-11-20T11:00:00.000Z',
      reviewed_at: '2026-11-21T09:30:00.000Z' });
    assert.deepEqual(open([rejected, small, cash(2, 2000)]), [rejected.id]);
  });

  test('nothing left to pay and every price set: no rejected receipt is asked for again (second review, finding 0)', () => {
    const s = (balance_cents: number, unpriced_students = 0) => ({ ...computeStatement([], categories(), [], 2000), balance_cents, unpriced_students });
    assert.deepEqual(unansweredRejections([rejected], s(0)), []);
    assert.deepEqual(unansweredRejections([rejected], s(-500)), [], 'overpaid');
    assert.deepEqual(unansweredRejections([rejected], s(1)).map((p) => p.id), [rejected.id]);
    assert.deepEqual(unansweredRejections([rejected], s(0, 1)).map((p) => p.id), [rejected.id], 'a registration still without its price');
  });

  test('the club sees the notice on its Overview and in Fees & payments, and the hint under Your payments, until it is answered', () => {
    const cats = categories({ 'fire-fighter-8-9': 5000 }); // three students at USD 50: USD 150 to pay
    const students = [1, 2, 3].map((n) => student(n, 1, 'fire-fighter-8-9'));
    const HINT = 'A rejected payment is not counted. Read the note, then send the receipt again with the right details.';
    const cases: [Payment[], boolean][] = [
      [[rejected], true],
      [[rejected, cash(2, 2000)], true], // USD 130 left: the simulator fee is not that money
      [[rejected, cash(2, 12050)], false], // that money, paid in cash
    ];
    for (const [payments, shown] of cases) {
      const data = schoolDashboard({ cats, students, payments });
      const overview = textOf(render(h(OverviewTab, { data, onAddFirst: noop, onShowPayments: noop })));
      assert.equal(overview.includes('Your payment receipt was rejected: "Blurred photo".'), shown, overview);
      const fees = textOf(render(h(SchoolPaymentsTab, { data, reload: async () => null, notify: noop })));
      assert.equal(fees.includes('Your payment of USD 120.50 was rejected: "Blurred photo". Send the receipt again below.'), shown);
      assert.equal(fees.includes(HINT), shown, 'the hint follows the notice (second review, finding 2)');
    }
    // no student: the simulator fee only, paid in cash, so nothing is left to pay
    const paid = schoolDashboard({ payments: [rejected, cash(2, 2000)] });
    assert.equal(paid.statement?.balance_cents, 0);
    assert.equal(textOf(render(h(OverviewTab, { data: paid, onAddFirst: noop, onShowPayments: noop }))).includes('was rejected'), false);
    const paidFees = textOf(render(h(SchoolPaymentsTab, { data: paid, reload: async () => null, notify: noop })));
    assert.equal(paidFees.includes('was rejected'), false);
    assert.equal(paidFees.includes(HINT), false);
  });

  test('the date of the club form follows today until the club changes it, also after a send (seventh review, R7-3)', () => {
    const code = source('src/app/registration/dashboard/PaymentsTab.tsx');
    assert.match(code, /const \[paidOnChoice, setPaidOn\] = useState<string \| null>\(null\);\s+const paidOn = paidOnChoice \?\? today;/);
    assert.match(code, /setAmount\(''\);\s+setPaidOn\(null\);/);
    assert.equal(/setPaidOn\(today\)/.test(code), false);
    const html = render(h(SchoolPaymentsTab, { data: schoolDashboard(), reload: async () => null, notify: noop }));
    assert.match(html, new RegExp(`id="paid_on"[^>]*value="${TODAY}"`));
  });

  test('the cash hint of the form says that a payment recorded by MakeX Lebanon needs no receipt', () => {
    const code = source('src/app/registration/dashboard/PaymentsTab.tsx');
    assert.ok(code.includes(`cashHint: 'For cash, upload a photo of the receipt MakeX Lebanon gave you. A payment that Your payments shows as '
    + '"Recorded by MakeX Lebanon" needs no receipt.',`));
    assert.match(code, /hint=\{method === 'cash' \? S\.cashHint : /);
  });
});

describe('recorded payments: duplicates in the review window (second review, finding 1)', () => {
  test('a receipt with the amount and date of a payment you recorded is a possible duplicate, whatever the references', () => {
    const rec = recordedPayment(1, 1, { paid_on: '2026-11-22', created_at: '2026-11-22T12:00:00.000Z' });
    const copy = payment(2, 1, { method: 'cash', amount_cents: 2000, paid_on: '2026-11-22', reference: 'R-0042' });
    const data = adminOverview([account(1)], [], [rec, copy]);
    assert.deepEqual(paymentLookalikes(copy, data.payments).map((l) => [l.kind, l.other.id]), [['same_amount_date', rec.id]]);
    assert.deepEqual(lookalikeLines(copy, data),
      [`Possible duplicate: same amount and date as the payment you recorded on ${formatDateTime(rec.created_at)}.`]);
    assert.deepEqual(lookalikeLines(rec, data), [`Possible duplicate: same amount and date as the payment sent on ${formatDateTime(copy.created_at)} (Not verified yet).`]);
    assert.deepEqual(paymentLookalikes({ ...copy, amount_cents: 2500 }, data.payments), [], 'another amount');
    // both forms start on today, so a copy often has another date: still flagged, with the same amount (third review, finding 2)
    const later = { ...copy, paid_on: '2026-11-21' };
    const data2 = adminOverview([account(1), account(2)], [], [rec, later]);
    assert.deepEqual(lookalikeLines(later, data2), [`Possible duplicate: same amount as the payment you recorded on ${formatDateTime(rec.created_at)}.`]);
    assert.deepEqual(lookalikeLines(rec, data2), [`Possible duplicate: same amount as the payment sent on ${formatDateTime(later.created_at)} (Not verified yet).`]);
    // not for another club, nor for two receipts or two recorded payments on two dates
    assert.deepEqual(paymentLookalikes({ ...later, account_id: account(2).id }, data2.payments), [], 'another club');
    assert.deepEqual(paymentLookalikes(later, [later, { ...copy, id: payment(3, 1).id, reference: 'R-0043' }]), [], 'two receipts');
    const recAgain = recordedPayment(4, 1, { paid_on: '2026-11-25' });
    assert.deepEqual(paymentLookalikes(rec, [rec, recAgain]), [], 'two recorded payments');
    assert.deepEqual(paymentLookalikes(rec, [rec, { ...recAgain, paid_on: rec.paid_on }]).map((l) => l.kind), ['same_amount_date'], 'recorded twice');
  });

  test('the note of a recorded payment is compared as a reference with the receipts of its own club only (third review, finding 1)', () => {
    const rec = recordedPayment(1, 1, { reference: 'Cash' });
    const other = payment(2, 2, { reference: 'cash', amount_cents: 5000 });
    assert.deepEqual(paymentLookalikes(other, [rec, other]), [], 'another club');
    // two payments that clubs sent with one reference: still flagged
    const twin = payment(3, 1, { reference: 'CASH', amount_cents: 7000 });
    assert.deepEqual(paymentLookalikes(other, [rec, other, twin]).map((l) => [l.kind, l.other.id]), [['same_reference', twin.id]]);
    // the transfer number you noted, on a receipt of the same club: flagged, whatever the amount and date
    const noted = recordedPayment(4, 1, { method: 'omt', amount_cents: 12050, reference: 'OMT-7731', paid_on: '2026-11-18',
      created_at: '2026-11-19T08:00:00.000Z' });
    const receipt = payment(5, 1, { reference: ' omt-7731 ', amount_cents: 12000, paid_on: '2026-11-19' });
    const data = adminOverview([account(1), account(2)], [], [noted, receipt]);
    assert.deepEqual(paymentLookalikes(receipt, data.payments).map((l) => [l.kind, l.other.id]), [['same_reference', noted.id]]);
    assert.deepEqual(lookalikeLines(receipt, data), [`Same reference as the payment you recorded on ${formatDateTime(noted.created_at)}.`]);
    assert.deepEqual(lookalikeLines(noted, data),
      [`Same reference as the payment of ${account(1).org_name} sent on ${formatDateTime(receipt.created_at)} (Not verified yet).`]);
    // two payments you recorded: never by reference
    assert.deepEqual(paymentLookalikes(noted, [noted, { ...rec, reference: 'OMT-7731', amount_cents: 999 }]), []);
    // a note with no number (such as "cash") names no transfer: not compared, also in the same club (fourth review)
    assert.deepEqual(paymentLookalikes(twin, [rec, twin]), []);
  });
});
