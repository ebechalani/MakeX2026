'use client';

// The organiser records a payment that a school or club made outside the portal (route 28): cash in hand, or a transfer
// whose receipt was not sent through the portal. It has no receipt and counts as verified at once: in the club's Fees &
// payments tab, in the organiser's totals, and for the simulator fee (paid once USD 20 or more is verified). Opened from
// the Accounts tab, on an approved or suspended account. A payment recorded by mistake is removed in the Payments tab.
// The window makes the payment's id once when it opens, so that pressing the button again after a lost answer gives back
// the payment already saved (route 28), never a second one. So it cannot be closed while it saves (Cancel, × and Escape
// wait), and it gives up after 30 seconds: no answer by then is a lost answer, and the button can be pressed again. What
// the last press of an account became is kept for the next window of that account (module state, one organiser page)
// until a window on screen has said it: an id whose answer is not known (lost; or a log-out or refusal after a lost
// answer, which says nothing of it) is sent again by that window, so route 28 answers the payment saved with it, or saves
// it then; a payment known saved (the browser closed the window before it could say so), or one the page now shows, is
// said at the top of that window, which makes a new id for another payment. The late answer of a window the browser closed
// speaks under the tabs only for the last press of its id, and never of a payment removed since: while no window on screen
// has said what became of that id, or when its change was not saved. A payment removed in the Payments tab is forgotten,
// and route 28 never records its id again (410).
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { WA, formatDate, formatMoney, statementWords } from '@/lib/registration/format';
import { simFeeCentsOf, simFeeCovered } from '@/lib/registration/logic';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, SIM_FEE_CENTS } from '@/lib/registration/types';
import type { Account, Payment, PaymentMethod, Statement } from '@/lib/registration/types';
import { centsToInput, validatePaymentFields } from '@/lib/registration/validate';
import { api, type ApiResult } from '../request';
import { Modal } from '../Modal';
import { Field, Notice, cls, describedBy } from '../ui';
import type { AdminNotice, AdminTabProps } from './page';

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

/**
 * Per account, the last press that no window on screen has answered yet: its id, and its payment once it is known saved
 * (module state: one organiser page).
 */
const kept = new Map<string, { id: string; saved: Payment | null }>();
/** Per payment id, how many presses sent it (module state): a late answer speaks only for the last one. */
const presses = new Map<string, number>();
/** The payments removed in the Payments tab of this page (module state): a late answer never says that one is saved. */
const removedIds = new Set<string>();

/**
 * What a new window starts with: the id of the last press of this account while its answer is not known and the page
 * does not show it (route 28 then answers that payment, or saves it); else a new id, with the payment of that press when
 * it is known saved or the page shows it, for the window to say so once.
 */
export function startPayment(accountId: string, known: Payment[]): { id: string; lastSaved: Payment | null } {
  const last = kept.get(accountId);
  if (last === undefined) return { id: newPaymentId(), lastSaved: null };
  const saved = known.find((p) => p.id === last.id) ?? last.saved;
  if (saved === null) return { id: last.id, lastSaved: null };
  kept.delete(accountId);
  return { id: newPaymentId(), lastSaved: saved };
}

/**
 * Before the request: this id is kept for the account until a window on screen has answered it (forgetUnanswered). The
 * number of this press of the id, for lastPress.
 */
export function rememberUnanswered(accountId: string, id: string): number {
  kept.set(accountId, { id, saved: null });
  const press = (presses.get(id) ?? 0) + 1;
  presses.set(id, press);
  return press;
}

/** No press sent this id after this one (in any window of this page). */
export function lastPress(id: string, press: number): boolean {
  return presses.get(id) === press;
}

/**
 * The payment was removed in the Payments tab (or was not found there any more): a new window of the account makes a new
 * id and says nothing of it, and a late answer of a window the browser closed says nothing either.
 */
export function paymentRemoved(accountId: string, id: string): void {
  removedIds.add(id);
  forgetUnanswered(accountId, id);
}

/** Removed in the Payments tab of this page (paymentRemoved). */
export function wasRemoved(id: string): boolean {
  return removedIds.has(id);
}

