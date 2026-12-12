'use client';

// The organiser's review of one payment (design 5.4, Payments): the receipt, the details, the school's account and the
// look-alike payments, then verify, or reject with a note. After a decision the WhatsApp text is built from the fresh
// overview, so "Left to pay" counts this payment; with "Open the next payment" ticked, the next one opens here.
import { useState } from 'react';
import { WA, formatDate, formatDateTime, formatMoney, statementWords } from '@/lib/registration/format';
import { paymentLookalikes } from '@/lib/registration/logic';
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from '@/lib/registration/types';
import type { AdminOverview, Payment } from '@/lib/registration/types';
import { validateReview } from '@/lib/registration/validate';
import { api } from '../request';
import { Modal } from '../Modal';
import { Badge, Field, Notice, WhatsAppButton, cls, describedBy } from '../ui';
import type { AdminNotice } from './page';

/** The receipt route of the organiser (a 303 to a short-lived link). */
export const receiptHref = (id: string) => `/api/registration/admin/payments/${id}/receipt`;

/**
 * The amber warnings of a payment: the same reference anywhere, or the same amount and date in the same school; next to a
 * payment you recorded, the same reference or the same amount in the same school (paymentLookalikes).
 */
export function lookalikeLines(p: Payment, data: AdminOverview): string[] {
  return paymentLookalikes(p, data.payments).map(({ kind, other }) => {
    const recorded = other.receipt_type === null ? `the payment you recorded on ${formatDateTime(other.created_at)}` : null;
    const when = `${formatDateTime(other.created_at)} (${PAYMENT_STATUS_LABELS[other.status]})`;
    if (kind === 'same_reference') {
      if (recorded) return `Same reference as ${recorded}.`;
      const otherOrg = data.accounts.find((a) => a.id === other.account_id)?.org_name ?? 'another school';
      return `Same reference as the payment of ${otherOrg} sent on ${when}.`;
    }
    return `Possible duplicate: ${kind === 'same_amount' ? 'same amount' : 'same amount and date'} as ${recorded ?? `the payment sent on ${when}`}.`;
  });
}

/**
 * The WhatsApp text of a reviewed payment: verified with the school's current statement, or rejected with its note. A
 * payment the organiser recorded (no receipt) gets the words of a payment received.
 */
export function paymentMessage(p: Payment, data: AdminOverview): { phone: string; text: string } | null {
  const a = data.accounts.find((x) => x.id === p.account_id);
  if (!a || p.status === 'pending') return null;
  const currency = data.settings.currency;
  if (p.status === 'rejected') return { phone: a.phone, text: WA.paymentRejected(a, p, currency) };
  const statement = data.schools.find((s) => s.account.id === p.account_id)?.statement;
  if (!statement) return null;
  return { phone: a.phone, text: p.receipt_type === null ? WA.paymentRecorded(a, p, currency, statement) : WA.paymentVerified(a, p, currency, statement) };
}

/**
 * The note as it is sent (lead decision C8 refuses a hidden character in the note, and a line break or a tab is one):
 * line breaks and tabs become spaces, since the note is shown on one line. When a rejected payment is verified with its
 * rejection note left as it was, the note is dropped, so that the school does not read the old reason on a verified payment.
 */
export function noteToSend(payment: Pick<Payment, 'status' | 'review_note'>, status: 'verified' | 'rejected', note: string): string {
  const oneLine = note.replace(/[\r\n\t]+/g, ' ');
  const unchanged = payment.review_note !== null && oneLine.trim() === payment.review_note;
  return status === 'verified' && payment.status === 'rejected' && unchanged ? '' : oneLine;
}

const DT = 'text-xs font-medium text-white/50';
const DD = 'text-sm text-white break-words';

