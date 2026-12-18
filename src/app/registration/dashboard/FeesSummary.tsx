'use client';

// The top of the school's Fees & payments tab: a rejected payment that no later receipt answered, with its amount and
// note (UX review 1b), then the figures (registrations, the total to pay, what is verified or not yet, what is left;
// design 5.3.5) and the fees per category. They were on the Overview until the organiser asked for a first screen about
// the students, with the money in its own tab. Each note is said once on the tab: How to pay, below, gives only the
// amount left to pay next to the payment details. Then the price per student of every category open to schools: the
// organiser asked to keep the price in this tab, so it is the one place where an approved school sees the price of a
// category before it registers a student there (the Students tab and the student form leave the price out). A school
// with no student yet sees that list first, above figures that are all at zero (final check, point a). The notice of the
// simulator fee that the page shows above the tabs (step 2A: the reminder, then the codes paused) is made here too.
import { SIM_FEE_USE, formatDayLong, formatMoney, quotedNote, statementWords } from '@/lib/registration/format';
import {
  categoryLabel, countStudents, simFeeCovered, simFeeLastDay, simFeeReminderFrom, simFeeStopDay, simFeeStopped, sortCategories,
} from '@/lib/registration/logic';
import { SIM_FEE_CENTS, type SchoolDashboard } from '@/lib/registration/types';
import { Notice, Stat, cls } from '../ui';
import { TableFrame } from '../TableFrame';
import { unansweredRejections } from './OverviewTab';

const TH_NUM = 'text-right px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap';
const TD_TOTAL = 'px-3 py-2.5 text-white font-semibold align-top';
const TD_LABEL = 'px-3 py-2.5 text-white/80 align-top min-w-[8rem] sm:min-w-[10rem]';
const TD_TOTAL_NUM = 'px-3 py-2.5 text-white font-semibold text-right tabular-nums whitespace-nowrap align-top';
// Fees by category on a phone (phones review, finding 6): Registrations and Price per student are hidden, and the line
// under the category says the same ("3 × USD 50.00"), so the category and its amount are on the screen together.
const TH_NUM_WIDE_ONLY = 'hidden sm:table-cell text-right px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap';
const TD_NUM_WIDE_ONLY = 'hidden sm:table-cell px-3 py-2.5 text-white/80 text-right tabular-nums whitespace-nowrap align-top';
const TD_TOTAL_NUM_WIDE_ONLY = 'hidden sm:table-cell px-3 py-2.5 text-white font-semibold text-right tabular-nums whitespace-nowrap align-top';
const PHONE_LINE = 'mt-0.5 text-xs font-normal text-white/60 sm:hidden';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * The simulator fee notice above the tabs of the club's page (step 2A), while less than USD 20 is verified (recorded
 * payments included). The simulator check counts only what is verified (server/simulator.ts), so every notice makes the
 * verification the condition. From day 5 after the approval (simFeeReminderFrom) to the last day: an amber reminder with
 * the last day and the day the codes are paused if the payment is not verified by then, which asks for the receipt early;
 * once the receipts sent and not verified yet make up the fee, a blue note that they wait to be verified, with the same two
 * days. From the stop day (never before 4 January 2027): a red notice that the codes are paused until the payment is
 * verified. Null for the organiser's account (no fee).
 */
