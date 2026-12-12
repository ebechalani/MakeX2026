'use client';

// The organiser records a payment that a school or club made outside the portal (route 28): cash in hand, or a transfer
// whose receipt was not sent through the portal. It has no receipt and counts as verified at once: in the club's Fees &
// payments tab, in the organiser's totals, and for the simulator fee (paid once USD 20 or more is verified). Opened from
// the Accounts tab, on an approved or suspended account. A payment recorded by mistake is removed in the Payments tab.
// The window makes the payment's id once when it opens, so that pressing the button again after a lost answer gives back
// the payment already saved (route 28), never a second one.
import { useState, type FormEvent } from 'react';
import { WA, formatDate, formatMoney, statementWords } from '@/lib/registration/format';
import { simFeeCentsOf, simFeeCovered } from '@/lib/registration/logic';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, SIM_FEE_CENTS } from '@/lib/registration/types';
import type { Account, Payment, PaymentMethod } from '@/lib/registration/types';
import { centsToInput, validatePaymentFields } from '@/lib/registration/validate';
import { api } from '../request';
import { Modal } from '../Modal';
import { Field, Notice, cls, describedBy } from '../ui';
import type { AdminTabProps } from './page';

type FieldName = 'method' | 'amount' | 'paid_on' | 'reference';
const FIELDS: readonly FieldName[] = ['method', 'amount', 'paid_on', 'reference'];
const isField = (f: string | undefined): f is FieldName => FIELDS.some((x) => x === f);

/** What is left of the simulator fee once the verified payments are counted (0 when it is covered or not owed). */
export function feeLeftCents(a: Pick<Account, 'status' | 'sim_fee_waived'>, verifiedCents: number): number {
  return simFeeCovered(a, verifiedCents) ? 0 : simFeeCentsOf(a) - verifiedCents;
}

/** A new payment id (UUID v4), from the browser's strong generator. */
export function newPaymentId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** The receipts the account sent that wait to be verified, in a sentence (null when none waits). */
export function waitingText(org: string, waiting: number, pendingCents: number, currency: string): string | null {
  if (waiting === 0) return null;
  const money = formatMoney(pendingCents, currency);
  return `${waiting === 1 ? `A receipt of ${money} that ${org} sent is` : `${waiting} receipts (${money} in all) that ${org} sent are`} `
    + 'waiting in the Payments tab. If this is the same money, verify it there instead of recording it here.';
}

/** The notice when a second press found the payment of the first press saved with other values. */
export function keptText(org: string, saved: Pick<Payment, 'amount_cents' | 'method' | 'paid_on'>, currency: string): string {
  return `Your first press had already recorded a payment of ${formatMoney(saved.amount_cents, currency)} for ${org} `
    + `(${PAYMENT_METHOD_LABELS[saved.method]}, paid on ${formatDate(saved.paid_on)}), so your change was not saved. If that `
    + 'payment is wrong, remove it in the Payments tab and record it again.';
}

