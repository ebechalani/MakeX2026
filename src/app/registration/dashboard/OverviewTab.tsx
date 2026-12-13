'use client';

// The school's first screen: how many students, categories and teams it registered, then its students by category with
// their teams. No money here: the organiser asked for a first screen about the students, with the fees in their own tab
// (Fees & payments, FeesSummary.tsx). A rejected payment that nothing answered since is shown first, with its note,
// because the school must send the receipt again (UX review 1b), unless nothing is left to pay. With no student yet, the way to add one comes first.
import { quotedNote } from '@/lib/registration/format';
import {
  categoryRoster, cheapestAssignment, otherTransferNumber, paymentNumber, sameTransferNumber, todayIn, type CategoryRoster,
  type RosterRow,
} from '@/lib/registration/logic';
import type { Payment, PaymentMethod, SchoolDashboard, Statement } from '@/lib/registration/types';
import { Notice, Stat, cls } from '../ui';
import { TableFrame } from '../TableFrame';

/** The tab's name inside a sentence, with non-breaking spaces: it never breaks across two lines. */
const FEES_TAB = 'Fees\u00a0&\u00a0payments';
// Three cards: two per row on a phone with the third across both columns, so that no card sits alone at half width;
// one row of three from sm up (the five-column grid of cls.statGrid is for the five figures of Your fees).
const STATS = 'grid grid-cols-2 sm:grid-cols-3 gap-3';
const ACROSS_ON_PHONE = 'col-span-2 sm:col-span-1';
// Students by category from sm up: the category in a third of the width, the students in a narrow column, then the teams,
// left-aligned like the team names under their number, so that they read next to the category (browser look at 1440:
// right-aligned, they sat at the far edge of the table). On a phone (phones review, finding 6) Students and Teams are
// hidden, and the lines under the category say the same ("3 students · 2 teams", then the team names).
const TH_CATEGORY = 'text-left px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap sm:w-1/3';
const TH_STUDENTS = 'hidden sm:table-cell sm:w-28 text-right px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap';
const TH_TEAMS = 'hidden sm:table-cell text-left pl-6 pr-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap';
const TD_LABEL = 'px-3 py-2.5 text-white/80 align-top min-w-[8rem] sm:min-w-[10rem]';
const TD_STUDENTS = 'hidden sm:table-cell px-3 py-2.5 text-white/80 text-right tabular-nums whitespace-nowrap align-top';
const TD_TEAMS = 'hidden sm:table-cell pl-6 pr-3 py-2.5 text-white/80 text-left tabular-nums align-top'; // the names wrap
const TD_TOTAL = 'px-3 py-2.5 text-white font-semibold align-top';
const TD_TOTAL_STUDENTS = 'hidden sm:table-cell px-3 py-2.5 text-white font-semibold text-right tabular-nums whitespace-nowrap align-top';
const TD_TOTAL_TEAMS = 'hidden sm:table-cell pl-6 pr-3 py-2.5 text-white font-semibold text-left tabular-nums whitespace-nowrap align-top';
const PHONE_LINE = 'mt-0.5 text-xs font-normal text-white/60 sm:hidden';
const TOTAL_NOTE = 'mt-0.5 text-xs font-normal text-white/60'; // on every screen size
// A long team name breaks anywhere, so that it never widens the table (a team name can have 60 characters).
const PHONE_TEAMS = 'mt-0.5 text-xs font-normal text-white/60 wrap-anywhere sm:hidden';
const TEAMS = 'mt-0.5 text-xs text-white/60 wrap-anywhere';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** The kinds of payment whose reference is the number of one transfer. */
const TRANSFERS: readonly PaymentMethod[] = ['bank_transfer', 'omt', 'whish'];

