'use client';

// The school's first screen: how many students, categories and teams it registered, then its students by category with
// their teams. No money here: the organiser asked for a first screen about the students, with the fees in their own tab
// (Fees & payments, FeesSummary.tsx). A rejected payment that nothing answered since is shown first, with its note,
// because the school must send the receipt again (UX review 1b), unless nothing is left to pay. With no student yet, the way to add one comes first.
import { quotedNote } from '@/lib/registration/format';
import { categoryRoster, type CategoryRoster, type RosterRow } from '@/lib/registration/logic';
import type { Payment, SchoolDashboard, Statement } from '@/lib/registration/types';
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

/**
 * The rejected payments whose receipt the school is asked to send again. None when nothing is left to pay and every
 * registration has its price: there is nothing to send. Otherwise a rejection is answered once the school sends a receipt
 * after it, or once MakeX Lebanon recorded that money (paid outside the portal, without a receipt). Each recorded payment
 * answers one receipt only, the oldest receipt first; the same receipt sent twice (same amount, date, method and
 * reference) counts once:
 * - first the copies: a payment recorded before the receipt was sent, with its amount and its method or date (the receipt
 *   was a copy of it; both forms start on today, so a copy often has another date);
 * - then that money paid another way: payments recorded after the receipt was sent, one of exactly its amount, else the
 *   oldest ones that add up to its amount or more (in whichever order the cash was recorded and the receipt rejected, and
 *   also after "Change decision").
 * A smaller recorded payment, such as the simulator fee next to a rejected receipt for the students, leaves it.
 */
export function unansweredRejections(payments: Payment[], statement: Statement | null): Payment[] {
  if (statement !== null && statement.balance_cents <= 0 && statement.unpriced_students === 0) return [];
  const oldestFirst = (a: Payment, b: Payment) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
  const waiting = payments.filter((p) => p.status === 'rejected'
    && !payments.some((q) => q.id !== p.id && q.receipt_type !== null && q.created_at > (p.reviewed_at ?? p.created_at)))
    .sort(oldestFirst);
  const unused = payments.filter((q) => q.receipt_type === null).sort(oldestFirst);
  const ref = (p: Payment) => p.reference.trim().toLowerCase();
  const answered = new Set<string>();
  const answer = (p: Payment, used: Payment[]) => {
    for (const q of used) unused.splice(unused.indexOf(q), 1);
    for (const x of waiting) {
      if (x.amount_cents === p.amount_cents && x.paid_on === p.paid_on && x.method === p.method && ref(x) === ref(p)) answered.add(x.id);
    }
  };
  for (const p of waiting) {
    if (answered.has(p.id)) continue;
    const copy = unused.find((q) => q.created_at < p.created_at && q.amount_cents === p.amount_cents
      && (q.method === p.method || q.paid_on === p.paid_on));
    if (copy) answer(p, [copy]);
  }
  for (const p of waiting) {
    if (answered.has(p.id)) continue;
    const after = unused.filter((q) => q.created_at > p.created_at);
    const exact = after.find((q) => q.amount_cents === p.amount_cents);
    const used: Payment[] = exact ? [exact] : [];
    let sum = exact ? exact.amount_cents : 0;
    for (const q of exact ? [] : after) {
      if (sum >= p.amount_cents) break;
      used.push(q);
      sum += q.amount_cents;
    }
    if (sum >= p.amount_cents) answer(p, used);
  }
  return payments.filter((p) => waiting.includes(p) && !answered.has(p.id));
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