export function simFeeNotice(data: SchoolDashboard): { tone: 'info' | 'warning' | 'error'; text: string } | null {
  const s = data.statement;
  const a = data.account;
  const today = data.window.today;
  if (s === null || simFeeCovered(a, s.verified_cents) || today < simFeeReminderFrom(a)) return null;
  const money = (cents: number) => formatMoney(cents, data.settings.currency);
  const fee = money(SIM_FEE_CENTS);
  const sent = s.verified_cents + s.pending_cents >= SIM_FEE_CENTS;
  const codes = data.class_code !== null ? "your class code and your students' simulator codes" : "your students' simulator codes";
  const paid = s.verified_cents > 0 ? ` (${money(s.verified_cents)} verified so far)` : '';
  const last = formatDayLong(simFeeLastDay(a));
  const where = 'The payment details are in the Fees & payments tab; send your receipt there.';
  const students = 'On the simulators, your students see "This code is paused for now".';
  if (!simFeeStopped(a, s.verified_cents, today)) {
    const stop = formatDayLong(simFeeStopDay(a));
    if (sent) {
      return { tone: 'info', text: `Your payment is waiting to be verified by MakeX Lebanon. If the simulator fee (${fee}) is not `
        + `verified by ${last}, ${codes} are paused from ${stop} until it is.` };
    }
    return { tone: 'warning', text: `Simulator fee: ${fee} to pay by ${last}${paid}. If your payment is not verified by then, ${codes} `
      + `are paused from ${stop} until MakeX Lebanon verifies it. The payment details are in the Fees & payments tab: send your `
      + 'receipt there early, so that it can be verified in time.' };
  }
  const Codes = codes.charAt(0).toUpperCase() + codes.slice(1);
  if (sent) {
    return { tone: 'error', text: `${Codes} are paused until MakeX Lebanon verifies the receipt you sent for the simulator fee `
      + `(${fee}). ${students}` };
  }
  // "is not verified as paid": a club whose receipt was rejected, or whose cash is not recorded yet, did pay, and a payment
  // verified by the last day can be reversed later (review of step 2A).
  return { tone: 'error', text: `${Codes} are paused: the simulator fee (${fee}) is not verified as paid${paid}, and its last `
    + `day, ${last}, has passed. They work again as soon as MakeX Lebanon verifies your payment. ${where} ${students}` };
}

