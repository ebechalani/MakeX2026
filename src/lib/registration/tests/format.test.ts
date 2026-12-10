import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDate, formatDateTime, formatDayLong, formatMoney, formatPhone, formatSimCode, priceText, quotedNote, simCodeList, simCodeMessage,
  statementWords, WA, whatsappDigits, whatsappLink,
} from '@/lib/registration/format';
import type { Account, Payment, Statement, WindowState } from '@/lib/registration/types';

function st(p: Partial<Statement>): Statement {
  return { lines: [], students: 0, due_cents: 0, access_cents: 0, unpriced_students: 0, unpriced_categories: 0, verified_cents: 0, pending_cents: 0,
    rejected_cents: 0, balance_cents: 0, ...p };
}
const ACCOUNT: Account = { id: '00000000-0000-4000-8000-000000000001', username: 'demo-school', org_name: 'Demo School',
  org_type: 'school', contact_name: 'Sam Coach', phone: '+9613123456', email: 'coach@example.org', consent_at: '2026-12-01T10:00:00Z',
  status: 'approved', status_changed_at: '2026-12-02T10:00:00Z', created_at: '2026-12-01T10:00:00Z',
  sim_fee_stop_on: null, sim_fee_waived: false, sim_consent_at: null };
const PAYMENT: Payment = { id: '00000000-0000-4000-8000-000000000002', account_id: ACCOUNT.id, method: 'whish', amount_cents: 12050,
  paid_on: '2026-12-01', reference: 'W-1', receipt_type: 'image/jpeg', status: 'verified', review_note: null,
  reviewed_at: '2026-12-02T10:00:00Z', created_at: '2026-12-01T10:00:00Z' };
const OPEN: WindowState = { open: true, reason: 'open', closing_date: null, today: '2026-12-02' };
const ORIGIN = 'https://make-x2026.vercel.app';

