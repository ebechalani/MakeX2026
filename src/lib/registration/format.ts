// Money, dates, statement words and WhatsApp texts. Pure and browser-safe: it imports only types.ts.
import { PAYMENT_METHOD_LABELS, SIM_FEE_CENTS } from './types';
import type { Account, Payment, Statement, WindowState } from './types';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** `USD 1,200.00`, `-USD 35.50`: the currency code, a plain space (never U+00A0), two decimals. */
export function formatMoney(cents: number, currency: string): string {
  const n = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(cents) / 100);
  return `${cents < 0 ? '-' : ''}${currency} ${n}`;
}

/** `price to be announced` for a category without a price, else the money. */
export function priceText(cents: number | null, currency: string): string {
  return cents === null ? 'price to be announced' : formatMoney(cents, currency);
}

/** `2027-01-01` → `1 January 2027`, with no Intl and no time zone. Anything else is returned unchanged. */
export function formatDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return isoDate;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/**
 * `2026-12-18` → `Friday 18 December 2026`: English weekday and month, computed in UTC from the day itself (no time
 * zone can move it). Anything else is returned unchanged.
 */
export function formatDayLong(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return isoDate;
  const day = new Date(0);
  day.setUTCFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return `${WEEKDAYS[day.getUTCDay()]} ${formatDate(isoDate)}`;
}

/** A simulator code as it is shown and typed: `7K2M9QXD` → `FIRE-7K2M-9QXD`. */
export function formatSimCode(code: string): string {
  return `FIRE-${code.slice(0, 4)}-${code.slice(4)}`;
}

/** What "Copy" puts on the clipboard for one student: one message for one family (design 5.3). */
export function simCodeMessage(code: string): string {
  return `Your MakeX simulator code: ${formatSimCode(code)}\n`
    + 'Open www.makexlebanon.com/simulator, choose your simulator, and type the code when it asks for it. Keep it for yourself.';
}

/** What "Copy" puts on the clipboard for the class code of a club: one message for a class. */
export function classCodeMessage(code: string): string {
  return `Your MakeX simulator class code: ${formatSimCode(code)}\n`
    + 'Open www.makexlebanon.com/simulator, choose your simulator, and type the code when it asks for it. Please do not post this code in public.';
}

/**
 * The simulator fee (class code per club): USD 20 per school or club in all cases, deducted from the registration fees
 * when the club registers students, else the price of simulator access. One place for the second sentence.
 */
export const SIM_FEE_USE = 'If you register students, it is deducted from your registration fees; if not, it is the price of simulator access.';

/** What "Copy all codes" puts on the clipboard: a heading, a warning, then one line per student in the order given. */
export function simCodeList(orgName: string, rows: { first_name: string; last_name: string; category: string; sim_code: string }[]): string {
  return [`MakeX simulator codes – ${orgName}`, 'Give each student only their own line. Do not post this list in a group.',
    ...rows.map((r) => `${r.first_name} ${r.last_name} – ${r.category} – ${formatSimCode(r.sim_code)}`)].join('\n');
}

/**
 * A timestamp in Beirut time: `2 Dec 2026, 14:05`. An invalid timestamp is returned unchanged. Intl gives the Beirut
 * day and time; the month name comes from a fixed list, because the ICU data of browsers differ (en-GB writes "Sept").
 */
export function formatDateTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Beirut', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${Number(part('day'))} ${SHORT_MONTHS[Number(part('month')) - 1]} ${part('year')}, ${part('hour')}:${part('minute')}`;
}

export interface StatementWords {
  total: string;            // value of "Total to pay" (school) / "Total due" (organiser)
  totalNote: string | null;
  leftLabel: 'Left to pay' | 'Overpaid';
  left: string;
  leftNote: string | null;
  pendingNote: string | null;
  leftShort: string;        // for WhatsApp texts
  paidInFull: boolean;
}

