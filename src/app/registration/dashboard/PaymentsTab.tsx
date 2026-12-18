'use client';

// Fees & payments: the school's fees (FeesSummary.tsx), how to pay, the receipt form and the school's payments (design
// 5.3.7). One receipt is sent at a time: the button and the fields stay disabled while an upload runs (near the
// 20-receipt cap, a second upload at the same time could be refused). On a phone each payment is a card, so that its
// status and note are seen without scrolling sideways. While no registration has a price, How to pay names the simulator
// fee, which is due all the same (step 2A).
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { formatDate, formatDayLong, formatMoney, statementWords } from '@/lib/registration/format';
import { simFeeCentsOf, simFeeLastDay } from '@/lib/registration/logic';
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, RECEIPT_MAX_BYTES, RECEIPT_TYPES, SIM_FEE_CENTS } from '@/lib/registration/types';
import type { Payment, SchoolDashboard } from '@/lib/registration/types';
import { validatePaymentFields } from '@/lib/registration/validate';
import ContactLine from '../ContactLine';
import CopyButton from '../CopyButton';
import { api } from '../request';
import { Badge, Field, Notice, ReceiptLink, cls, describedBy } from '../ui';
import { TableFrame } from '../TableFrame';
import FeesSummary from './FeesSummary';
import { unansweredRejections } from './OverviewTab';
import { prepareReceipt } from './prepare-receipt';

type FieldName = 'method' | 'amount' | 'paid_on' | 'reference' | 'receipt';
type TextField = Exclude<FieldName, 'receipt'>;
type Errors = Partial<Record<FieldName, string>>;

const FIELDS: readonly FieldName[] = ['method', 'amount', 'paid_on', 'reference', 'receipt'];
const isField = (f: string | undefined): f is FieldName => f !== undefined && (FIELDS as readonly string[]).includes(f);
const PHOTO_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];
const S = {
  attach: 'Attach the receipt (photo or PDF).',
  type: 'The receipt must be a JPEG, PNG or WebP photo, or a PDF.',
  size: 'The receipt must be 4 MB or smaller. Send a smaller photo or a screenshot.',
  sent: 'Receipt sent. MakeX Lebanon will check it. Once it is verified, it counts in Paid (verified).',
  noPrice: 'The prices are not set yet. The amount to pay will appear here when MakeX Lebanon sets them.',
  noDetails: 'MakeX Lebanon has not added payment details yet. Please contact them to pay.',
  rejectedHint: 'A rejected payment is not counted. Read the note, then send the receipt again with the right details.',
  cashHint: 'For cash, upload a photo of the receipt MakeX Lebanon gave you. A payment that Your payments shows as '
    + '"Recorded by MakeX Lebanon" needs no receipt.',
} as const;
const TH_NUM = 'text-right px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap';
const TD_NOWRAP = 'px-3 py-2.5 text-white/80 align-top whitespace-nowrap';
const TD_NUM_TOP = 'px-3 py-2.5 text-white/80 text-right tabular-nums whitespace-nowrap align-top';
const TD_NOTE = 'px-3 py-2.5 text-white/80 align-top min-w-[12rem]';

/** The words in place of the receipt of a payment that MakeX Lebanon recorded (paid outside the portal, no receipt). */
export const RECORDED_BY_ORGANISER = 'Recorded by MakeX Lebanon';

/** The receipt link of a payment, or, for one MakeX Lebanon recorded, the words that say so. */
function Receipt({ p }: { p: Payment }) {
  if (p.receipt_type === null) return <span className="text-xs text-white/60">{RECORDED_BY_ORGANISER}</span>;
  return <ReceiptLink href={`/api/registration/payments/${p.id}/receipt`} type={p.receipt_type} />;
}

/** Every wrong text field of the form with its sentence (validatePaymentFields itself stops at the first one). */
function paymentErrors(b: Record<TextField, string>, today: string): Errors {
  const valid: Record<TextField, string> = { method: 'cash', amount: '1', paid_on: today, reference: '' };
  const body: Record<TextField, string> = { ...b };
  const out: Errors = {};
  for (let i = 0; i < FIELDS.length; i++) {
    const c = validatePaymentFields(body, { today });
    if (c.ok || !isField(c.field) || c.field === 'receipt' || out[c.field] !== undefined) break;
    out[c.field] = c.error;
    body[c.field] = valid[c.field];
  }
  return out;
}