/**
 * The rejected payments whose receipt the school is asked to send again. None when nothing is left to pay and every
 * registration has its price: there is nothing to send. Otherwise a rejection is answered once the school sends a receipt
 * after it, or once MakeX Lebanon recorded that money (paid outside the portal, without a receipt).
 *
 * The same receipt sent again is one sum of money, from the first time it was sent: the same amount and method, and the
 * same number on the same date (with no number, the same reference); or the same number of 5 digits or more when one of
 * them is dated the day it was sent, for the form starts on today; and a copy of a copy, so that the groups do not depend
 * on the order of the list. A recorded payment is that money when its note holds the receipt's number (sameTransferNumber:
 * the transfer number noted when it was recorded), whatever its amount; or, of exactly its amount, when it is a copy
 * (recorded before the receipt was last sent, by its method or on the date of one of its copies: both forms start on
 * today, so a copy often has another date) or that money paid another way (recorded after the receipt was first sent: a
 * photo rejected, then the money it shows recorded once received). How closely it fits, the closest first: 1 its number
 * (of its amount before another amount: a club may send several transfers from one Whish or OMT number, and each receipt
 * then holds that number; but not at the cost of a fit of 2 of another payment); 2 its method and the date of a copy;
 * 3 its method; 4 that date; 5 neither.
 * Each recorded payment answers one receipt only, and they answer as many receipts as possible; among the ways to do so,
 * the one with the most fits of 1, then the most fits of 2, then the most fits of 1 of its amount, then the most fits of
 * 3, and so on, then the most copies, then the older receipts and the older payments: an assignment problem, solved exactly
 * (cheapestAssignment). So when a payment fits two receipts and only one can be answered, it goes to the one it fits more
 * closely; as closely, to the one that is a copy of it (of its amount, sent after it was recorded, and most often
 * rejected as already recorded), so that the other receipt is still asked for; else to the older one, whatever the order
 * of the list.
 * Then each receipt still open takes the oldest payments left, recorded after it, that add up to its amount or more (in
 * whichever order the cash was recorded and the receipt rejected, and also after "Change decision").
 * A payment noted with another number of the same kind of transfer (bank, OMT or Whish: otherTransferNumber) is another
 * transfer: never a copy, and never that money when it was paid before the receipt was first sent. A smaller recorded
 * payment, such as the simulator fee next to a rejected receipt for the students, leaves it.
 */
export function unansweredRejections(payments: Payment[], statement: Statement | null): Payment[] {
  if (statement !== null && statement.balance_cents <= 0 && statement.unpriced_students === 0) return [];
  const sentDay = (created_at: string) => todayIn(new Date(created_at)); // the day the form started on
  const sameReceipt = (a: Payment, b: Payment) => {
    if (a.amount_cents !== b.amount_cents || a.method !== b.method) return false;
    const number = paymentNumber(a.reference);
    if (a.paid_on === b.paid_on) {
      return number !== '' ? number === paymentNumber(b.reference)
        : a.reference.trim().toLowerCase() === b.reference.trim().toLowerCase();
    }
    return /^[0-9]{5,}$/.test(number) && number === paymentNumber(b.reference)
      && (a.paid_on === sentDay(a.created_at) || b.paid_on === sentDay(b.created_at));
  };
  const otherTransfer = (q: Payment, r: Payment) => q.method === r.method && TRANSFERS.includes(r.method)
    && otherTransferNumber(q.reference, r.reference);
  const waiting = payments.filter((p) => p.status === 'rejected'
    && !payments.some((q) => q.id !== p.id && q.receipt_type !== null && q.created_at > (p.reviewed_at ?? p.created_at)));
  // One group per receipt still asked for, with every rejected copy of it and the copies of those, in the order they were
  // sent: the receipt is the first copy, then first and last time it was sent.
  type Group = { receipt: Payment; copies: Payment[]; first: string; last: string; open: boolean };
  const allRejected = payments.filter((x) => x.status === 'rejected');
  const groups: Group[] = [];
  for (const p of waiting) {
    if (groups.some((g) => g.copies.includes(p))) continue;
    const copies = [p];
    for (let i = 0; i < copies.length; i++) {
      for (const x of allRejected) if (!copies.includes(x) && sameReceipt(copies[i], x)) copies.push(x);
    }
    copies.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    groups.push({ receipt: copies[0], copies, first: copies[0].created_at, last: copies[copies.length - 1].created_at, open: true });
  }
  groups.sort((a, b) => a.first.localeCompare(b.first) || a.receipt.id.localeCompare(b.receipt.id));
  const recorded = payments.filter((q) => q.receipt_type === null)
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  // Recorded after the receipt was first sent, and not another transfer paid before that day.
  const paidAnotherWay = (q: Payment, g: Group) => q.created_at > g.first
    && !(otherTransfer(q, g.receipt) && q.paid_on < sentDay(g.first));
  // A copy of the payment: of its amount, recorded before the receipt was last sent, by its method or on the date of a
  // copy, and not another transfer.
  const copyOf = (g: Group, q: Payment) => q.amount_cents === g.receipt.amount_cents && q.created_at < g.last
    && !otherTransfer(q, g.receipt) && (q.method === g.receipt.method || g.copies.some((c) => c.paid_on === q.paid_on));
  // How closely a payment fits a receipt: 1 its number; else, of its amount, a copy or that money paid another way: 2 by
  // its method and on the date of a copy, 3 by its method, 4 on that date, 5 neither; 0 not at all.
  const fit = (g: Group, q: Payment): number => {
    if (sameTransferNumber(q.reference, g.receipt.reference)) return 1;
    if (q.amount_cents !== g.receipt.amount_cents) return 0;
    if (!copyOf(g, q) && !paidAnotherWay(q, g)) return 0;
    const method = q.method === g.receipt.method;
    const date = g.copies.some((c) => c.paid_on === q.paid_on);
    return method && date ? 2 : method ? 3 : date ? 4 : 5;
  };
  // One row per receipt; one column per payment, then one per receipt for "stays open". The cost, compared in this order:
  // stays open (2 for a payment that does not fit it at all); not fit 1; not 2 or closer; another amount (only a fit of 1
  // can have one: between receipts that hold its number, the one of its amount goes first, but not before a fit of 2 of
  // another payment, whose amount, method and date all fit); not 3 or closer, not 4 or closer; not a copy of it (as
  // closely, a copy, of its amount, sent after the payment was recorded and most often rejected as already recorded, goes
  // before money paid another way, so that the other receipt is still asked for); the receipt's age, then the payment's
  // (0 = the oldest).
  const otherAmount = (g: Group, q: Payment) => q.amount_cents !== g.receipt.amount_cents;
  const fits = groups.map((g) => recorded.map((q) => fit(g, q)));
  const staysOpen = [1, 0, 0, 0, 0, 0, 0, 0, 0];
  const cost = fits.map((row, i) => [
    ...row.map((f, j) => (f === 0 ? [2, 0, 0, 0, 0, 0, 0, 0, 0]
      : [0, f > 1 ? 1 : 0, f > 2 ? 1 : 0, otherAmount(groups[i], recorded[j]) ? 1 : 0, f > 3 ? 1 : 0, f > 4 ? 1 : 0,
        copyOf(groups[i], recorded[j]) ? 0 : 1, i, j])),
    ...groups.map(() => staysOpen),
  ]);
  const matched = new Set<Payment>();
  cheapestAssignment(cost).forEach((j, i) => {
    if (j < recorded.length && fits[i][j] > 0) {
      matched.add(recorded[j]);
      groups[i].open = false;
    }
  });
  const unused = recorded.filter((q) => !matched.has(q));
  for (const g of groups) {
    if (!g.open) continue;
    const used: Payment[] = [];
    let sum = 0;
    for (const q of unused) {
      if (sum >= g.receipt.amount_cents) break;
      if (paidAnotherWay(q, g)) {
        used.push(q);
        sum += q.amount_cents;
      }
    }
    if (sum < g.receipt.amount_cents) continue;
    for (const q of used) unused.splice(unused.indexOf(q), 1);
    g.open = false;
  }
  return waiting.filter((p) => groups.some((g) => g.open && g.copies.includes(p)));
}