/** The one place where a statement becomes words (design 3.7). */
export function statementWords(s: Statement, currency: string): StatementWords {
  const due = s.due_cents;
  const n = s.unpriced_students;
  const bal = s.balance_cents;
  const pend = s.pending_cents;
  const money = (c: number) => formatMoney(c, currency);
  const noPriceYet = due === 0 && n > 0;

  let total = money(due);
  let leftLabel: StatementWords['leftLabel'] = 'Left to pay';
  let left = money(bal);
  let leftNote: string | null = null;
  if (noPriceYet) {
    total = 'To be announced';
    left = '—';
    leftNote = 'Prices not set yet';
  } else if (bal < 0) {
    leftLabel = 'Overpaid';
    left = money(-bal);
    leftNote = 'You paid more than the total.';
  } else if (bal === 0 && due > 0 && n === 0) {
    left = money(0);
    leftNote = 'Paid in full';
  } else if (bal === 0 && due > 0 && n > 0) {
    left = money(0);
    leftNote = 'Paid for the categories with a price';
  }

  let totalNote: string | null = null;
  if (noPriceYet) totalNote = 'Prices not set yet';
  else if (due > 0 && n > 0) {
    // Plain sentences (UX review 23; design 3.7 had "Only categories with a price: + n registrations whose price…").
    totalNote = `Counts only categories with a price. ${n} more ${n === 1 ? 'registration has' : 'registrations have'} no price yet.`;
  }

  let pendingNote: string | null = null;
  if (pend > 0) {
    pendingNote = `${money(pend)} is not verified yet.`;
    if (!noPriceYet) pendingNote += ` When it is verified, you will have ${money(Math.max(bal - pend, 0))} left to pay.`;
  }

  return {
    total, totalNote, leftLabel, left, leftNote, pendingNote,
    leftShort: noPriceYet ? 'to be announced' : money(Math.max(bal, 0)),
    paidInFull: bal === 0 && due > 0 && n === 0,
  };
}

/**
 * A stored phone grouped for reading (UX review 23): `+9613123456` → `+961 3 123 456`, `+96171123456` →
 * `+961 71 123 456`, `03123456` → `03 123 456`. Any other number is shown as stored (its grouping is not known).
 */
export function formatPhone(phone: string): string {
  const intl = /^\+961(\d{7,8})$/.exec(phone);
  if (intl) {
    const d = intl[1];
    return d.length === 7 ? `+961 ${d[0]} ${d.slice(1, 4)} ${d.slice(4)}` : `+961 ${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5)}`;
  }
  if (/^0\d{7}$/.test(phone)) return `${phone.slice(0, 2)} ${phone.slice(2, 5)} ${phone.slice(5)}`;
  return phone;
}

/**
 * The number for wa.me links (rule of admin/page.tsx, extended for `+`): a leading `+` keeps the digits after it;
 * digits starting with 961 are kept; otherwise leading zeros are dropped and 961 is put in front. Then one `0`
 * right after 961 is dropped (`+961 03 123 456` → `9613123456`).
 */
export function whatsappDigits(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  let d: string;
  if (phone.trim().startsWith('+')) d = digits;
  else if (digits.startsWith('961')) d = digits;
  else d = `961${digits.replace(/^0+/, '')}`;
  if (d.startsWith('9610')) d = `961${d.slice(4)}`;
  return d;
}

export function whatsappLink(phone: string, text: string): string {
  return `https://wa.me/${whatsappDigits(phone)}?text=${encodeURIComponent(text)}`;
}

/** The note of a rejected payment, ending with a full stop unless it already ends with `.`, `!` or `?`. */
function sentence(note: string | null): string {
  const t = (note ?? '').trim();
  return t === '' || /[.!?]$/.test(t) ? t : `${t}.`;
}

/**
 * The note of a rejected payment in quotes at the end of a sentence of a school screen, with the sentence's full stop:
 * `"Blurred photo".`, but `"Wrong amount. Please send it again."` with no second mark when the note already ends with
 * `.`, `!` or `?` (the rule of sentence()).
 */
export function quotedNote(note: string): string {
  const t = note.trim();
  return /[.!?]$/.test(t) ? `"${t}"` : `"${t}".`;
}

/** The codes that the simulator fee pauses, for the WhatsApp texts: `classCode` false while the database has no class codes. */
const simCodesWords = (classCode: boolean) =>
  (classCode ? "your class code and your students' simulator codes" : "your students' simulator codes");
const PAY_IN_PORTAL = (origin: string) =>
  `The payment details are in the Fees & payments tab of your team portal (${origin}/registration/login), where you can send the receipt.`;
/** The same words at the start of a sentence. */
const SimCodesWords = (classCode: boolean) => {
  const w = simCodesWords(classCode);
  return `${w.charAt(0).toUpperCase()}${w.slice(1)}`;
};
/** What is verified of the simulator fee so far, in brackets after an amount ('' when nothing is). */
const verifiedSoFar = (verifiedCents: number, currency: string) =>
  (verifiedCents > 0 ? ` (${formatMoney(verifiedCents, currency)} verified so far)` : '');

