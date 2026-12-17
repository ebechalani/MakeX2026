'use client';

// The organiser's payments (design 5.4, Payments): the queue of payments to verify, oldest first, with their receipts
// and look-alike warnings, then every payment, newest first. Each opens the review modal, except a payment the organiser
// recorded (paid outside the portal, Accounts tab): it has no receipt and is verified from the start, and "Remove" takes
// it away when it was recorded by mistake (route 29).
import { useCallback, useState } from 'react';
import { formatDate, formatDateTime, formatMoney } from '@/lib/registration/format';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from '@/lib/registration/types';
import type { Account, AdminOverview, Payment, PaymentMethod, PaymentStatus } from '@/lib/registration/types';
import { api } from '../request';
import { Badge, Field, Notice, ReceiptLink, WhatsAppButton, cls } from '../ui';
import { TableFrame } from '../TableFrame';
import type { AdminNotice, AdminTabProps } from './page';
import { paymentRemoved } from './RecordPaymentModal';
import ReviewModal, { lookalikeLines, paymentMessage, receiptHref } from './ReviewModal';

// 7rem on a phone: Sent on, the school and the Review column then fit a 360 px screen (fixC walk).
const TD_WIDE = 'px-3 py-2.5 text-white/80 align-top min-w-[7rem] sm:min-w-[10rem]';
const TD_WHEN = 'px-3 py-2.5 text-white/80 align-top';
const TD_WHEN_WIDE_ONLY = 'hidden px-3 py-2.5 text-white/80 align-top sm:table-cell';
// On a phone the amount, the method, the date paid and the receipt (and, in All payments, the status and the note) sit
// under the school, and their columns are hidden: the sticky Review column covered them (lead decision E4, point 2).
// The School or club heading may wrap on a phone: kept on one line it was the widest cell of its column and made the
// queue 9 px wider than a 360 px phone (fixC walk).
const TH_SCHOOL = 'text-left px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider sm:whitespace-nowrap';
const TH_WIDE_ONLY = 'hidden text-left px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap sm:table-cell';
const TH_NUM_WIDE_ONLY = 'hidden text-right px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap sm:table-cell';
const TD_WIDE_ONLY = 'hidden px-3 py-2.5 text-white/80 align-top sm:table-cell';
const TD_WIDE_ONLY_NOWRAP = 'hidden px-3 py-2.5 text-white/80 align-top whitespace-nowrap sm:table-cell';
const TD_WIDE_ONLY_NUM = 'hidden px-3 py-2.5 text-white/80 text-right tabular-nums whitespace-nowrap align-top sm:table-cell';
const TD_WIDE_ONLY_WRAP = 'hidden px-3 py-2.5 text-white/80 align-top break-words sm:table-cell';
// 9rem, not 10rem: All payments was 8 px wider than the frame at 1440 (reviewer's and fixC walks).
const TD_WIDE_ONLY_NOTE = 'hidden px-3 py-2.5 text-white/80 align-top min-w-[9rem] break-words sm:table-cell';
const STATUSES: PaymentStatus[] = ['pending', 'verified', 'rejected'];

