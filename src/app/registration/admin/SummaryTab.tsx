'use client';

// The organiser's figures (design 5.4, Summary): the registration window, the totals, and the money per category and per
// school or club. Read only.
import { formatDate, formatMoney, statementWords } from '@/lib/registration/format';
import { countStudents } from '@/lib/registration/logic';
import { SIM_FEE_CENTS, type Account, type AdminOverview } from '@/lib/registration/types';
import { Badge, Notice, Stat, cls } from '../ui';
import { TableFrame } from '../TableFrame';

const STATS = 'grid grid-cols-2 sm:grid-cols-3 gap-3'; // six figures: three per row from sm up
const TH_NUM = 'text-right px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap';
const TD_LABEL = 'px-3 py-2.5 text-white/80 align-top min-w-[10rem]';
const TD_NUM_TOP = 'px-3 py-2.5 text-white/80 text-right tabular-nums whitespace-nowrap align-top';
const TD_TOTAL = 'px-3 py-2.5 text-white font-semibold';
const TD_TOTAL_NUM = 'px-3 py-2.5 text-white font-semibold text-right tabular-nums whitespace-nowrap';

/**
 * What the schools that owe money still owe, and what the schools that paid too much overpaid, never netted against each
 * other: one school's overpayment is not money that another school paid (UX review 5, correctness review 3; design 5.4
 * showed the netted balance of all schools). data.schools holds every account with a student or a payment. A school whose
 * categories have no price yet (3.7: due 0 with unpriced registrations) neither owes nor overpaid: its row reads "—".
 */
export function owedAndOverpaid(data: Pick<AdminOverview, 'schools'>): { owed: number; overpaid: number } {
  let owed = 0;
  let overpaid = 0;
  for (const { statement } of data.schools) {
    if (statement.due_cents === 0 && statement.unpriced_students > 0) continue;
    if (statement.balance_cents > 0) owed += statement.balance_cents;
    else overpaid -= statement.balance_cents;
  }
  return { owed, overpaid };
}

