'use client';

// The school's first screen: how many students, categories and teams it registered, then its students by category with
// their teams. No money here: the organiser asked for a first screen about the students, with the fees in their own tab
// (Fees & payments, FeesSummary.tsx). A rejected payment that no later receipt answered is shown first, with its note,
// because the school must send the receipt again (UX review 1b).
import { categoryRoster, type CategoryRoster, type RosterRow } from '@/lib/registration/logic';
import type { Payment, SchoolDashboard } from '@/lib/registration/types';
import { Notice, Stat, cls } from '../ui';
import { TableFrame } from '../TableFrame';

const TD_TOTAL = 'px-3 py-2.5 text-white font-semibold align-top';
const TD_LABEL = 'px-3 py-2.5 text-white/80 align-top min-w-[8rem] sm:min-w-[10rem]';
// Students by category on a phone (phones review, finding 6): Students and Teams are hidden, and the lines under the
// category say the same ("3 students · 2 teams", then the team names), so nothing scrolls sideways.
const TH_NUM_WIDE_ONLY = 'hidden sm:table-cell text-right px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap';
const TD_NUM_WIDE_ONLY = 'hidden sm:table-cell px-3 py-2.5 text-white/80 text-right tabular-nums whitespace-nowrap align-top';
const TD_TEAMS_WIDE_ONLY = 'hidden sm:table-cell px-3 py-2.5 text-white/80 text-right tabular-nums align-top'; // the names wrap
const TD_TOTAL_NUM_WIDE_ONLY = 'hidden sm:table-cell px-3 py-2.5 text-white font-semibold text-right tabular-nums whitespace-nowrap align-top';
const PHONE_LINE = 'mt-0.5 text-xs font-normal text-white/60 sm:hidden';
// A long team name breaks anywhere, so that it never widens the table (a team name can have 60 characters).
const PHONE_TEAMS = 'mt-0.5 text-xs font-normal text-white/60 wrap-anywhere sm:hidden';
const TEAMS = 'mt-0.5 text-xs text-white/60 wrap-anywhere';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Rejected payments sent before any later receipt: once the school sends a receipt after the rejection, it is answered. */
export function unansweredRejections(payments: Payment[]): Payment[] {
  return payments.filter((p) => p.status === 'rejected'
    && !payments.some((q) => q.id !== p.id && q.created_at > (p.reviewed_at ?? p.created_at)));
}

/** The notice of the rejected payments, without their amounts: the money is in Fees & payments. */
function rejectedText(rejected: Payment[]): string {
  if (rejected.length > 1) {
    return `${rejected.length} payment receipts were rejected. Open Fees & payments to read why and send them again.`;
  }
  const note = (rejected[0]?.review_note ?? '').trim();
  return note === ''
    ? 'Your payment receipt was rejected. Open Fees & payments to send it again.'
    : `Your payment receipt was rejected: "${note}". Open Fees & payments to read why and send it again.`;
}

/** The note under Students when a child is in more than one category: "13 registrations: 1 student is in 2 categories". */
function registrationsNote(r: CategoryRoster): string | undefined {
  if (r.registrations === r.students) return undefined;
  const registrations = plural(r.registrations, 'registration', 'registrations');
  const several = r.in_several_categories;
  if (several.length === 0) return registrations;
  const where = several.every((k) => k === several[0]) ? `${several[0]} categories` : 'more than one category';
  return `${registrations}: ${several.length === 1 ? '1 student is' : `${several.length} students are`} in ${where}`;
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
  const open = data.categories.filter((c) => c.active).length;
  const rejected = unansweredRejections(data.payments);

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
      <div className={cls.statGrid}>
        <Stat label="Students" value={String(roster.students)} note={registrationsNote(roster)} />
        {/* An inactive category that still has students counts too: "of 2 open" under 3 would not make sense. */}
        <Stat label="Categories" value={String(used)} note={open > 0 && used <= open ? `of ${open} open` : undefined} />
        <Stat label="Teams" value={String(roster.teams)} note={roster.without_team > 0
          ? `${plural(roster.without_team, 'registration', 'registrations')} without a team name` : undefined} />
      </div>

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
        <section className="space-y-2">
          <h2 className={cls.h2}>Students by category</h2>
          <TableFrame label="Students by category">
            <table className={cls.table}>
              <thead className={cls.thead}>
                <tr>
                  <th className={cls.th}>Category</th>
                  <th className={TH_NUM_WIDE_ONLY}>Students</th>
                  <th className={TH_NUM_WIDE_ONLY}>Teams</th>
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
                    <td className={TD_NUM_WIDE_ONLY}>{r.students}</td>
                    <td className={TD_TEAMS_WIDE_ONLY}>
                      {r.teams.length}
                      <TeamLines row={r} className={TEAMS} />
                    </td>
                  </tr>
                ))}
              </tbody>
              {/* A child in two categories counts once in the total, as in Students above. */}
              <tfoot className="border-t border-white/10 bg-white/5">
                <tr>
                  <td className={TD_TOTAL}>
                    Total
                    <div className={PHONE_LINE}>{`${plural(roster.students, 'student', 'students')} · ${plural(roster.teams, 'team', 'teams')}`}</div>
                  </td>
                  <td className={TD_TOTAL_NUM_WIDE_ONLY}>{roster.students}</td>
                  <td className={TD_TOTAL_NUM_WIDE_ONLY}>{roster.teams}</td>
                </tr>
              </tfoot>
            </table>
          </TableFrame>
        </section>
      )}

      <div className={cls.card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-white/70">Fees, payments and how to pay are in Fees & payments.</p>
          <button type="button" onClick={onShowPayments} className={cls.btnSecondary}>Open Fees & payments</button>
        </div>
      </div>
    </div>
  );
}