export default function PaymentsTab({ data, reload, notify }: {
  data: SchoolDashboard; reload: () => Promise<unknown>; notify: (text: string | null) => void;
}) {
  const router = useRouter();
  const today = data.window.today;
  const { currency } = data.settings;
  const [method, setMethod] = useState('');
  const [amount, setAmount] = useState('');
  // The date paid follows today (reloaded when the page is shown again) until the school changes it, so that a receipt sent
  // from a tab left open since another day starts on the day it is sent, as the copies of a receipt are told apart by it.
  const [paidOnChoice, setPaidOn] = useState<string | null>(null);
  const paidOn = paidOnChoice ?? today;
  const [reference, setReference] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0); // a new key empties the file input
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The chosen photo as a thumbnail; its object URL is revoked when the file changes.
  useEffect(() => {
    if (!file || !PHOTO_TYPES.includes(file.type)) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function edited(name: FieldName) {
    if (errors[name] !== undefined) {
      setErrors((old) => {
        const next: Errors = { ...old };
        delete next[name];
        return next;
      });
    }
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (busy) return; // one receipt at a time
    setFormError(null);
    notify(null);
    const found = paymentErrors({ method, amount, paid_on: paidOn, reference }, today);
    if (!file || file.size === 0) found.receipt = S.attach;
    else if (file.type !== '' && !(RECEIPT_TYPES as readonly string[]).includes(file.type)) found.receipt = S.type;
    const firstWrong = FIELDS.find((f) => found[f] !== undefined);
    if (firstWrong !== undefined || !file) {
      setErrors(found);
      if (firstWrong !== undefined) document.getElementById(firstWrong)?.focus();
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      // Photos are made smaller and lose their EXIF data; PDFs are sent as they are.
      const upload = PHOTO_TYPES.includes(file.type) ? await prepareReceipt(file) : file;
      if (upload.size > RECEIPT_MAX_BYTES) {
        setErrors({ receipt: S.size });
        return;
      }
      const form = new FormData();
      form.append('method', method);
      form.append('amount', amount);
      form.append('paid_on', paidOn);
      form.append('reference', reference);
      form.append('receipt', upload, upload.name);
      const r = await api<{ payment: Payment }>('/api/registration/payments', { method: 'POST', form });
      if (!r.ok) {
        if (r.status === 401) {
          router.replace('/registration/login?expired=1');
          return;
        }
        if (isField(r.field)) {
          const next: Errors = {};
          next[r.field] = r.error;
          setErrors(next);
        } else {
          setFormError(r.error);
        }
        if (r.status === 403) void reload(); // the account's status changed meanwhile
        return;
      }
      notify(S.sent);
      setMethod('');
      setAmount('');
      setPaidOn(null);
      setReference('');
      setFile(null);
      setFileKey((k) => k + 1);
      void reload();
    } finally {
      setBusy(false);
    }
  }

  const s = data.statement;
  const w = s ? statementWords(s, currency) : null;
  // Design 3.7: "not set yet" only when nothing is due while registrations wait for a price, as in Your fees above
  // (correctness review 2: a school with no students and no prices set read "not set yet" here and an amount there).
  // This one line goes next to the payment details. The notes on the total and on what is not verified yet are in Your
  // fees, just above: here they were said a second time (the lead's browser look; they came here with UX review 10).
  const noPrice = s === null || w === null || (s.due_cents === 0 && s.unpriced_students > 0);
  // Step 2A: registrations that all wait for a price still owe the simulator fee, and the codes are paused from the stop day
  // while it is not verified, so the line names the fee and its last day rather than "wait for the prices" (review of
  // step 2A), unless what is verified or waiting to be verified (receipts and recorded payments) makes it up. The rest of
  // the amount comes with the prices.
  const feeFirst = s !== null && simFeeCentsOf(data.account) > 0 && s.verified_cents + s.pending_cents < SIM_FEE_CENTS;
  const lastDay = simFeeLastDay(data.account);
  const feeSoFar = s !== null && s.verified_cents > 0 ? ` (${formatMoney(s.verified_cents, currency)} verified so far)` : '';
  const feeLine = `The simulator fee of ${formatMoney(SIM_FEE_CENTS, currency)} is due `
    + `${today <= lastDay ? `by ${formatDayLong(lastDay)}` : 'now'}${feeSoFar}. The rest of the amount to pay will appear here `
    + 'when MakeX Lebanon sets the prices.';
  const firstLine = noPrice || w === null ? (feeFirst ? feeLine : S.noPrice) : `${w.leftLabel}: ${w.left}`;
  const details = [
    { title: 'Bank transfer', text: data.settings.bank_details },
    { title: 'OMT', text: data.settings.omt_details },
    { title: 'Whish Money', text: data.settings.whish_details },
  ].filter((d) => d.text.trim() !== '');
  const payments = [...data.payments].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  // Only while a rejected receipt is still to be sent again (the notice of FeesSummary says which).
  const anyRejected = unansweredRejections(data.payments, data.statement).length > 0;
  const isPhoto = file !== null && PHOTO_TYPES.includes(file.type);

  return (
    <div className="space-y-6">
      <FeesSummary data={data} />

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <section className={cls.card}>
          <h2 className={cls.h2}>How to pay</h2>
          <p className="mt-2 text-sm text-white/80">{firstLine}</p>
          {details.length > 0 ? (
            details.map((d) => (
              <div key={d.title} className="mt-4 border-t border-white/10 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">{d.title}</h3>
                  <CopyButton text={d.text} />
                </div>
                <p className="mt-1 whitespace-pre-line break-words text-sm text-white/70">{d.text}</p>
              </div>
            ))
          ) : (
            <div className="mt-4 space-y-2">
              <p className="text-sm text-white/70">{S.noDetails}</p>
              <ContactLine contact={data.settings.contact_details} />
            </div>
          )}
        </section>

        <section className={cls.card}>
          <h2 className={cls.h2}>Send a payment receipt</h2>
          <form noValidate onSubmit={(e) => void send(e)} className="mt-4 space-y-4">
            <p className={cls.muted}>Fields marked * must be filled in.</p>
            {/* Disabled while the receipt is sent: the form empties afterwards, so an edit made meanwhile would be lost. */}
            <fieldset disabled={busy} className="m-0 min-w-0 space-y-4 border-0 p-0">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="How did you pay? *" htmlFor="method" error={errors.method}>
                  <select id="method" value={method} aria-required="true" aria-invalid={errors.method !== undefined}
                    aria-describedby={describedBy('method', false, errors.method)}
                    onChange={(e) => { setMethod(e.target.value); edited('method'); }} className={cls.select}>
                    <option value="">Select…</option>
                    {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
                  </select>
                </Field>
                <Field label={`Amount (${currency}) *`} htmlFor="amount" error={errors.amount}>
                  <input id="amount" type="text" inputMode="decimal" placeholder="120.00" autoComplete="off" value={amount}
                    aria-required="true" aria-invalid={errors.amount !== undefined} aria-describedby={describedBy('amount', false, errors.amount)}
                    onChange={(e) => { setAmount(e.target.value); edited('amount'); }} className={cls.input} />
                </Field>
                <Field label="Date paid *" htmlFor="paid_on" error={errors.paid_on}>
                  <input id="paid_on" type="date" min="2026-01-01" max={today} value={paidOn} aria-required="true"
                    aria-invalid={errors.paid_on !== undefined}
                    aria-describedby={describedBy('paid_on', false, errors.paid_on)}
                    onChange={(e) => { setPaidOn(e.target.value); edited('paid_on'); }} className={cls.input} />
                </Field>
                <Field label="Reference" htmlFor="reference" hint="Optional. Transfer number, OMT or Whish reference." error={errors.reference}>
                  <input id="reference" type="text" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                    value={reference} aria-invalid={errors.reference !== undefined}
                    aria-describedby={describedBy('reference', true, errors.reference)}
                    onChange={(e) => { setReference(e.target.value); edited('reference'); }} className={cls.input} />
                </Field>
              </div>
              <Field label="Receipt *" htmlFor="receipt" error={errors.receipt}
                hint={method === 'cash' ? S.cashHint : 'A photo or a PDF of the receipt (4 MB at most).'}>
                <input key={fileKey} id="receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
                  aria-required="true" aria-invalid={errors.receipt !== undefined} aria-describedby={describedBy('receipt', true, errors.receipt)}
                  onChange={(e) => { setFile(e.target.files?.[0] ?? null); edited('receipt'); }} className={cls.file} />
              </Field>
              {file && (
                <div className="flex items-center gap-3">
                  {isPhoto
                    ? previewUrl && <img src={previewUrl} alt="Receipt preview" className="h-16 w-16 rounded-lg border border-white/10 object-cover" />
                    : <span className="min-w-0 break-all text-sm text-white/70">{file.name}</span>}
                </div>
              )}
            </fieldset>
            {formError && <Notice tone="error">{formError}</Notice>}
            <button type="submit" disabled={busy} className={cls.btnPrimary}>{busy ? 'Sending…' : 'Send receipt'}</button>
          </form>
        </section>
      </div>

      <section className="space-y-2">
        <h2 className={cls.h2}>Your payments</h2>
        {payments.length === 0 ? (
          <div className={cls.card}>
            <p className="text-sm text-white/60">No payment receipts sent yet.</p>
          </div>
        ) : (
          <>
            {/* Phones: one card per payment, the status and the amount first. */}
            <ul className="space-y-3 sm:hidden">
              {payments.map((p) => (
                <li key={p.id} className={cls.card}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge status={p.status} kind="payment" />
                    <span className="font-semibold tabular-nums text-white">{formatMoney(p.amount_cents, currency)}</span>
                  </div>
                  <p className="mt-2 break-words text-sm text-white/70">
                    {[formatDate(p.paid_on), PAYMENT_METHOD_LABELS[p.method], p.reference].filter((x) => x !== '').join(' · ')}
                  </p>
                  {p.review_note && (
                    <p className={`mt-2 break-words text-sm ${p.status === 'rejected' ? 'text-red-300' : 'text-white/80'}`}>
                      {`Note: ${p.review_note}`}
                    </p>
                  )}
                  <div className="mt-3">
                    <Receipt p={p} />
                  </div>
                </li>
              ))}
            </ul>
            <TableFrame label="Your payments" wideOnly>
              <table className={cls.table}>
                <thead className={cls.thead}>
                  <tr>
                    <th className={cls.th}>Date paid</th>
                    <th className={cls.th}>Method</th>
                    <th className={TH_NUM}>Amount</th>
                    <th className={cls.th}>Reference</th>
                    <th className={cls.th}>Status</th>
                    <th className={cls.th}>Note</th>
                    <th className={cls.th}>Receipt</th>
                  </tr>
                </thead>
                <tbody className={cls.tbody}>
                  {payments.map((p) => (
                    <tr key={p.id} className={cls.tr}>
                      <td className={TD_NOWRAP}>{formatDate(p.paid_on)}</td>
                      <td className={TD_NOWRAP}>{PAYMENT_METHOD_LABELS[p.method]}</td>
                      <td className={TD_NUM_TOP}>{formatMoney(p.amount_cents, currency)}</td>
                      <td className={cls.td}>{p.reference === '' ? '—' : p.reference}</td>
                      <td className={cls.td}><Badge status={p.status} kind="payment" /></td>
                      <td className={p.review_note ? TD_NOTE : cls.td}>{p.review_note ?? '—'}</td>
                      {/* A link, not a row action: a plain last column, never over the status and the note. */}
                      <td className={TD_NOWRAP}>
                        <Receipt p={p} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableFrame>
          </>
        )}
        {anyRejected && <p className="text-sm text-white/60">{S.rejectedHint}</p>}
      </section>
    </div>
  );
}