/** The notice of the rejected payments, without their amounts: the money is in Fees & payments. */
function rejectedText(rejected: Payment[]): string {
  // Several: their notes are not quoted here, so the sentence says where to read why.
  if (rejected.length > 1) return `${rejected.length} payment receipts were rejected. Open ${FEES_TAB} to read why and send them again.`;
  const note = (rejected[0]?.review_note ?? '').trim();
  return note === ''
    ? `Your payment receipt was rejected. Open ${FEES_TAB} to send it again.`
    : `Your payment receipt was rejected: ${quotedNote(note)} Open ${FEES_TAB} to send it again.`;
}

/**
 * Why the number of children and the number of registrations differ, said from either side. Under the Students card,
 * which counts children: "9 registrations: 1 student is in 2 categories". Under the table's total, which adds up the
 * registrations: "8 different students: 1 is in 2 categories". Nothing when each child has one registration.
 */
function severalNote(r: CategoryRoster, side: 'card' | 'total'): string | undefined {
  if (r.registrations === r.students) return undefined;
  const head = side === 'card'
    ? plural(r.registrations, 'registration', 'registrations')
    : plural(r.students, 'different student', 'different students');
  const several = r.in_several_categories;
  if (several.length === 0) return head; // a child registered twice in one category
  const who = several.length === 1 ? (side === 'card' ? '1 student is' : '1 is')
    : `${several.length} ${side === 'card' ? 'students are' : 'are'}`;
  const where = several.every((k) => k === several[0]) ? `${several[0]} categories` : 'more than one category';
  return `${head}: ${who} in ${where}`;
}