/**
 * The simulator fee in the suspension text (step 2A), while the account owes it and less than USD 20 is verified: its codes
 * also wait for the fee from its stop day, whether the account is active again or not. `paused`: the stop day has come
 * (logic.ts simFeeStopped); before it, the text names the last day and the stop day (simFeeLastDay, simFeeStopDay).
 */
export type SuspendedFee = { paused: true } | { paused: false; currency: string; lastDay: string; stopDay: string };

/** WhatsApp message texts (design 3.7). The temporary password is never put in a message or a link. */
export const WA = {
  /**
   * `lastDay`: the last day to pay the simulator fee (logic.ts simFeeLastDay). The simulator sentence is left out when
   * that day is past (`w.today` after it: a reminder of an old approval must not name a past day) and when `lastDay` is
   * null (the text after Reactivate: the club is told it is active again, not asked for the fee a second time).
   * `classCode`: false while the database has no class codes (simulator-class-code.sql not run yet, AdminOverview
   * class_codes null): the text then names the personal codes only, as the Students tab shows no class code (review P4).
   */
  approved(a: Account, origin: string, w: WindowState, currency: string, lastDay: string | null, classCode = true): string {
    const start = `Hello ${a.contact_name}, the MakeX Lebanon Registration 2027 account of ${a.org_name} is approved. `
      + `You can now log in at ${origin}/registration/login with the username ${a.username}`;
    const codes = classCode
      ? ' Your school or club has a class code for the MakeX simulators, in the Students tab, and each student you add gets a personal code.'
      : ' Each student you add gets a personal code for the MakeX simulators.';
    const simulators = lastDay !== null && lastDay >= w.today
      ? `${codes} The simulator fee is ${formatMoney(SIM_FEE_CENTS, currency)} for your school or club in all cases, to pay by `
        + `${formatDayLong(lastDay)}. ${SIM_FEE_USE}`
      : '';
    return w.open
      ? `${start} and register your students.${simulators}`
      : `${start}.${simulators} Registration of students is closed; please contact us.`;
  },
  rejected(a: Account): string {
    return `Hello ${a.contact_name}, the sign-up of ${a.org_name} for MakeX Lebanon Registration 2027 was not accepted. `
      + 'Please contact us if you have any question.';
  },
  /**
   * `classCode`: as for approved; the class code is paused too (review P5). `fee`: the simulator fee that the codes also
   * wait for (SuspendedFee), so that the text never promises them with the account alone; null when the account owes no
   * fee or USD 20 or more is verified.
   */
  suspended(a: Account, classCode = true, fee: SuspendedFee | null = null): string {
    const start = `Hello ${a.contact_name}, the MakeX Lebanon Registration 2027 account of ${a.org_name} is suspended. `
      + `${classCode ? "Your class code and your students'" : "Your students'"} simulator codes are paused until the account is active again`;
    if (fee === null) return `${start}. Please contact us.`;
    if (fee.paused) return `${start} and its simulator fee is verified. Please contact us.`;
    return `${start}. If the simulator fee (${formatMoney(SIM_FEE_CENTS, fee.currency)}) is not verified by `
      + `${formatDayLong(fee.lastDay)}, they are paused from ${formatDayLong(fee.stopDay)} until it is, even once the account is `
      + 'active again. Please contact us.';
  },
  /**
   * The simulator fee reminder (step 2A), from the Accounts tab before the stop day: the fee, what is verified of it, the
   * last day, and the day the codes are paused if the payment is not verified by then (logic.ts simFeeLastDay and
   * simFeeStopDay): the simulator check counts only what is verified, so the club is asked to send its receipt early.
   * `classCode` as for suspended.
   */
  simFeeReminder(a: Account, origin: string, currency: string, verifiedCents: number, lastDay: string, stopDay: string,
    classCode = true): string {
    return `Hello ${a.contact_name}, a reminder from MakeX Lebanon: the simulator fee of ${a.org_name} is `
      + `${formatMoney(SIM_FEE_CENTS, currency)}${verifiedSoFar(verifiedCents, currency)}, to pay by ${formatDayLong(lastDay)}. `
      + 'If your payment is not verified by '
      + `then, ${simCodesWords(classCode)} are paused from ${formatDayLong(stopDay)} until it is. ${SIM_FEE_USE} `
      + `${PAY_IN_PORTAL(origin)} Please send it early, so that it can be verified in time. Thank you. MakeX Lebanon`;
  },
  /**
   * The sentence added to the approval text (the one after Reactivate included) while the codes of the club are paused
   * for the simulator fee (step 2A, logic.ts simFeeStopped): the account being active again does not bring them back.
   * `sent`: the receipts waiting to be verified make up the fee, so the club is not asked to send one again.
   */
  simFeeStillPaused(currency: string, verifiedCents: number, sent: boolean, classCode = true): string {
    const fee = formatMoney(SIM_FEE_CENTS, currency);
    return sent
      ? `${SimCodesWords(classCode)} stay paused until MakeX Lebanon verifies the receipt you sent for the simulator fee (${fee}).`
      : `${SimCodesWords(classCode)} stay paused until the simulator fee (${fee}) is verified${verifiedSoFar(verifiedCents, currency)}. `
        + 'The payment details are in the Fees & payments tab, where you can send the receipt.';
  },
  /**
   * The sentence added to the text after Reactivate before the stop day, while the fee is not covered and the receipts
   * waiting to be verified do not make it up (step 2A): a suspended club saw no reminder, and its codes pause at the stop
   * day all the same.
   */
  simFeeDue(currency: string, verifiedCents: number, lastDay: string, stopDay: string, classCode = true): string {
    return `The simulator fee (${formatMoney(SIM_FEE_CENTS, currency)}) is due by ${formatDayLong(lastDay)}`
      + `${verifiedSoFar(verifiedCents, currency)}. If your payment is not verified by then, ${simCodesWords(classCode)} are `
      + `paused from ${formatDayLong(stopDay)} until it is. The payment details are in the Fees & payments tab, where you can `
      + 'send the receipt.';
  },
  /**
   * From the stop day: the codes are paused until the payment is verified (the simulator check answers "paused"). The
   * check counts only what is verified now, so the text says that the fee is not verified as paid and that its last day
   * has passed (a club whose receipt was rejected, or whose cash is not recorded yet, did pay; a payment verified by the
   * last day can be reversed later).
   */
  simFeePaused(a: Account, origin: string, currency: string, verifiedCents: number, lastDay: string, classCode = true): string {
    return `Hello ${a.contact_name}, the simulator fee of ${a.org_name} (${formatMoney(SIM_FEE_CENTS, currency)}) is not verified `
      + `as paid${verifiedSoFar(verifiedCents, currency)}, and its last day, ${formatDayLong(lastDay)}, has passed, so `
      + `${simCodesWords(classCode)} are paused. They work again as soon as your payment is verified. ${PAY_IN_PORTAL(origin)} `
      + 'Thank you. MakeX Lebanon';
  },
  newPassword(a: Account, origin: string): string {
    return `Hello ${a.contact_name}, MakeX Lebanon set a new temporary password for the Registration 2027 account of `
      + `${a.org_name} (username ${a.username}). Please log in at ${origin}/registration/login and choose a new password `
      + 'in the Account tab. I will send the temporary password in the next message.';
  },
  paymentVerified(a: Account, p: Payment, currency: string, s: Statement): string {
    return `Hello ${a.contact_name}, your payment of ${formatMoney(p.amount_cents, currency)} made on ${formatDate(p.paid_on)} `
      + `(${PAYMENT_METHOD_LABELS[p.method]}) is verified. Left to pay: ${statementWords(s, currency).leftShort}. `
      + 'Thank you. MakeX Lebanon';
  },
  /**
   * A payment the organiser recorded (money received outside the portal): it is verified from the start. A suspended
   * account sees its Fees & payments tab again only once it is reactivated, and the text says so.
   */
  paymentRecorded(a: Account, p: Payment, currency: string, s: Statement): string {
    const where = a.status === 'approved' ? 'It is in the Fees & payments tab of your team portal.'
      : 'You will see it in the Fees & payments tab of your team portal once your account is active again.';
    return `Hello ${a.contact_name}, MakeX Lebanon received your payment of ${formatMoney(p.amount_cents, currency)} made on `
      + `${formatDate(p.paid_on)} (${PAYMENT_METHOD_LABELS[p.method]}). ${where} You do not need to send a receipt for it. `
      + `Left to pay: ${statementWords(s, currency).leftShort}. Thank you. MakeX Lebanon`;
  },
  paymentRejected(a: Account, p: Payment, currency: string): string {
    const note = sentence(p.review_note);
    return `Hello ${a.contact_name}, your payment of ${formatMoney(p.amount_cents, currency)} made on ${formatDate(p.paid_on)} `
      + `(${PAYMENT_METHOD_LABELS[p.method]}) could not be verified${note ? `: ${note}` : '.'} Please see the Fees & payments tab. MakeX Lebanon`;
  },
};