export default function RecordPaymentModal({ account, data, reload, notify, onClose }: AdminTabProps & {
  account: Account; onClose: () => void;
}) {
  const currency = data.settings.currency;
  const today = data.window.today;
  const money = (cents: number) => formatMoney(cents, currency);
  const statement = data.schools.find((r) => r.account.id === account.id)?.statement ?? null;
  const verified = statement?.verified_cents ?? 0;
  const pending = statement?.pending_cents ?? 0;
  const feeLeft = feeLeftCents(account, verified);
  const w = statement ? statementWords(statement, currency) : null;
  const waiting = waitingText(account.org_name, data.payments.filter((p) => p.account_id === account.id && p.status === 'pending').length,
    pending, currency);

  const [paymentId] = useState(newPaymentId); // the same id for every press while the window is open
  const [feeLeftAtOpen] = useState(feeLeft); // a lost answer reloads the totals: the notice still says when this paid the fee
  const [method, setMethod] = useState<PaymentMethod>('cash');
  // The rest of the simulator fee when it is not covered yet, counting the receipts that wait to be verified (they may be
  // the same money); else the organiser types what was received.
  const [amount, setAmount] = useState(() => {
    const rest = feeLeftCents(account, verified + pending);
    return rest > 0 ? centsToInput(rest) : '';
  });
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const edited = (f: FieldName) => setErrors((e) => ({ ...e, [f]: undefined }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFormError(null);
    const checked = validatePaymentFields({ method, amount, paid_on: paidOn, reference }, { today });
    if (!checked.ok) {
      if (isField(checked.field)) setErrors({ [checked.field]: checked.error });
      else setFormError(checked.error);
      return;
    }
    setErrors({});
    setBusy(true);
    const r = await api<{ payment: Payment }>('/api/registration/admin/payments', {
      method: 'POST', json: { id: paymentId, account_id: account.id, method, amount, paid_on: paidOn, reference },
    });
    if (!r.ok) {
      setBusy(false);
      if (r.status === 401) {
        onClose();
        void reload(); // the page shows the log-in card
        return;
      }
      // The answer was lost, and the payment may be saved: the totals above and the page behind show it. Pressing the
      // button again sends the same id, so it is never recorded twice.
      const lost = r.status === 0 || (r.status >= 500 && r.status !== 503);
      if (isField(r.field)) setErrors({ [r.field]: r.error });
      else setFormError(lost ? `${r.error} Pressing the button again never records the payment twice.` : r.error);
      if ((r.status === 400 && r.field === 'account_id') || lost) void reload(); // also when the account is gone or its status changed
      return;
    }
    const saved = r.data.payment;
    // The club's statement after the payment, from the reloaded overview; when the reload fails, no WhatsApp text (it
    // would show the totals from before the payment).
    const fresh = await reload();
    const row = fresh?.schools.find((x) => x.account.id === account.id);
    const latest = row?.account ?? account;
    // The first press was saved, its answer was lost, and a field was changed before this press: the payment keeps the
    // values of the first press. Said plainly, with no WhatsApp text, so that a wrong payment is removed before the club
    // hears of it.
    const sent = checked.value;
    if (saved.amount_cents !== sent.amount_cents || saved.method !== sent.method || saved.paid_on !== sent.paid_on
      || saved.reference !== sent.reference) {
      notify({ text: keptText(account.org_name, saved, currency) });
      onClose();
      return;
    }
    const nowPaid = feeLeftAtOpen > 0 && row !== undefined && simFeeCovered(latest, row.statement.verified_cents);
    const paused = latest.status === 'suspended' ? ' Their account is still suspended: press Reactivate to open it again.' : '';
    notify({
      text: `Payment of ${money(saved.amount_cents)} recorded for ${account.org_name}.${nowPaid ? ' Their simulator fee is paid.' : ''}${paused}`,
      phone: latest.phone,
      whatsapp: row ? WA.paymentRecorded(latest, saved, currency, row.statement) : undefined,
    });
    onClose();
  }

  const feeText = simFeeCentsOf(account) === 0
    ? 'This account has no simulator fee.'
    : feeLeft > 0
      ? `Their simulator fee of ${money(SIM_FEE_CENTS)} is paid once ${money(SIM_FEE_CENTS)} or more is verified: `
        + `${money(feeLeft)} to go.`
      : 'Their simulator fee is already paid.';

  return (
    <Modal title={`Record a payment from ${account.org_name}`} onClose={onClose}>
      <form noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
        <p className="text-sm text-white/70">
          {`For money that ${account.org_name} paid you outside the portal: cash in hand, or a transfer whose receipt they did not `
            + (account.status === 'suspended'
              ? 'send here. It counts as verified at once, in their fees and in your totals. Their account is suspended: they will see '
                + 'it, without a receipt, in their Fees & payments tab once you reactivate it.'
              : 'send here. It counts as verified at once, in their Fees & payments tab and in your totals. They see it without a receipt.')}
        </p>
        {statement && w && (
          <p className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/80">
            {`Now: total ${w.total} · verified ${money(verified)}${pending > 0 ? ` · not verified yet ${money(pending)}` : ''} · `
              + `${w.leftLabel === 'Overpaid' ? 'overpaid' : 'left to pay'} ${w.left}`}
          </p>
        )}
        {waiting && <Notice tone="warning" live={false}>{waiting}</Notice>}
        <p className="text-sm text-white/70">{feeText}</p>
        <p className={cls.muted}>Fields marked * must be filled in.</p>
        <fieldset disabled={busy} className="m-0 min-w-0 space-y-4 border-0 p-0">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Amount received (${currency}) *`} htmlFor="record_amount" error={errors.amount}>
              <input id="record_amount" type="text" inputMode="decimal" placeholder="20.00" autoComplete="off" value={amount} autoFocus
                aria-required="true" aria-invalid={errors.amount !== undefined} aria-describedby={describedBy('record_amount', false, errors.amount)}
                onChange={(e) => { setAmount(e.target.value); edited('amount'); }} className={cls.input} />
            </Field>
            <Field label="How did they pay? *" htmlFor="record_method" error={errors.method}>
              <select id="record_method" value={method} aria-required="true" aria-invalid={errors.method !== undefined}
                aria-describedby={describedBy('record_method', false, errors.method)}
                onChange={(e) => { setMethod(PAYMENT_METHODS.find((m) => m === e.target.value) ?? 'cash'); edited('method'); }}
                className={cls.select}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
              </select>
            </Field>
            <Field label="Date paid *" htmlFor="record_paid_on" error={errors.paid_on}>
              <input id="record_paid_on" type="date" min="2026-01-01" max={today} value={paidOn} aria-required="true"
                aria-invalid={errors.paid_on !== undefined} aria-describedby={describedBy('record_paid_on', false, errors.paid_on)}
                onChange={(e) => { setPaidOn(e.target.value); edited('paid_on'); }} className={cls.input} />
            </Field>
            <Field label="Reference or note" htmlFor="record_reference" error={errors.reference}
              hint="Optional, and shown to them. Example: cash received at the training.">
              <input id="record_reference" type="text" autoComplete="off" value={reference} aria-invalid={errors.reference !== undefined}
                aria-describedby={describedBy('record_reference', true, errors.reference)}
                onChange={(e) => { setReference(e.target.value); edited('reference'); }} className={cls.input} />
            </Field>
          </div>
        </fieldset>
        {formError && <Notice tone="error">{formError}</Notice>}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={cls.btnSecondary}>Cancel</button>
          <button type="submit" disabled={busy} className={cls.btnPrimary}>{busy ? 'Saving…' : 'Record the payment'}</button>
        </div>
      </form>
    </Modal>
  );
}