const byName = (a: Account, b: Account) =>
  a.org_name.localeCompare(b.org_name, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export default function SummaryTab({ data }: { data: AdminOverview }) {
  const { totals, settings } = data;
  const currency = settings.currency;
  const money = (cents: number) => formatMoney(cents, currency);
  const tw = statementWords(totals, currency);
  const n = totals.students;
  const c = countStudents(data.students);
  const noPriceYet = totals.due_cents === 0 && totals.unpriced_students > 0;
  const { owed, overpaid } = owedAndOverpaid(data);
  const overpaidNote = overpaid > 0 ? `Overpaid by some schools: ${money(overpaid)}` : undefined;
  const k = totals.unpriced_categories;
  const m = totals.unpriced_students;
  const win = data.window;
  const status = !win.open
    ? 'Registration is closed.'
    : win.closing_date
      ? `Registration is open. Last day to add or change students: ${formatDate(win.closing_date)}.`
      : 'Registration is open.';
  const schoolsWithStudents = new Set(data.students.map((s) => s.account_id)).size;
  const schools = [...data.schools].sort((a, b) => byName(a.account, b.account));

  return (
    <div className="space-y-6">
      <Notice tone={win.open ? 'info' : 'warning'}>{status}</Notice>

      <div className={STATS}>
        <Stat label="Approved schools" value={String(totals.approved_accounts)} />
        <Stat label="Registrations" value={String(n)} note={c !== n ? `${c} ${c === 1 ? 'student' : 'students'}` : undefined} />
        <Stat label="Total due" value={tw.total} note={tw.totalNote ?? undefined} />
        <Stat label="Verified" value={money(totals.verified_cents)} tone="good" />
        <Stat label="Not verified yet" value={money(totals.pending_cents)} tone="wait" />
        <Stat label="Still to receive" value={noPriceYet ? tw.left : money(owed)} tone="due"
          note={noPriceYet ? [tw.leftNote, overpaidNote].filter(Boolean).join('\n') : overpaidNote} />
      </div>

      {m > 0 && (
        <Notice tone="info">
          {`${k === 1 ? 'The price of 1 category is' : `The prices of ${k} categories are`} not set yet, so ${m} ${
            m === 1 ? 'registration is' : 'registrations are'} not counted in the totals.`}
        </Notice>
      )}

      <section className="space-y-2">
        <h2 className={cls.h2}>By category</h2>
        <TableFrame label="Summary by category">
          <table className={cls.table}>
            <thead className={cls.thead}>
              <tr>
                <th className={cls.th}>Category</th>
                <th className={TH_NUM}>Registrations</th>
                <th className={TH_NUM}>Schools</th>
                <th className={TH_NUM}>Price per student</th>
                <th className={TH_NUM}>Total due</th>
              </tr>
            </thead>
            <tbody className={cls.tbody}>
              {data.byCategory.map((r) => (
                <tr key={r.category.id} className={cls.tr}>
                  <td className={TD_LABEL}>{r.label}</td>
                  <td className={cls.tdNum}>{r.students}</td>
                  <td className={cls.tdNum}>{r.schools}</td>
                  <td className={cls.tdNum}>{r.category.price_cents === null ? 'to be announced' : money(r.category.price_cents)}</td>
                  <td className={cls.tdNum}>{r.amount_cents === null ? '—' : money(r.amount_cents)}</td>
                </tr>
              ))}
              {/* Decision C1: a school or club pays at least the simulator fee; what its priced fees do not cover (review P1). */}
              {totals.access_cents > 0 && (
                <tr className={cls.tr}>
                  <td className={TD_LABEL}>{`Rest of the simulator fee (${money(SIM_FEE_CENTS)} at least per school or club)`}</td>
                  <td className={cls.tdNum} />
                  <td className={cls.tdNum} />
                  <td className={cls.tdNum} />
                  <td className={cls.tdNum}>{money(totals.access_cents)}</td>
                </tr>
              )}
            </tbody>
            <tfoot className="border-t border-white/10 bg-white/5">
              <tr>
                <td className={TD_TOTAL}>Total</td>
                <td className={TD_TOTAL_NUM}>{n}</td>
                <td className={TD_TOTAL_NUM}>{schoolsWithStudents}</td>
                <td className={TD_TOTAL_NUM} />
                <td className={TD_TOTAL_NUM}>{noPriceYet ? 'to be announced' : money(totals.due_cents)}</td>
              </tr>
            </tfoot>
          </table>
        </TableFrame>
      </section>

      <section className="space-y-2">
        <h2 className={cls.h2}>By school or club</h2>
        {schools.length === 0 ? (
          <div className={cls.card}>
            <p className="text-sm text-white/60">No schools yet.</p>
          </div>
        ) : (
          <TableFrame label="Summary by school or club">
            <table className={cls.table}>
              <thead className={cls.thead}>
                <tr>
                  <th className={cls.th}>School or club</th>
                  <th className={cls.th}>Status</th>
                  <th className={TH_NUM}>Registrations</th>
                  <th className={TH_NUM}>Total due</th>
                  <th className={TH_NUM}>Verified</th>
                  <th className={TH_NUM}>Not verified yet</th>
                  <th className={TH_NUM}>Still to receive</th>
                </tr>
              </thead>
              <tbody className={cls.tbody}>
                {schools.map(({ account, statement }) => {
                  const sw = statementWords(statement, currency);
                  const overpaid = sw.leftLabel === 'Overpaid';
                  return (
                    <tr key={account.id} className={cls.tr}>
                      <td className={TD_LABEL}>{account.org_name}</td>
                      <td className={cls.td}><Badge status={account.status} /></td>
                      <td className={TD_NUM_TOP}>{statement.students}</td>
                      <td className={TD_NUM_TOP}>{sw.total}</td>
                      <td className={TD_NUM_TOP}>{money(statement.verified_cents)}</td>
                      <td className={TD_NUM_TOP}>{money(statement.pending_cents)}</td>
                      <td className={TD_NUM_TOP}>
                        <div>{overpaid ? `Overpaid ${sw.left}` : sw.left}</div>
                        {/* The overpaid note speaks to the school ("You paid…"); "Overpaid" above already says it. */}
                        {sw.leftNote && !overpaid && <div className="text-xs text-white/60">{sw.leftNote}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableFrame>
        )}
      </section>
    </div>
  );
}