/** The lines under a category's number of teams: its team names, and how many of its students have no team name. */
function TeamLines({ row, className }: { row: RosterRow; className: string }) {
  return (
    <>
      {row.teams.length > 0 && <div className={className}>{row.teams.join(', ')}</div>}
      {row.without_team > 0 && <div className={className}>{`${row.without_team} without a team name`}</div>}
    </>
  );
}

export default function OverviewTab({ data, onAddFirst, onShowPayments }: {
  data: SchoolDashboard; onAddFirst: () => void; onShowPayments: () => void;
}) {
  const roster = categoryRoster(data.students, data.categories);
  const used = roster.rows.length;
  // "3 of the 10 open categories": only while the school can register students (no category is open once registration
  // has closed, by the switch or after the closing date) and when each category it uses is open to schools. A category
  // closed to schools that still has students counts in the figure, so "of the 9 open categories" would count it among
  // them (review: "3, of 9 open" with Capelli Soccer closed; "of 10 open" under "Registration is closed").
  const openIds = new Set(data.categories.filter((c) => c.active).map((c) => c.id));
  const openNote = data.window.open && openIds.size > 0 && roster.rows.every((r) => openIds.has(r.category_id))
    ? `of the ${plural(openIds.size, 'open category', 'open categories')}` : undefined;
  const rejected = unansweredRejections(data.payments, data.statement);
  const totalNote = severalNote(roster, 'total');

  return (
    <div className="space-y-6">
      {rejected.length > 0 && (
        <Notice tone="warning">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="min-w-0 break-words">{rejectedText(rejected)}</span>
            <button type="button" onClick={onShowPayments} className={cls.btnSecondary}>Open Fees & payments</button>
          </div>
        </Notice>
      )}

      {/* No student yet: no figures at 0, only the way to add the first student (or why none can be added). */}
      {data.students.length === 0 ? (
        <div className={cls.card}>
          {data.window.open ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-white/70">No students registered yet.</p>
              <button type="button" onClick={onAddFirst} className={cls.btnPrimary}>Add your first student</button>
            </div>
          ) : (
            <p className="text-sm text-white/70">No students were registered before registration closed.</p>
          )}
        </div>
      ) : (
        <>
          <div className={STATS}>
            <Stat label="Students" value={String(roster.students)} note={severalNote(roster, 'card')} />
            <Stat label="Categories" value={String(used)} note={openNote} />
            <Stat label="Teams" value={String(roster.teams)} className={ACROSS_ON_PHONE} note={roster.without_team > 0
              ? `${plural(roster.without_team, 'registration', 'registrations')} without a team name` : undefined} />
          </div>

          <section className="space-y-2">
            <h2 className={cls.h2}>Students by category</h2>
            <TableFrame label="Students by category">
              <table className={cls.table}>
                <thead className={cls.thead}>
                  <tr>
                    <th className={TH_CATEGORY}>Category</th>
                    <th className={TH_STUDENTS}>Students</th>
                    <th className={TH_TEAMS}>Teams</th>
                  </tr>
                </thead>
                <tbody className={cls.tbody}>
                  {roster.rows.map((r) => (
                    <tr key={r.category_id} className={cls.tr}>
                      <td className={TD_LABEL}>
                        {r.label}
                        <div className={PHONE_LINE}>{`${plural(r.students, 'student', 'students')} · ${plural(r.teams.length, 'team', 'teams')}`}</div>
                        <TeamLines row={r} className={PHONE_TEAMS} />
                      </td>
                      <td className={TD_STUDENTS}>{r.students}</td>
                      <td className={TD_TEAMS}>
                        {r.teams.length}
                        <TeamLines row={r} className={TEAMS} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                {/* The columns added up: a child in two categories counts in both, as in the rows above; the line under
                    Total says how many different children that is (the Students card above counts children). */}
                <tfoot className="border-t border-white/10 bg-white/5">
                  <tr>
                    <td className={TD_TOTAL}>
                      Total
                      <div className={PHONE_LINE}>{`${plural(roster.registrations, 'student', 'students')} · ${plural(roster.teams, 'team', 'teams')}`}</div>
                      {totalNote && <div className={TOTAL_NOTE}>{totalNote}</div>}
                    </td>
                    <td className={TD_TOTAL_STUDENTS}>{roster.registrations}</td>
                    <td className={TD_TOTAL_TEAMS}>{roster.teams}</td>
                  </tr>
                </tfoot>
              </table>
            </TableFrame>
          </section>
        </>
      )}

      <div className={cls.card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-white/70">Your fees, how to pay and your payment receipts.</p>
          <button type="button" onClick={onShowPayments} className={cls.btnSecondary}>Open Fees & payments</button>
        </div>
      </div>
    </div>
  );
}