/**
 * The answer says that this payment is saved: the next window of the account says it. Only while that press is still the
 * one kept: a late answer never replaces a later press, nor brings back what a window on screen has said.
 */
export function rememberSaved(accountId: string, payment: Payment): void {
  if (stillKept(accountId, payment.id)) kept.set(accountId, { id: payment.id, saved: payment });
}

/**
 * A window on screen said what became of this id (settlesId), the payment was removed (paymentRemoved), or a late answer
 * found it gone: a new window makes a new id and says nothing.
 */
export function forgetUnanswered(accountId: string, id: string): void {
  if (stillKept(accountId, id)) kept.delete(accountId);
}

/** This id is still kept for the account: no window on screen has said what became of it since, nor was it removed. */
export function stillKept(accountId: string, id: string): boolean {
  return kept.get(accountId)?.id === id;
}

/** The receipts the account sent that wait to be verified, in a sentence (null when none waits). */
export function waitingText(org: string, waiting: number, pendingCents: number, currency: string): string | null {
  if (waiting === 0) return null;
  const money = formatMoney(pendingCents, currency);
  return `${waiting === 1 ? `A receipt of ${money} that ${org} sent is` : `${waiting} receipts (${money} in all) that ${org} sent are`} `
    + 'waiting in the Payments tab. If this is the same money, verify it there instead of recording it here.';
}

/** How long the window waits for the server, and then for the reloaded overview, before it gives up. */
export const ANSWER_WAIT_MS = 30_000;

/** What the window does with the answer of route 28. */
export type RecordAnswer =
  | { kind: 'saved'; payment: Payment }
  | { kind: 'logged_out' }
  | { kind: 'lost'; error: string } // saved or not is unknown: pressing the button again is safe
  | { kind: 'refused'; error: string; field?: string; reload: boolean; idTaken: boolean; removed: boolean };

/**
 * The answer, sorted: no answer (also after ANSWER_WAIT_MS), a server error or an answer cut short is lost; a refusal
 * about the account (gone, or its status changed) reloads the page behind. 503: nothing was saved (the database is not
 * ready). 409: the id is another payment's (idTaken). 410: the payment of this id was removed in the Payments tab, and
 * it is not recorded again (removed).
 */
export function recordAnswer(r: ApiResult<{ payment?: Payment } | null>): RecordAnswer {
  if (r.ok) return r.data?.payment ? { kind: 'saved', payment: r.data.payment } : { kind: 'lost', error: 'Something went wrong. Please try again.' };
  if (r.status === 401) return { kind: 'logged_out' };
  if (r.status === 0 || (r.status >= 500 && r.status !== 503)) return { kind: 'lost', error: r.error };
  return { kind: 'refused', error: r.error, field: r.field, reload: r.status === 400 && r.field === 'account_id', idTaken: r.status === 409,
    removed: r.status === 410 };
}

/**
 * Whether this press settles what is kept for its account (forgetUnanswered): a saved answer that the window said while on
 * screen, an id that is another payment's (409, never saved for this account), or the id of a removed payment (410, never
 * saved again). A lost answer, a log-out or another refusal says nothing of an earlier press with that id; a saved answer
 * that came after the browser closed the window is said by the next window (the notice under the tabs is easily missed or
 * cleared).
 */
export function settlesId(answer: RecordAnswer, shown: boolean): boolean {
  if (answer.kind === 'refused') return answer.idTaken || answer.removed;
  return answer.kind === 'saved' && shown;
}

/** The payment found saved has other values than this press sent: the first press had saved it, and this change is lost. */
export function changeLost(saved: Pick<Payment, 'amount_cents' | 'method' | 'paid_on' | 'reference'>,
  sent: Pick<Payment, 'amount_cents' | 'method' | 'paid_on' | 'reference'>): boolean {
  return saved.amount_cents !== sent.amount_cents || saved.method !== sent.method || saved.paid_on !== sent.paid_on
    || saved.reference !== sent.reference;
}

/** The reloaded overview, or null when the reload fails or has not answered within `ms`. */
export function reloadWithin<T>(reload: () => Promise<T | null>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    const done = (v: T | null) => {
      clearTimeout(timer);
      resolve(v);
    };
    reload().then(done, () => done(null));
  });
}

