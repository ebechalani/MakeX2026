'use client';

// The organiser's payments (design 5.4, Payments): the queue of payments to verify, oldest first, with their receipts
// and look-alike warnings, then every payment, newest first. Each opens the review modal.
import { useCallback, useState } from 'react';
import { formatDate, formatDateTime, formatMoney } from '@/lib/registration/format';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from '@/lib/registration/types';
import type { AdminOverview, Payment, PaymentMethod, PaymentStatus } from '@/lib/registration/types';
import { Badge, Field, ReceiptLink, WhatsAppButton, cls } from '../ui';
import type { AdminNotice, AdminTabProps } from './page';
import ReviewModal, { lookalikeLines, paymentMessage, receiptHref } from './ReviewModal';

const TH_NUM = 'text-right px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap';
const TD_NOWRAP = 'px-3 py-2.5 text-white/80 align-top whitespace-nowrap';
const TD_NUM_TOP = 'px-3 py-2.5 text-white/80 text-right tabular-nums whitespace-nowrap align-top';
const TD_WIDE = 'px-3 py-2.5 text-white/80 align-top min-w-[10rem]';
const TD_WHEN = 'px-3 py-2.5 text-white/80 align-top';
const STATUSES: PaymentStatus[] = ['pending', 'verified', 'rejected'];

const byTime = (a: Payment, b: Payment) =>
  (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** "3 Dec 2026, 14:05", which may break between the date and the time, so that the tables fit a 1280 px laptop (UX review 11). */
function When({ iso }: { iso: string }) {
  const [day, time] = formatDateTime(iso).split(', ');
  if (time === undefined) return <>{day}</>;
  return <><span className="whitespace-nowrap">{`${day},`}</span> <span className="whitespace-nowrap">{time}</span></>;
}

export default function PaymentsTab({ data, reload, notify }: AdminTabProps) {
  const [queueMethod, setQueueMethod] = useState<'' | PaymentMethod>('');
  const [schoolId, setSchoolId] = useState('');
  const [status, setStatus] = useState<'' | PaymentStatus>('');
  const [method, setMethod] = useState<'' | PaymentMethod>('');
  const [review, setReview] = useState<{ id: string; previous: AdminNotice | null } | null>(null);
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
  const all = data.payments
    .filter((p) => (schoolId === '' || p.account_id === schoolId) && (status === '' || p.status === status)
      && (method === '' || p.method === method))
    .sort((a, b) => byTime(b, a));
  const payers = data.accounts
    .filter((a) => data.payments.some((p) => p.account_id === a.id))
    .sort((a, b) => a.org_name.localeCompare(b.org_name, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : 1));

  const open = (id: string) => setReview({ id, previous: null });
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
          <div className={cls.tableWrap}>
            <table className={cls.table}>
              <thead className={cls.thead}>
                <tr>
                  <th className={cls.th}>Sent on</th>
                  <th className={cls.th}>School or club</th>
                  <th className={cls.th}>Method</th>
                  <th className={TH_NUM}>Amount</th>
                  <th className={cls.th}>Date paid</th>
                  <th className={cls.th}>Reference</th>
                  <th className={cls.th}>Receipt</th>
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
                      <td className={TD_WIDE}>{orgName(p.account_id)}</td>
                      <td className={TD_NOWRAP}>{PAYMENT_METHOD_LABELS[p.method]}</td>
                      <td className={TD_NUM_TOP}>{formatMoney(p.amount_cents, currency)}</td>
                      <td className={TD_NOWRAP}>{formatDate(p.paid_on)}</td>
                      <td className={`${cls.td} break-words`}>{p.reference || '—'}</td>
                      <td className={cls.td}>
                        <ReceiptLink href={receiptHref(p.id)} type={p.receipt_type} thumbnail onOpen={() => open(p.id)} />
                      </td>
                      <td className={cls.tdAction}>
                        <button type="button" onClick={() => open(p.id)} className={cls.btnApprove}>Review</button>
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
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className={cls.h2}>All payments</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="School or club" htmlFor="payment_school">
            <select id="payment_school" value={schoolId} onChange={(e) => setSchoolId(e.target.value)} className={cls.select}>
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
          <div className={cls.tableWrap}>
            <table className={cls.table}>
              <thead className={cls.thead}>
                <tr>
                  <th className={cls.th}>Sent on</th>
                  <th className={cls.th}>School or club</th>
                  <th className={cls.th}>Method</th>
                  <th className={TH_NUM}>Amount</th>
                  <th className={cls.th}>Date paid</th>
                  <th className={cls.th}>Reference</th>
                  <th className={cls.th}>Receipt</th>
                  <th className={cls.th}>Status</th>
                  <th className={cls.th}>Note</th>
                  <th className={cls.thAction}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className={cls.tbody}>
                {all.map((p) => {
                  const message = paymentMessage(p, data);
                  return (
                    <tr key={p.id} className={cls.tr}>
                      <td className={TD_WHEN}><When iso={p.created_at} /></td>
                      <td className={TD_WIDE}>{orgName(p.account_id)}</td>
                      <td className={TD_NOWRAP}>{PAYMENT_METHOD_LABELS[p.method]}</td>
                      <td className={TD_NUM_TOP}>{formatMoney(p.amount_cents, currency)}</td>
                      <td className={TD_NOWRAP}>{formatDate(p.paid_on)}</td>
                      <td className={`${cls.td} break-words`}>{p.reference || '—'}</td>
                      <td className={cls.td}>
                        <ReceiptLink href={receiptHref(p.id)} type={p.receipt_type} thumbnail onOpen={() => open(p.id)} />
                      </td>
                      <td className={cls.td}>
                        <Badge status={p.status} kind="payment" />
                        {/* The review date sits under the status: one column less (UX review 11). */}
                        {p.reviewed_at && (
                          <div className="mt-1 text-xs text-white/60"><span className="sr-only">Reviewed on </span><When iso={p.reviewed_at} /></div>
                        )}
                      </td>
                      <td className={`${cls.td} min-w-[10rem] break-words`}>{p.review_note ?? '—'}</td>
                      <td className={cls.tdAction}>
                        <div className="flex flex-col items-end gap-1">
                          {p.status === 'pending' ? (
                            <button type="button" onClick={() => open(p.id)} className={cls.btnApprove}>Review</button>
                          ) : (
                            <button type="button" onClick={() => open(p.id)} className={cls.btnRow}>Change decision</button>
                          )}
                          {message && <WhatsAppButton phone={message.phone} text={message.text} small />}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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