export default function ReviewModal({ data, paymentId, previous, reload, notify, nextPending, onShowNext, onClose }: {
  data: AdminOverview;
  paymentId: string;
  previous: AdminNotice | null;                                     // the decision just made, when this one opened as "next"
  reload: () => Promise<AdminOverview | null>;
  notify: (n: AdminNotice | null) => void;
  nextPending: (d: AdminOverview, afterId: string) => Payment | null;
  onShowNext: (paymentId: string, previous: AdminNotice) => void;
  onClose: () => void;
}) {
  // "Change decision" starts from the stored note, so that a rejection note can be corrected without typing it again.
  const [note, setNote] = useState(() => data.payments.find((x) => x.id === paymentId)?.review_note ?? '');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [openNext, setOpenNext] = useState(true);
  const [busy, setBusy] = useState<'verified' | 'rejected' | null>(null);

  const p = data.payments.find((x) => x.id === paymentId);
  if (!p) {
    return (
      <Modal title="Payment" onClose={onClose}>
        <div className="space-y-4">
          <Notice tone="error">This payment was not found.</Notice>
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className={cls.btnSecondary}>Close</button>
          </div>
        </div>
      </Modal>
    );
  }

  const payment = p;
  const currency = data.settings.currency;
  const money = (cents: number) => formatMoney(cents, currency);
  const org = data.accounts.find((a) => a.id === payment.account_id)?.org_name ?? 'Unknown school';
  const row = data.schools.find((s) => s.account.id === payment.account_id);
  const w = row ? statementWords(row.statement, currency) : null;
  const href = receiptHref(payment.id);
  const warnings = lookalikeLines(payment, data);
  const wasPending = payment.status === 'pending';
  const recorded = payment.receipt_type === null; // recorded by the organiser: no receipt, no decision (removed in the table)

  /** The note's error, with the focus on the note: the buttons stay in view at the bottom, the note may be scrolled away. */
  function showNoteError(text: string) {
    setNoteError(text);
    document.getElementById('note')?.focus();
  }

  async function decide(status: 'verified' | 'rejected') {
    if (busy) return;
    setFormError(null);
    const sentNote = noteToSend(payment, status, note);
    const checked = validateReview({ status, note: sentNote });
    if (!checked.ok) {
      if (checked.field === 'note') showNoteError(checked.error);
      else setFormError(checked.error);
      return;
    }
    setNoteError(null);
    setBusy(status);
    const r = await api<{ payment: Payment }>(`/api/registration/admin/payments/${payment.id}`, {
      method: 'PATCH', json: { status, note: sentNote },
    });
    if (!r.ok) {
      setBusy(null);
      if (r.status === 401) {
        void reload(); // the page shows the log-in card
        return;
      }
      if (r.field === 'note') showNoteError(r.error);
      else setFormError(r.error);
      if (r.status === 404) void reload();
      return;
    }
    const saved = r.data.payment;
    const fresh = (await reload()) ?? data;
    const message = paymentMessage(saved, fresh);
    const done: AdminNotice = {
      text: saved.status === 'verified' ? 'Payment verified.' : 'Payment rejected.',
      phone: message?.phone, whatsapp: message?.text,
    };
    notify(done);
    const next = wasPending && openNext ? nextPending(fresh, saved.id) : null;
    if (next) onShowNext(next.id, done);
    else onClose();
  }

  return (
    <Modal title={`Payment of ${org}`} onClose={onClose} wide>
      <div className="space-y-5">
        {previous && (
          <Notice tone="success">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span>{previous.text}</span>
              {previous.phone && previous.whatsapp && <WhatsAppButton phone={previous.phone} text={previous.whatsapp} small />}
            </div>
          </Notice>
        )}

        {/* The school's totals first, and the receipt at most a third of a phone screen high, so that the totals and the
            buttons show without scrolling on a phone and on a small laptop (lead decision E4, point 3). */}
        {row && w && (
          <p className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/80">
            {`${org}: total ${w.total} · verified ${money(row.statement.verified_cents)} · not verified yet ${
              money(row.statement.pending_cents)} · ${w.leftLabel === 'Overpaid' ? 'overpaid' : 'left to pay'} ${w.left}`}
          </p>
        )}

        <div className="grid gap-5 md:grid-cols-2">
          <div className="min-w-0">
            {recorded ? (
              <p className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/70">
                No receipt: you recorded this payment (paid outside the portal). It counts as verified.
              </p>
            ) : payment.receipt_type === 'application/pdf' ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className={`${cls.btnSecondary} inline-block`}>Open the PDF</a>
            ) : (
              <>
                {/* Small print must be readable: the picture and the button open the full-size receipt in a new tab. */}
                <a href={href} target="_blank" rel="noopener noreferrer" className="block cursor-zoom-in">
                  <img src={href} alt="Receipt (opens full size in a new tab)" className="w-full max-h-[35dvh] object-contain rounded-lg md:max-h-[60vh]" />
                </a>
                <a href={href} target="_blank" rel="noopener noreferrer" className={`${cls.btnSecondary} mt-2 inline-block`}>
                  Open the receipt in a new tab
                </a>
              </>
            )}
          </div>

          <div className="min-w-0 space-y-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              <div><dt className={DT}>Amount</dt><dd className={`${DD} font-semibold tabular-nums`}>{money(payment.amount_cents)}</dd></div>
              <div><dt className={DT}>Method</dt><dd className={DD}>{PAYMENT_METHOD_LABELS[payment.method]}</dd></div>
              <div><dt className={DT}>Date paid</dt><dd className={DD}>{formatDate(payment.paid_on)}</dd></div>
              <div><dt className={DT}>Reference</dt><dd className={DD}>{payment.reference || '—'}</dd></div>
              <div><dt className={DT}>Sent on</dt><dd className={DD}>{formatDateTime(payment.created_at)}</dd></div>
              <div>
                <dt className={DT}>Status</dt>
                <dd className={DD}>
                  <Badge status={payment.status} kind="payment" />
                  {payment.reviewed_at && <span className="ml-2 text-xs text-white/50">{formatDateTime(payment.reviewed_at)}</span>}
                </dd>
              </div>
              <div className="col-span-2"><dt className={DT}>Note</dt><dd className={DD}>{payment.review_note ?? '—'}</dd></div>
            </dl>

            {warnings.length > 0 && (
              <div className="space-y-1 text-sm text-amber-300">
                {warnings.map((line) => <p key={line}>{line}</p>)}
              </div>
            )}

            <Field label="Note (shown to the school; required to reject)" htmlFor="note" error={noteError ?? undefined}
              hint={payment.status === 'rejected' ? 'Verifying removes this rejection note unless you change it.' : undefined}>
              <textarea id="note" rows={3} value={note} aria-invalid={noteError !== null}
                aria-describedby={describedBy('note', payment.status === 'rejected', noteError)}
                placeholder={`Example: the receipt shows ${formatMoney(100000, currency)}. Please send it again with this amount.`}
                onChange={(e) => { setNote(e.target.value); setNoteError(null); }} className={cls.textarea} />
            </Field>

            {wasPending && (
              <label className={cls.checkRow}>
                <input type="checkbox" checked={openNext} onChange={(e) => setOpenNext(e.target.checked)} className={cls.checkbox} />
                <span>Open the next payment after saving</span>
              </label>
            )}
          </div>
        </div>

        {/* Stuck to the bottom edge of the dialog, which is what scrolls: the decision is always in reach. -bottom-6 and -mx-6
            undo the dialog's padding, so that nothing shows below or beside the bar (lead decision E4, point 3). */}
        <div className="sticky -bottom-6 z-10 -mx-6 space-y-2 border-t border-white/10 bg-[#0f1629] px-6 py-3">
          {formError && <Notice tone="error">{formError}</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            {!recorded && (
              <>
                <button type="button" disabled={busy !== null} onClick={() => void decide('verified')} className={cls.btnApprove}>
                  {busy === 'verified' ? 'Saving…' : 'Verify payment'}
                </button>
                <button type="button" disabled={busy !== null} onClick={() => void decide('rejected')} className={cls.btnDanger}>
                  {busy === 'rejected' ? 'Saving…' : 'Reject payment'}
                </button>
              </>
            )}
            <button type="button" onClick={onClose} className={`${cls.btnSecondary} ml-auto`}>{recorded ? 'Close' : 'Cancel'}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