export default function FeesSummary({ data }: { data: SchoolDashboard }) {
  const s = data.statement;
  if (s === null) return null; // only approved schools reach this tab, and they always have a statement
  const currency = data.settings.currency;
  const money = (cents: number) => formatMoney(cents, currency);
  const w = statementWords(s, currency);
  const n = s.students;
  const c = countStudents(data.students);
  const noPriceYet = s.due_cents === 0 && s.unpriced_students > 0;
  const leftNote = [w.leftNote, w.pendingNote].filter((x): x is string => x !== null).join('\n');
  const k = s.unpriced_categories;
  const m = s.unpriced_students;
  // The blue notice below says which registrations wait for a price: "Counts only categories with a price. …" under Total
  // to pay would say it a second time (the lead's browser look). "Prices not set yet" under "To be announced" stays.
  // Decision C1: the simulator fee is the least a school or club pays, so the total says when it is that fee (review P1).
  const totalNote = s.access_cents > 0
    ? (s.students === 0 ? 'The simulator fee: no student registered yet.' : `At least the simulator fee of ${money(SIM_FEE_CENTS)}.`)
    : m > 0 && !noPriceYet ? undefined : w.totalNote ?? undefined;
  // The last day to pay the simulator fee, only while it is to come and the fee is not verified (review P2).
  const lastDay = simFeeLastDay(data.account);
  const feeDue = data.window.today <= lastDay && s.verified_cents < SIM_FEE_CENTS;
  const rejected = unansweredRejections(data.payments, s);
  const note = (rejected[0]?.review_note ?? '').trim();
  const rejectedText = rejected.length === 1
    ? `Your payment of ${money(rejected[0].amount_cents)} was rejected${note === '' ? '.' : `: ${quotedNote(note)}`} Send the receipt again below.`
    : `${rejected.length} payments were rejected. Read the notes in Your payments below and send the receipts again.`;
  // In the words of the guide on the waiting screen (CategoryGuide). Open while the school has no student and can still
  // add one: Fees by category is not shown then, and the school needs the prices to tell parents the fee.
  const prices = sortCategories(data.categories.filter((cat) => cat.active)).map((cat) => ({
    id: cat.id, text: `${categoryLabel(cat)} · ${cat.price_cents === null ? 'price to be announced' : `${money(cat.price_cents)} per student`}`,
  }));
  const noStudent = data.students.length === 0;
  const priceList = prices.length > 0 && (
    <details open={noStudent && data.window.open} className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-sm">
      <summary className="cursor-pointer font-semibold text-white/80">Price per student in each category</summary>
      <ul className="mt-3 space-y-1.5 text-white/70">
        {prices.map((p) => <li key={p.id}>{p.text}</li>)}
      </ul>
      {data.settings.allow_multi_category && <p className="mt-3 text-white/60">A student in two categories pays for each.</p>}
    </details>
  );

  return (
    <div className="space-y-6">
      {rejected.length > 0 && <Notice tone="warning"><span className="break-words">{rejectedText}</span></Notice>}

      {noStudent && priceList}

      <section className="space-y-2">
        <h2 className={cls.h2}>Your fees</h2>
        <div className={cls.statGrid}>
          <Stat label="Registrations" value={String(n)} note={c !== n ? `${c} ${c === 1 ? 'student' : 'students'}` : undefined} />
          <Stat label="Total to pay" value={w.total} note={totalNote} />
          <Stat label="Paid (verified)" value={money(s.verified_cents)} tone="good" />
          <Stat label="Not verified yet" value={money(s.pending_cents)} tone="wait" />
          {/* The key figure, across both columns on a phone: the fifth card would sit alone at half width. */}
          <Stat label={w.leftLabel} value={w.left} note={leftNote === '' ? undefined : leftNote} tone="due" className="col-span-2 sm:col-span-1" />
        </div>
        {/* Class code per club: the simulator fee is the same for every school or club, whether it registers students or not. */}
        {!data.account.sim_fee_waived && (
          <p className="text-sm text-white/70">
            {`Simulator fee: ${money(SIM_FEE_CENTS)} per school or club in all cases${
              feeDue ? `, to pay by ${formatDayLong(lastDay)}` : ''}. ${SIM_FEE_USE}`}
          </p>
        )}
      </section>

      {m > 0 && (
        <Notice tone="info">
          {`${k === 1 ? 'The price of 1 category is' : `The prices of ${k} categories are`} not set yet, so ${m} ${
            m === 1 ? 'registration is' : 'registrations are'} not counted in the total. The total will be updated when MakeX Lebanon sets the prices.`}
        </Notice>
      )}

      {!noStudent && (
        <section className="space-y-2">
          <h2 className={cls.h2}>Fees by category</h2>
          <TableFrame label="Fees by category">
            <table className={cls.table}>
              <thead className={cls.thead}>
                <tr>
                  <th className={cls.th}>Category</th>
                  <th className={TH_NUM_WIDE_ONLY}>Registrations</th>
                  <th className={TH_NUM_WIDE_ONLY}>Price per student</th>
                  <th className={TH_NUM}>Amount</th>
                </tr>
              </thead>
              <tbody className={cls.tbody}>
                {s.lines.map((l) => (
                  <tr key={l.category_id} className={cls.tr}>
                    <td className={TD_LABEL}>
                      {l.label}
                      <div className={PHONE_LINE}>{l.price_cents === null
                        ? `${plural(l.students, 'registration', 'registrations')}, price to be announced`
                        : `${l.students} × ${money(l.price_cents)}`}</div>
                    </td>
                    <td className={TD_NUM_WIDE_ONLY}>{l.students}</td>
                    <td className={TD_NUM_WIDE_ONLY}>{l.price_cents === null ? 'price to be announced' : money(l.price_cents)}</td>
                    <td className={`${cls.tdNum} align-top`}>{l.amount_cents === null ? '—' : money(l.amount_cents)}</td>
                  </tr>
                ))}
                {s.access_cents > 0 && (
                  <tr className={cls.tr}>
                    <td className={TD_LABEL}>{`Rest of the simulator fee (${money(SIM_FEE_CENTS)} at least)`}</td>
                    <td className={TD_NUM_WIDE_ONLY} />
                    <td className={TD_NUM_WIDE_ONLY} />
                    <td className={`${cls.tdNum} align-top`}>{money(s.access_cents)}</td>
                  </tr>
                )}
              </tbody>
              <tfoot className="border-t border-white/10 bg-white/5">
                <tr>
                  <td className={TD_TOTAL}>
                    Total
                    <div className={PHONE_LINE}>{plural(n, 'registration', 'registrations')}</div>
                  </td>
                  <td className={TD_TOTAL_NUM_WIDE_ONLY}>{n}</td>
                  <td className={TD_TOTAL_NUM_WIDE_ONLY} />
                  <td className={TD_TOTAL_NUM}>{noPriceYet ? 'to be announced' : money(s.due_cents)}</td>
                </tr>
              </tfoot>
            </table>
          </TableFrame>
        </section>
      )}

      {!noStudent && priceList}
    </div>
  );
}
