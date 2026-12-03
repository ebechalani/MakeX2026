'use client';

// The school's figures: registrations, the total to pay, what is verified or not yet, what is left (design 5.3.5). A
// rejected payment that no later receipt answered is shown first, with its note (UX review 1b).
import { formatMoney, statementWords } from '@/lib/registration/format';
import { countStudents } from '@/lib/registration/logic';
import type { Payment, SchoolDashboard } from '@/lib/registration/types';
import { Notice, Stat, cls } from '../ui';
import { TableFrame } from '../TableFrame';

const TH_NUM = 'text-right px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap';
const TD_TOTAL = 'px-3 py-2.5 text-white font-semibold align-top';
const TD_LABEL = 'px-3 py-2.5 text-white/80 align-top min-w-[8rem] sm:min-w-[10rem]';
const TD_TOTAL_NUM = 'px-3 py-2.5 text-white font-semibold text-right tabular-nums whitespace-nowrap align-top';
// Total by category on a phone (phones review, finding 6): Registrations and Price per student are hidden, and the line
// under the category says the same ("3 × USD 50.00"), so the category and its amount are on the screen together.
const TH_NUM_WIDE_ONLY = 'hidden sm:table-cell text-right px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap';
const TD_NUM_WIDE_ONLY = 'hidden sm:table-cell px-3 py-2.5 text-white/80 text-right tabular-nums whitespace-nowrap align-top';
const TD_TOTAL_NUM_WIDE_ONLY = 'hidden sm:table-cell px-3 py-2.5 text-white font-semibold text-right tabular-nums whitespace-nowrap align-top';
const PHONE_LINE = 'mt-0.5 text-xs font-normal text-white/60 sm:hidden';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Rejected payments sent before any later receipt: once the school sends a receipt after the rejection, it is answered. */
export function unansweredRejections(payments: Payment[]): Payment[] {
  return payments.filter((p) => p.status === 'rejected'
    && !payments.some((q) => q.id !== p.id && q.created_at > (p.reviewed_at ?? p.created_at)));
}

export default function OverviewTab({ data, onAddFirst, onShowPayments }: {
  data: SchoolDashboard; onAddFirst: () => void; onShowPayments: () => void;
}) {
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
  const rejected = unansweredRejections(data.payments);
  const rejectedText = rejected.length === 1
    ? `Your payment of ${money(rejected[0].amount_cents)} was rejected: "${rejected[0].review_note ?? ''}". Open Payments to send the receipt again.`
    : `${rejected.length} payments were rejected. Open Payments to read why and send the receipts again.`;

  return (
    <div className="space-y-6">
      {rejected.length > 0 && (
        <Notice tone="warning">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="min-w-0 break-words">{rejectedText}</span>
            <button type="button" onClick={onShowPayments} className={cls.btnSecondary}>Open Payments</button>
          </div>
        </Notice>
      )}
      <div className={cls.statGrid}>
        <Stat label="Registrations" value={String(n)} note={c !== n ? `${c} ${c === 1 ? 'student' : 'students'}` : undefined} />
        <Stat label="Total to pay" value={w.total} note={w.totalNote ?? undefined} />
        <Stat label="Paid (verified)" value={money(s.verified_cents)} tone="good" />
        <Stat label="Not verified yet" value={money(s.pending_cents)} tone="wait" />
        <Stat label={w.leftLabel} value={w.left} note={leftNote === '' ? undefined : leftNote} tone="due" />
      </div>

      {m > 0 && (
        <Notice tone="info">
          {`${k === 1 ? 'The price of 1 category is' : `The prices of ${k} categories are`} not set yet, so ${m} ${
            m === 1 ? 'registration is' : 'registrations are'} not counted in the total. The total will be updated when MakeX Lebanon sets the prices.`}
        </Notice>
      )}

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
          <h2 className={cls.h2}>Total by category</h2>
          <TableFrame label="Total by category">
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
    </div>
  );
}
