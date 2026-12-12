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
import AdminPaymentsTab, { RECORDED_BY_YOU } from '@/app/registration/admin/PaymentsTab';
import RecordPaymentModal, {
  ANSWER_WAIT_MS, feeLeftCents, keptText, newPaymentId, recordAnswer, reloadWithin, waitingText,
} from '@/app/registration/admin/RecordPaymentModal';
import ReviewModal, { lookalikeLines, paymentMessage } from '@/app/registration/admin/ReviewModal';
import OverviewTab, { unansweredRejections } from '@/app/registration/dashboard/OverviewTab';
import SchoolPaymentsTab, { RECORDED_BY_ORGANISER } from '@/app/registration/dashboard/PaymentsTab';
import { Modal } from '@/app/registration/Modal';
import { api } from '@/app/registration/request';
import { WA, formatDateTime } from '@/lib/registration/format';
import { computeStatement, paymentLookalikes, simFeeCovered } from '@/lib/registration/logic';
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

  test('simFeeLine: none, paid, receipt to verify, not paid yet with the last day, then the last day was', () => {
    const a = account(1, { sim_fee_stop_on: '2026-12-19' });
    const s = (verified_cents: number, pending_cents = 0) => ({ verified_cents, pending_cents });
    assert.deepEqual(simFeeLine(account(1, { sim_fee_waived: true }), s(0), TODAY), { text: 'Simulator fee: none', tone: 'none' });
    assert.deepEqual(simFeeLine(a, s(2000), TODAY), { text: 'Simulator fee: paid', tone: 'paid' });
    assert.deepEqual(simFeeLine(a, s(12050), '2027-03-01'), { text: 'Simulator fee: paid', tone: 'paid' });
    assert.deepEqual(simFeeLine(a, s(500, 1500), TODAY), { text: 'Simulator fee: receipt to verify', tone: 'wait' });
    assert.deepEqual(simFeeLine(a, s(0, 12050), '2026-12-25'), { text: 'Simulator fee: receipt to verify', tone: 'wait' });
    const notYet = { text: 'Simulator fee: not paid yet, last day 18 December 2026', tone: 'wait' };
    assert.deepEqual(simFeeLine(a, s(1999), TODAY), notYet);
    assert.deepEqual(simFeeLine(a, s(500, 1000), '2026-12-18'), notYet, 'USD 15 in all is not enough');
    assert.deepEqual(simFeeLine(a, null, TODAY), notYet, 'no statement: nothing paid');
    assert.deepEqual(simFeeLine(a, s(0), '2026-12-19'), { text: 'Simulator fee: not paid, last day was 18 December 2026', tone: 'late' });
    // no date written (the write failed at approval): the last day of an approval today, as in the approval WhatsApp text
    assert.deepEqual(simFeeLine(account(1), s(0), TODAY), notYet);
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
    assert.ok(text.includes('Simulator fee: not paid yet, last day 18 December 2026 Record a payment'), text);
    assert.ok(text.includes('Simulator fee: receipt to verify Record a payment'), text);
    assert.ok(text.includes('Simulator fee: none Record a payment'), text);
    assert.equal(text.split('Simulator fee:').length - 1, 4);
    const labels = [...html.matchAll(/aria-label="Record a payment from ([^"]+)"/g)].map((m) => m[1]).sort();
    assert.deepEqual(labels, ['Test School 1', 'Test School 2', 'Test School 3', 'Test School 6']);
    assert.ok(html.includes('<span class="text-emerald-300">Simulator fee: paid</span>'));
    assert.ok(html.includes('<span class="text-amber-300">Simulator fee: receipt to verify</span>'));
    assert.ok(html.includes('<span class="text-white/60">Simulator fee: none</span>'));
  });

  test('after the last day, an unpaid fee is in red with the day it was', () => {
    const html = tab('2026-12-20');
    assert.ok(html.includes('<span class="text-red-300">Simulator fee: not paid, last day was 18 December 2026</span>'), textOf(html));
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
    const code = source('src/app/registration/admin/RecordPaymentModal.tsx');
    assert.ok(code.includes(`    const sent = checked.value;
    if (saved.amount_cents !== sent.amount_cents || saved.method !== sent.method || saved.paid_on !== sent.paid_on
      || saved.reference !== sent.reference) {
      notify({ text: keptText(account.org_name, saved, currency), tone: 'warning' });
      close();
      return;
    }`));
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
    assert.match(code, /const \[paymentId\] = useState\(newPaymentId\);/);
    assert.match(code, /json: \{ id: paymentId, account_id: account\.id, method, amount, paid_on: paidOn, reference \}/);
    // a lost answer (recordAnswer) says that pressing again is safe and reloads the totals behind and above; the notice
    // still says when this payment paid the fee; a failed reload sends no WhatsApp text with old totals
    assert.match(code, /setFormError\(lost \? `\$\{answer\.error\} Pressing the button again never records the payment twice\.` : answer\.error\)/);
    assert.match(code, /if \(lost \|\| answer\.reload\) void reload\(\);/);
    assert.match(code, /const \[feeLeftAtOpen\] = useState\(feeLeft\);/);
    assert.match(code, /const nowPaid = feeLeftAtOpen > 0 && row !== undefined && simFeeCovered\(latest, row\.statement\.verified_cents\);/);
    assert.match(code, /const row = fresh\?\.schools\.find/);
    assert.match(code, /whatsapp: row \? WA\.paymentRecorded\(latest, saved, currency, row\.statement\) : undefined/);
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
    assert.deepEqual(recordAnswer({ ok: false, status: 503, error: 'Not ready.' }), { kind: 'refused', error: 'Not ready.', field: undefined, reload: false });
    assert.deepEqual(recordAnswer({ ok: false, status: 400, error: 'Approve first.', field: 'account_id' }),
      { kind: 'refused', error: 'Approve first.', field: 'account_id', reload: true });
    assert.deepEqual(recordAnswer({ ok: false, status: 400, error: 'Amount.', field: 'amount' }), { kind: 'refused', error: 'Amount.', field: 'amount', reload: false });
    assert.deepEqual(recordAnswer({ ok: false, status: 409, error: 'This record already exists.' }),
      { kind: 'refused', error: 'This record already exists.', field: undefined, reload: false });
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
  const open = (payments: Payment[]) => unansweredRejections(payments, null).map((p) => p.id);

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
  });
});