/** The top of a window opened after a press that no window on screen answered, once that payment is known saved. */
export function lastSavedText(org: string, saved: Pick<Payment, 'amount_cents' | 'method' | 'paid_on'>, currency: string): string {
  return `The last payment you recorded for ${org} is saved: ${formatMoney(saved.amount_cents, currency)} `
    + `(${PAYMENT_METHOD_LABELS[saved.method]}, paid on ${formatDate(saved.paid_on)}). Record another one only if they paid you again.`;
}

/**
 * The notice when a second press found the payment of the first press saved with other values. When the account no longer
 * has fees (rejected or pending since), a payment cannot be recorded for it again: savedNotice says what to do instead.
 */
export function keptText(org: string, saved: Pick<Payment, 'amount_cents' | 'method' | 'paid_on'>, currency: string,
  canRecord = true): string {
  return `Your first press had already recorded a payment of ${formatMoney(saved.amount_cents, currency)} for ${org} `
    + `(${PAYMENT_METHOD_LABELS[saved.method]}, paid on ${formatDate(saved.paid_on)}), so your change was not saved.`
    + (canRecord ? ' If that payment is wrong, remove it in the Payments tab and record it again.' : '');
}

/**
 * The notice after the payment was saved, from the account and its statement as reloaded (statement null when the reload
 * failed: no WhatsApp text, it would show the totals from before the payment). A field changed before a second press:
 * amber, with no WhatsApp text, so that a wrong payment is removed before the club hears of it. An account that has no
 * fees any more (its status changed after the first press, route 28): said in amber, with no fee sentence and no WhatsApp
 * text.
 */