describe('money and dates', () => {
  test('formatMoney with a plain space', () => {
    assert.equal(formatMoney(120000, 'USD'), 'USD 1,200.00');
    assert.equal(formatMoney(120000, 'USD').includes('\u00A0'), false);
    assert.equal(formatMoney(0, 'USD'), 'USD 0.00');
    assert.equal(formatMoney(-3550, 'USD'), '-USD 35.50');
    assert.equal(formatMoney(150000000, 'EUR'), 'EUR 1,500,000.00');
    assert.equal(formatMoney(5, 'USD'), 'USD 0.05');
  });
  test('priceText', () => {
    assert.equal(priceText(null, 'USD'), 'price to be announced');
    assert.equal(priceText(5000, 'EUR'), 'EUR 50.00');
  });
  test('formatDate', () => {
    assert.equal(formatDate('2027-01-01'), '1 January 2027');
    assert.equal(formatDate('2026-12-31'), '31 December 2026');
  });
  test('formatDateTime in Beirut', () => {
    assert.equal(formatDateTime('2026-12-02T12:05:00Z'), '2 Dec 2026, 14:05');
    assert.equal(formatDateTime('2026-12-02T12:05:00+00:00'), '2 Dec 2026, 14:05');
    assert.equal(formatDateTime('2026-12-02T22:30:00.000Z'), '3 Dec 2026, 00:30');
  });
  test('formatDateTime: the same three-letter months whatever the ICU data of the browser (en-GB writes "Sept")', () => {
    assert.equal(formatDateTime('2026-09-02T12:05:00Z'), '2 Sep 2026, 15:05');
    const months = Array.from({ length: 12 }, (_, m) => formatDateTime(new Date(Date.UTC(2026, m, 15, 9)).toISOString()).split(' ')[1]);
    assert.deepEqual(months, ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
  });
});

describe('statementWords: one case per row of 3.7', () => {
  test('no price set yet (due 0, 3 unpriced)', () => {
    const w = statementWords(st({ students: 3, unpriced_students: 3, unpriced_categories: 1 }), 'USD');
    assert.deepEqual(w, { total: 'To be announced', totalNote: 'Prices not set yet', leftLabel: 'Left to pay', left: '—',
      leftNote: 'Prices not set yet', pendingNote: null, leftShort: 'to be announced', paidInFull: false });
  });
  test('no price set yet with a payment not verified yet: no "when it is verified" sentence', () => {
    const w = statementWords(st({ students: 3, unpriced_students: 3, pending_cents: 5000 }), 'USD');
    assert.equal(w.pendingNote, 'USD 50.00 is not verified yet.');
  });
  test('overpaid by 2000', () => {
    const w = statementWords(st({ due_cents: 10000, verified_cents: 12000, balance_cents: -2000 }), 'USD');
    assert.equal(w.total, 'USD 100.00');
    assert.equal(w.leftLabel, 'Overpaid');
    assert.equal(w.left, 'USD 20.00');
    assert.equal(w.leftNote, 'You paid more than the total.');
    assert.equal(w.leftShort, 'USD 0.00');
    assert.equal(w.paidInFull, false);
  });
  test('paid in full', () => {
    const w = statementWords(st({ due_cents: 10000, verified_cents: 10000, balance_cents: 0 }), 'USD');
    assert.equal(w.paidInFull, true);
    assert.equal(w.leftLabel, 'Left to pay');
    assert.equal(w.left, 'USD 0.00');
    assert.equal(w.leftNote, 'Paid in full');
    assert.equal(w.totalNote, null);
  });
  test('balance 0 with 3 unpriced', () => {
    const w = statementWords(st({ due_cents: 10000, verified_cents: 10000, balance_cents: 0, unpriced_students: 3 }), 'USD');
    assert.equal(w.leftNote, 'Paid for the categories with a price');
    // UX review 23: the old words ("Only categories with a price: + 3 registrations whose price…") read like a formula.
    assert.equal(w.totalNote, 'Counts only categories with a price. 3 more registrations have no price yet.');
    assert.equal(w.paidInFull, false);
    assert.equal(statementWords(st({ due_cents: 10000, balance_cents: 10000, unpriced_students: 1 }), 'USD').totalNote,
      'Counts only categories with a price. 1 more registration has no price yet.');
  });
  test('balance 8000 with 5000 pending (otherwise row)', () => {
    const w = statementWords(st({ due_cents: 18000, verified_cents: 10000, pending_cents: 5000, balance_cents: 8000 }), 'USD');
    assert.equal(w.total, 'USD 180.00');
    assert.equal(w.leftLabel, 'Left to pay');
    assert.equal(w.left, 'USD 80.00');
    assert.equal(w.leftNote, null);
    assert.equal(w.pendingNote, 'USD 50.00 is not verified yet. When it is verified, you will have USD 30.00 left to pay.');
    assert.equal(w.leftShort, 'USD 80.00');
  });
  test('more waiting than left to pay: "you will have USD 0.00 left to pay", never a negative amount', () => {
    const w = statementWords(st({ due_cents: 5000, pending_cents: 9000, balance_cents: 5000 }), 'USD');
    assert.equal(w.pendingNote, 'USD 90.00 is not verified yet. When it is verified, you will have USD 0.00 left to pay.');
  });
});

describe('formatPhone (UX review 23: a stored phone is shown grouped)', () => {
  test('Lebanese numbers in groups; local numbers with a leading 0 too; anything else as stored', () => {
    assert.equal(formatPhone('+9613123456'), '+961 3 123 456');
    assert.equal(formatPhone('+96171123456'), '+961 71 123 456');
    assert.equal(formatPhone('+96135550101'), '+961 35 550 101');
    assert.equal(formatPhone('03123456'), '03 123 456');
    assert.equal(formatPhone('+33612345678'), '+33612345678');
    assert.equal(formatPhone('+961123'), '+961123');
    assert.equal(formatPhone('5550101'), '5550101');
  });
});

describe('WhatsApp', () => {
  test('whatsappDigits', () => {
    assert.equal(whatsappDigits('03123456'), '9613123456');
    assert.equal(whatsappDigits('+33612345678'), '33612345678');
    assert.equal(whatsappDigits('9613123456'), '9613123456');
    assert.equal(whatsappDigits('+96103123456'), '9613123456');
    assert.equal(whatsappDigits('+9613123456'), '9613123456');
  });
  test('whatsappLink encodes the text', () => {
    assert.equal(whatsappLink('03123456', 'Hello a&b=c? #1'), 'https://wa.me/9613123456?text=Hello%20a%26b%3Dc%3F%20%231');
  });
  test('approved (open and closed window), rejected, suspended', () => {
    // Class code per club: USD 20 in all cases, deducted when the club registers students, else the price of simulator access.
    const fee = 'Your school or club has a class code for the MakeX simulators, in the Students tab, and each student you add gets a '
      + 'personal code. The simulator fee is USD 20.00 for your school or club in all cases, to pay by Friday 18 December 2026. If you '
      + 'register students, it is deducted from your registration fees; if not, it is the price of simulator access.';
    assert.equal(WA.approved(ACCOUNT, ORIGIN, OPEN, 'USD', '2026-12-18'), 'Hello Sam Coach, the MakeX Lebanon Registration 2027 account of Demo School is '
      + 'approved. You can now log in at https://make-x2026.vercel.app/registration/login with the username demo-school and register '
      + `your students. ${fee}`);
    const closed = WA.approved(ACCOUNT, ORIGIN, { ...OPEN, open: false, reason: 'closed' }, 'USD', '2026-12-18');
    assert.ok(closed.endsWith(`with the username demo-school. ${fee} Registration of students is closed; please contact us.`), closed);
    assert.ok(WA.approved(ACCOUNT, ORIGIN, OPEN, 'LBP', '2026-12-25').includes('The simulator fee is LBP 20.00 for your school or '
      + 'club in all cases, to pay by Friday 25 December 2026.'));
    assert.equal(WA.rejected(ACCOUNT), 'Hello Sam Coach, the sign-up of Demo School for MakeX Lebanon Registration 2027 was not '
      + 'accepted. Please contact us if you have any question.');
    assert.equal(WA.suspended(ACCOUNT), 'Hello Sam Coach, the MakeX Lebanon Registration 2027 account of Demo School is suspended. '
      + "Your class code and your students' simulator codes are paused until the account is active again. Please contact us.");
  });
  test('approved: no simulator fee sentence when its last day is past, or on Reactivate (lastDay null)', () => {
    const plain = 'Hello Sam Coach, the MakeX Lebanon Registration 2027 account of Demo School is approved. You can now log in at '
      + 'https://make-x2026.vercel.app/registration/login with the username demo-school';
    const late = { ...OPEN, today: '2026-12-28' };
    assert.equal(WA.approved(ACCOUNT, ORIGIN, late, 'USD', '2026-12-18'), `${plain} and register your students.`);
    assert.equal(WA.approved(ACCOUNT, ORIGIN, { ...late, open: false, reason: 'closed' }, 'USD', '2026-12-18'),
      `${plain}. Registration of students is closed; please contact us.`);
    assert.equal(WA.approved(ACCOUNT, ORIGIN, OPEN, 'USD', null), `${plain} and register your students.`);
    // the last day itself still gets the sentence
    assert.ok(WA.approved(ACCOUNT, ORIGIN, { ...OPEN, today: '2026-12-18' }, 'USD', '2026-12-18').includes('to pay by Friday 18 December 2026.'));
  });
  test('newPassword never contains a password', () => {
    const text = WA.newPassword(ACCOUNT, ORIGIN);
    assert.equal(text, 'Hello Sam Coach, MakeX Lebanon set a new temporary password for the Registration 2027 account of Demo School '
      + '(username demo-school). Please log in at https://make-x2026.vercel.app/registration/login and choose a new password in the '
      + 'Account tab. I will send the temporary password in the next message.');
    assert.ok(text.endsWith('I will send the temporary password in the next message.'));
  });
  test('paymentVerified', () => {
    const text = WA.paymentVerified(ACCOUNT, PAYMENT, 'USD', st({ due_cents: 18000, verified_cents: 15000, balance_cents: 3000 }));
    assert.equal(text, 'Hello Sam Coach, your payment of USD 120.50 made on 1 December 2026 (Whish Money) is verified. '
      + 'Left to pay: USD 30.00. Thank you. MakeX Lebanon');
    assert.ok(text.includes('Left to pay: USD 30.00.'));
  });
  test('paymentRejected adds a full stop only when needed', () => {
    const rejected = (note: string) => WA.paymentRejected(ACCOUNT, { ...PAYMENT, status: 'rejected', review_note: note }, 'USD');
    assert.equal(rejected('Wrong amount'), 'Hello Sam Coach, your payment of USD 120.50 made on 1 December 2026 (Whish Money) could '
      + 'not be verified: Wrong amount. Please see the Fees & payments tab. MakeX Lebanon');
    assert.ok(rejected('Wrong amount!').includes('could not be verified: Wrong amount! Please see'));
    assert.ok(rejected('Is it ours?').includes(': Is it ours? Please'));
    assert.ok(rejected('Sent twice.').includes(': Sent twice. Please'));
  });
});

describe('simulator codes and the long date (simulator sign-up, step 1)', () => {
  test('formatDayLong: English weekday and month, computed in UTC from the day; anything else unchanged', () => {
    assert.equal(formatDayLong('2026-12-18'), 'Friday 18 December 2026');
    assert.equal(formatDayLong('2026-12-19'), 'Saturday 19 December 2026');
    assert.equal(formatDayLong('2027-01-01'), 'Friday 1 January 2027');
    assert.equal(formatDayLong('2028-02-29'), 'Tuesday 29 February 2028');
    assert.equal(formatDayLong('not a day'), 'not a day');
    assert.equal(formatDayLong('2026-13-01'), '2026-13-01');
  });
  test('formatSimCode groups the 8 characters after FIRE-', () => {
    assert.equal(formatSimCode('TESTAB23'), 'FIRE-TEST-AB23');
  });
  test('simCodeMessage: one message for one family, with the code and where to type it', () => {
    assert.equal(simCodeMessage('TESTAB23'), 'Your MakeX simulator code: FIRE-TEST-AB23\nOpen www.makexlebanon.com/simulator, choose your '
      + 'simulator, and type the code when it asks for it. Keep it for yourself.');
  });
  test('simCodeList: heading, warning, then one line per student in the order given', () => {
    assert.equal(simCodeList('Demo School', [
      { first_name: 'Kid', last_name: 'One', category: 'Fire Cadet', sim_code: 'TESTAB23' },
      { first_name: 'Kid', last_name: 'Two', category: 'Fire Fighter', sim_code: 'TESTCD45' },
    ]), 'MakeX simulator codes – Demo School\nGive each student only their own line. Do not post this list in a group.\n'
      + 'Kid One – Fire Cadet – FIRE-TEST-AB23\nKid Two – Fire Fighter – FIRE-TEST-CD45');
    assert.equal(simCodeList('Demo School', []).split('\n').length, 2);
  });
});

describe('quotedNote: a rejected note in quotes at the end of a sentence of a school screen', () => {
  test('the full stop after the quote only when the note does not end with ".", "!" or "?"', () => {
    assert.equal(quotedNote('Blurred photo'), '"Blurred photo".');
    assert.equal(quotedNote('  Blurred photo  '), '"Blurred photo".');
    assert.equal(quotedNote('The amount does not match. Please send the bank receipt.'), '"The amount does not match. Please send the bank receipt."');
    assert.equal(quotedNote('Wrong amount!'), '"Wrong amount!"');
    assert.equal(quotedNote('Is it ours?'), '"Is it ours?"');
    assert.equal(quotedNote('Sent twice.  '), '"Sent twice."');
  });
});