const byTime = (a: Payment, b: Payment) =>
  (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** "3 Dec 2026, 14:05", which may break between the date and the time, so that the tables fit a 1280 px laptop (UX review 11). */
function When({ iso }: { iso: string }) {
  const [day, time] = formatDateTime(iso).split(', ');
  if (time === undefined) return <>{day}</>;
  return <><span className="whitespace-nowrap">{`${day},`}</span> <span className="whitespace-nowrap">{time}</span></>;
}

/** The words in place of the receipt of a payment the organiser recorded (paid outside the portal). */
export const RECORDED_BY_YOU = 'Recorded by you';

/** The club of the School or club filter while it is one of its options, a club with a payment; else '', All schools. */
export function shownSchool(payers: readonly Account[], schoolId: string): string {
  return payers.some((a) => a.id === schoolId) ? schoolId : '';
}

/** The receipt of a payment, or, for one the organiser recorded, the words that say so (it has no receipt). */
function Receipt({ p, onOpen }: { p: Payment; onOpen: () => void }) {
  if (p.receipt_type === null) return <span className="text-xs text-white/60">{RECORDED_BY_YOU}</span>;
  return <ReceiptLink href={receiptHref(p.id)} type={p.receipt_type} thumbnail onOpen={onOpen} />;
}

/** Under the school, on a phone only: what the hidden columns show. */
function PhoneDetails({ p, currency, withStatus, onOpen }: { p: Payment; currency: string; withStatus: boolean; onOpen: () => void }) {
  return (
    <div className="mt-1 space-y-1 wrap-anywhere sm:hidden">
      {/* All payments: its Sent on column is hidden on a phone too, for the wider actions column. */}
      {withStatus && <div className="text-xs text-white/60"><span>Sent </span><When iso={p.created_at} /></div>}
      <div className="font-semibold tabular-nums text-white">{formatMoney(p.amount_cents, currency)}</div>
      <div className="text-xs text-white/60">{`${PAYMENT_METHOD_LABELS[p.method]} · paid ${formatDate(p.paid_on)}`}</div>
      {p.reference && <div className="text-xs text-white/60 wrap-anywhere">{`Reference: ${p.reference}`}</div>}
      {withStatus && <div><Badge status={p.status} kind="payment" /></div>}
      {withStatus && p.review_note && <div className="text-xs text-white/70 wrap-anywhere">{p.review_note}</div>}
      <div className={p.receipt_type === null ? '' : '-ml-3'}><Receipt p={p} onOpen={onOpen} /></div>
    </div>
  );
}

export default function PaymentsTab({ data, reload, notify }: AdminTabProps) {
  const [queueMethod, setQueueMethod] = useState<'' | PaymentMethod>('');
  const [schoolId, setSchoolId] = useState('');
  const [status, setStatus] = useState<'' | PaymentStatus>('');
  const [method, setMethod] = useState<'' | PaymentMethod>('');
  const [review, setReview] = useState<{ id: string; previous: AdminNotice | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const currency = data.settings.currency;
  const orgName = (accountId: string) => data.accounts.find((a) => a.id === accountId)?.org_name ?? '—';

  // The queue: payments not verified yet, oldest first, with the method chosen above it. "Open the next payment" follows it.
  const queueOf = useCallback(
    (d: AdminOverview) => d.payments.filter((p) => p.status === 'pending' && (queueMethod === '' || p.method === queueMethod)).sort(byTime),
    [queueMethod],
  );
  const nextPending = useCallback(
    (d: AdminOverview, afterId: string) => queueOf(d).find((p) => p.id !== afterId) ?? null,
    [queueOf],
  );
  const queue = queueOf(data);
  const payers = data.accounts
    .filter((a) => data.payments.some((p) => p.account_id === a.id))
    .sort((a, b) => a.org_name.localeCompare(b.org_name, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : 1));
  // The club chosen, while it still has a payment. Once its last one is gone (removed here, or on another device and then
  // Refresh), it is no longer an option: the filter goes back to All schools, so that the list shows what the select
  // shows, and a later payment of that club does not filter the list again.
  const school = shownSchool(payers, schoolId);
  if (school !== schoolId) setSchoolId(school);
  const all = data.payments
    .filter((p) => (school === '' || p.account_id === school) && (status === '' || p.status === status)
      && (method === '' || p.method === method))
    .sort((a, b) => byTime(b, a));

  const open = (id: string) => setReview({ id, previous: null });

  /** Route 29: only a payment the organiser recorded; a school's payment is rejected with a note instead. */
  async function remove(p: Payment) {
    const org = orgName(p.account_id);
    const amount = formatMoney(p.amount_cents, currency);
    if (!window.confirm(`Remove the payment of ${amount} (${PAYMENT_METHOD_LABELS[p.method]}, paid ${formatDate(p.paid_on)}) that you `
      + `recorded for ${org}? It will no longer count in their fees.`)) return;
    setError(null);
    notify(null);
    setBusyId(p.id);
    const r = await api<{ ok: true }>(`/api/registration/admin/payments/${p.id}`, { method: 'DELETE' });
    setBusyId(null);
    if (!r.ok) {
      if (r.status === 401) {
        void reload();
        return;
      }
      setError(r.error);
      // Not found: removed already (a Remove whose answer was lost, or another device), so the record window forgets it too.
      if (r.status === 404) paymentRemoved(p.account_id, p.id);
      if (r.status === 400 || r.status === 404) void reload();
      return;
    }
    paymentRemoved(p.account_id, p.id); // a new window for that club does not say it is saved, nor does a late answer
    notify({ text: `The payment of ${amount} that you recorded for ${org} is removed.` });
    void reload();
  }
  const methodOptions = PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>);
  const asMethod = (v: string): '' | PaymentMethod => PAYMENT_METHODS.find((m) => m === v) ?? '';

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className={cls.h2}>{`Payments to verify (${queue.length})`}</h2>
          <div className="w-full sm:w-56">
            <Field label="Method" htmlFor="queue_method">
              <select id="queue_method" value={queueMethod} onChange={(e) => setQueueMethod(asMethod(e.target.value))} className={cls.select}>
                <option value="">All methods</option>
                {methodOptions}
              </select>
            </Field>
          </div>
        </div>

        {queue.length === 0 ? (
          <div className={cls.card}>
            <p className="text-sm text-white/60">No payments to verify.</p>
          </div>
        ) : (
          <TableFrame label="Payments to verify">
            <table className={cls.table}>
              <thead className={cls.thead}>
                <tr>
                  <th className={cls.th}>Sent on</th>
                  <th className={TH_SCHOOL}>School or club</th>
                  <th className={TH_WIDE_ONLY}>Method</th>
                  <th className={TH_NUM_WIDE_ONLY}>Amount</th>
                  <th className={TH_WIDE_ONLY}>Date paid</th>
                  <th className={TH_WIDE_ONLY}>Reference</th>
                  <th className={TH_WIDE_ONLY}>Receipt</th>
                  <th className={cls.thAction}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              {queue.map((p) => {
                const warnings = lookalikeLines(p, data);
                return (
                  // One body per payment, so that its warnings stay with it.
                  <tbody key={p.id} className="border-t border-white/5 hover:bg-white/[0.03]">
                    <tr onClick={() => open(p.id)} className="cursor-pointer">
                      <td className={TD_WHEN}><When iso={p.created_at} /></td>
                      <td className={TD_WIDE}>
                        {orgName(p.account_id)}
                        <PhoneDetails p={p} currency={currency} withStatus={false} onOpen={() => open(p.id)} />
                      </td>
                      <td className={TD_WIDE_ONLY_NOWRAP}>{PAYMENT_METHOD_LABELS[p.method]}</td>
                      <td className={TD_WIDE_ONLY_NUM}>{formatMoney(p.amount_cents, currency)}</td>
                      <td className={TD_WIDE_ONLY_NOWRAP}>{formatDate(p.paid_on)}</td>
                      <td className={TD_WIDE_ONLY_WRAP}>{p.reference || '—'}</td>
                      <td className={TD_WIDE_ONLY}>
                        <Receipt p={p} onOpen={() => open(p.id)} />
                      </td>
                      <td className={cls.tdAction}>
                        <button type="button" onClick={() => open(p.id)} className={cls.btnApprove}
                          aria-label={`Review the payment of ${orgName(p.account_id)}`}>
                          Review
                        </button>
                      </td>
                    </tr>
                    {warnings.length > 0 && (
                      <tr onClick={() => open(p.id)} className="cursor-pointer">
                        <td colSpan={8} className="px-3 pb-2.5">
                          {/* Sticks to the left edge of the scrolling table, so the warning is readable on a phone. */}
                          <div className="sticky left-3 max-w-[calc(100vw-5rem)] space-y-0.5 text-xs text-amber-300 sm:max-w-2xl">
                            {warnings.map((line) => <p key={line}>{line}</p>)}
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                );
              })}
            </table>
          </TableFrame>
        )}
      </section>

      <section className="space-y-3">
        <h2 className={cls.h2}>All payments</h2>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="School or club" htmlFor="payment_school">
            <select id="payment_school" value={school} onChange={(e) => setSchoolId(e.target.value)} className={cls.select}>
              <option value="">All schools</option>
              {payers.map((a) => <option key={a.id} value={a.id}>{a.org_name}</option>)}
            </select>
          </Field>
          <Field label="Status" htmlFor="payment_status">
            <select id="payment_status" value={status}
              onChange={(e) => setStatus(STATUSES.find((s) => s === e.target.value) ?? '')} className={cls.select}>
              <option value="">All</option>
              {STATUSES.map((s) => <option key={s} value={s}>{PAYMENT_STATUS_LABELS[s]}</option>)}
            </select>
          </Field>
          <Field label="Method" htmlFor="payment_method">
            <select id="payment_method" value={method} onChange={(e) => setMethod(asMethod(e.target.value))} className={cls.select}>
              <option value="">All methods</option>
              {methodOptions}
            </select>
          </Field>
        </div>

        {all.length === 0 ? (
          <div className={cls.card}>
            <p className="text-sm text-white/60">{data.payments.length === 0 ? 'No payments yet.' : 'No payments match these filters.'}</p>
          </div>
        ) : (
          <TableFrame label="All payments">
            <table className={cls.table}>
              <thead className={cls.thead}>
                <tr>
                  <th className={TH_WIDE_ONLY}>Sent on</th>
                  <th className={TH_SCHOOL}>School or club</th>
                  <th className={TH_WIDE_ONLY}>Method</th>
                  <th className={TH_NUM_WIDE_ONLY}>Amount</th>
                  <th className={TH_WIDE_ONLY}>Date paid</th>
                  <th className={TH_WIDE_ONLY}>Reference</th>
                  <th className={TH_WIDE_ONLY}>Receipt</th>
                  <th className={TH_WIDE_ONLY}>Status</th>
                  <th className={TH_WIDE_ONLY}>Note</th>
                  <th className={cls.thAction}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className={cls.tbody}>
                {all.map((p) => {
                  const message = paymentMessage(p, data);
                  return (
                    <tr key={p.id} className={cls.tr}>
                      <td className={TD_WHEN_WIDE_ONLY}><When iso={p.created_at} /></td>
                      <td className={TD_WIDE}>
                        {orgName(p.account_id)}
                        <PhoneDetails p={p} currency={currency} withStatus onOpen={() => open(p.id)} />
                      </td>
                      <td className={TD_WIDE_ONLY_NOWRAP}>{PAYMENT_METHOD_LABELS[p.method]}</td>
                      <td className={TD_WIDE_ONLY_NUM}>{formatMoney(p.amount_cents, currency)}</td>
                      <td className={TD_WIDE_ONLY_NOWRAP}>{formatDate(p.paid_on)}</td>
                      <td className={TD_WIDE_ONLY_WRAP}>{p.reference || '—'}</td>
                      <td className={TD_WIDE_ONLY}>
                        <Receipt p={p} onOpen={() => open(p.id)} />
                      </td>
                      <td className={TD_WIDE_ONLY}>
                        <Badge status={p.status} kind="payment" />
                        {/* The review date sits under the status: one column less (UX review 11). */}
                        {p.reviewed_at && (
                          <div className="mt-1 text-xs text-white/60"><span className="sr-only">Reviewed on </span><When iso={p.reviewed_at} /></div>
                        )}
                      </td>
                      <td className={TD_WIDE_ONLY_NOTE}>{p.review_note ?? '—'}</td>
                      <td className={cls.tdAction}>
                        <div className="flex flex-col items-end gap-1">
                          {p.receipt_type === null ? (
                            <button type="button" disabled={busyId === p.id} onClick={() => void remove(p)} className={cls.btnRowDanger}
                              aria-label={`Remove the payment you recorded for ${orgName(p.account_id)}`}>
                              Remove
                            </button>
                          ) : p.status === 'pending' ? (
                            <button type="button" onClick={() => open(p.id)} className={cls.btnApprove}
                              aria-label={`Review the payment of ${orgName(p.account_id)}`}>
                              Review
                            </button>
                          ) : (
                            <button type="button" onClick={() => open(p.id)} className={cls.btnRow}
                              aria-label={`Change the decision on the payment of ${orgName(p.account_id)}`}>
                              Change decision
                            </button>
                          )}
                          {message && <WhatsAppButton phone={message.phone} text={message.text} small />}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableFrame>
        )}
      </section>

      {review && (
        <ReviewModal
          key={review.id}
          data={data}
          paymentId={review.id}
          previous={review.previous}
          reload={reload}
          notify={notify}
          nextPending={nextPending}
          onShowNext={(id, previous) => setReview({ id, previous })}
          onClose={() => setReview(null)}
        />
      )}
    </div>
  );
}