export function savedNotice(o: {
  org: string; saved: Payment; sent: Pick<Payment, 'amount_cents' | 'method' | 'paid_on' | 'reference'>; latest: Account;
  statement: Statement | null; feeLeftAtOpen: number; currency: string;
}): AdminNotice {
  const { saved, sent, latest, statement, currency } = o;
  const owes = latest.status === 'approved' || latest.status === 'suspended';
  const status = latest.status === 'suspended' ? ' Their account is still suspended: press Reactivate to open it again.'
    : owes ? '' : ` Their account is ${latest.status} now: approve it again if they still take part, or remove this payment in the Payments tab.`;
  if (changeLost(saved, sent)) return { text: keptText(o.org, saved, currency, owes) + status, tone: 'warning' };
  const nowPaid = owes && o.feeLeftAtOpen > 0 && statement !== null && simFeeCovered(latest, statement.verified_cents);
  return {
    text: `Payment of ${formatMoney(saved.amount_cents, currency)} recorded for ${o.org}.${nowPaid ? ' Their simulator fee is paid.' : ''}${status}`,
    phone: latest.phone,
    whatsapp: owes && statement !== null ? WA.paymentRecorded(latest, saved, currency, statement) : undefined,
    ...(owes ? {} : { tone: 'warning' as const }), // the organiser decides what becomes of it
  };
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

  // the same id for every press while the window is open, and in a window opened again while the answer of the last press
  // is not known; a new one once that payment is known saved (said at the top of the window)
  const [{ id: paymentId, lastSaved }] = useState(() => startPayment(account.id, data.payments));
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
  // False once the window is gone: the browser can close it while it saves (a second Escape that it no longer lets the
  // page cancel). The answer then goes to the notice under the tabs, and onClose is not called again: it would close
  // another window opened meanwhile.
  const shown = useRef(true);
  // A press of this window had a lost answer: that payment may be saved, whatever a later press is told.
  const lostBefore = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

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
    const press = rememberUnanswered(account.id, paymentId);
    const answer = recordAnswer(await api<{ payment?: Payment } | null>('/api/registration/admin/payments', {
      method: 'POST', json: { id: paymentId, account_id: account.id, method, amount, paid_on: paidOn, reference },
      timeoutMs: ANSWER_WAIT_MS,
    }));
    if (answer.kind === 'saved') rememberSaved(account.id, answer.payment); // the next window says it
    const close = () => {
      if (shown.current) onClose();
    };
    if (answer.kind === 'logged_out') { // the id stays: an earlier press of this window may be saved
      setBusy(false);
      close();
      void reload(); // the page shows the log-in card
      return;
    }
    if (answer.kind !== 'saved') {
      setBusy(false);
      // Lost: the payment may be saved, and the totals above and the page behind show it once reloaded. Pressing the button
      // again sends the same id, so it is never recorded twice.
      const lost = answer.kind === 'lost';
      if (lost) lostBefore.current = true;
      // A window the browser closed says its answer under the tabs for the last press of this id only, and unless a window
      // on screen has said what became of this id since: that window's notice stays.
      const told = shown.current || (lastPress(paymentId, press) && stillKept(account.id, paymentId));
      if (settlesId(answer, shown.current)) forgetUnanswered(account.id, paymentId);
      // Also when the account is gone or its status changed, and after a 410: the payment may have been removed just now
      // (route 28 removes a removed payment that an earlier press brought back), or on another page.
      if (lost || answer.reload || answer.removed) void reload();
      if (!shown.current) {
        if (told) {
          notify({ tone: 'warning', text: !lost && answer.removed
            ? `The payment from ${account.org_name} was not recorded again: it was removed in the Payments tab.`
            : lost || lostBefore.current
              ? `The payment from ${account.org_name} may not be recorded: ${answer.error} Look in the Payments tab before you record it again.`
              : `The payment from ${account.org_name} was not recorded: ${answer.error}` });
        }
      } else if (!lost && isField(answer.field)) setErrors({ [answer.field]: answer.error });
      else setFormError(lost ? `${answer.error} Pressing the button again never records the payment twice.` : answer.error);
      return;
    }
    // The club's account and statement after the payment, from the reloaded overview (within 30 seconds); the first press
    // may have been saved with other values (savedNotice says so).
    const fresh = await reloadWithin(reload, ANSWER_WAIT_MS);
    const row = fresh?.schools.find((x) => x.account.id === account.id);
    // A window the browser closed speaks for the last press of this id only, and never of a payment removed since (in this
    // page, or gone from the reloaded overview): while no window on screen has said what became of the id, or when the
    // change of this press was not saved (a window opened meanwhile said the payment, but not that).
    const gone = wasRemoved(paymentId) || (fresh !== null && !fresh.payments.some((p) => p.id === paymentId));
    if (shown.current || (lastPress(paymentId, press) && !gone
      && (stillKept(account.id, paymentId) || changeLost(answer.payment, checked.value)))) {
      notify(savedNotice({ org: account.org_name, saved: answer.payment, sent: checked.value, latest: row?.account ?? account,
        statement: row?.statement ?? null, feeLeftAtOpen, currency }));
    }
    if (gone && !shown.current) forgetUnanswered(account.id, paymentId); // the next window does not say it
    if (settlesId(answer, shown.current)) forgetUnanswered(account.id, paymentId); // said here, whatever the reload did
    close();
  }

  const feeText = simFeeCentsOf(account) === 0
    ? 'This account has no simulator fee.'
    : feeLeft > 0
      ? `Their simulator fee of ${money(SIM_FEE_CENTS)} is paid once ${money(SIM_FEE_CENTS)} or more is verified: `
        + `${money(feeLeft)} to go.`
      : 'Their simulator fee is already paid.';

  return (
    <Modal title={`Record a payment from ${account.org_name}`} onClose={onClose} busy={busy}>
      <form noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
        <p className="text-sm text-white/70">
          {`For money that ${account.org_name} paid you outside the portal: cash in hand, or a transfer whose receipt they did not `
            + (account.status === 'suspended'
              ? 'send here. It counts as verified at once, in their fees and in your totals. Their account is suspended: they will see '
                + 'it, without a receipt, in their Fees & payments tab once you reactivate it.'
              : 'send here. It counts as verified at once, in their Fees & payments tab and in your totals. They see it without a receipt.')}
        </p>
        {lastSaved && <Notice tone="warning" live={false}>{lastSavedText(account.org_name, lastSaved, currency)}</Notice>}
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
          <button type="button" onClick={onClose} disabled={busy} className={cls.btnSecondary}>Cancel</button>
          <button type="submit" disabled={busy} className={cls.btnPrimary}>{busy ? 'Saving…' : 'Record the payment'}</button>
        </div>
      </form>
    </Modal>
  );
}
