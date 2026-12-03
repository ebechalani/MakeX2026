'use client';

// The settings (design 5.4, Settings): one form, every field sent with the organiser password (route 18). After a save
// the form shows the settings as the server stored them (cleaned text, currency in capitals). The form's values live in
// the page (the `draft`), so that edits not saved yet survive a visit to another tab (UX review 16).
import { useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { CURRENCIES } from '@/lib/registration/types';
import type { Settings } from '@/lib/registration/types';
import { validateAdminConfirm, validateSettings } from '@/lib/registration/validate';
import PasswordInput from '../PasswordInput';
import { api } from '../request';
import { Field, Notice, cls, scrollBehavior } from '../ui';
import type { AdminTabProps } from './page';

type FieldName = 'contact_details' | 'registration_open' | 'closing_date' | 'reference_date' | 'currency'
  | 'allow_multi_category' | 'bank_details' | 'omt_details' | 'whish_details' | 'admin_password';
type Errors = Partial<Record<FieldName, string>>;
/** The values of the settings form, as typed. */
export type SettingsForm = {
  contact_details: string; registration_open: boolean; closing_date: string; reference_date: string; currency: string;
  allow_multi_category: boolean; bank_details: string; omt_details: string; whish_details: string;
};
type Form = SettingsForm;

const FIELDS: readonly FieldName[] = ['contact_details', 'registration_open', 'closing_date', 'reference_date', 'currency',
  'allow_multi_category', 'bank_details', 'omt_details', 'whish_details', 'admin_password'];
const isField = (f: string | undefined): f is FieldName => f !== undefined && (FIELDS as readonly string[]).includes(f);
/** Values that pass validateSettings. They stand in for a wrong field, so that one check finds every wrong field. */
const VALID: Form = {
  contact_details: 'WhatsApp', registration_open: true, closing_date: '', reference_date: '2027-01-01', currency: 'USD',
  allow_multi_category: true, bank_details: '', omt_details: '', whish_details: '',
};
const PAYMENT_HINT = 'Shown to approved schools on their Fees & payments tab.';

const formOf = (s: Settings): Form => ({
  contact_details: s.contact_details, registration_open: s.registration_open, closing_date: s.closing_date ?? '',
  reference_date: s.reference_date, currency: s.currency, allow_multi_category: s.allow_multi_category,
  bank_details: s.bank_details, omt_details: s.omt_details, whish_details: s.whish_details,
});

/** Every wrong settings field with its sentence (validateSettings itself stops at the first one). */
function fieldErrors(form: Form): Errors {
  const body: Record<string, string | boolean> = { ...form };
  const out: Errors = {};
  for (let i = 0; i < FIELDS.length; i++) {
    const c = validateSettings(body);
    if (c.ok || !isField(c.field) || c.field === 'admin_password' || out[c.field] !== undefined) break;
    out[c.field] = c.error;
    body[c.field] = VALID[c.field];
  }
  return out;
}

export default function SettingsTab({ data, reload, notify, draft, onDraft }: AdminTabProps & {
  draft: SettingsForm | null;                                       // null: the form shows the stored settings
  onDraft: Dispatch<SetStateAction<SettingsForm | null>>;
}) {
  const form = draft ?? formOf(data.settings);
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Amounts are never converted: once a price or a payment exists, the currency stays.
  const currencyLocked = data.categories.some((c) => c.price_cents !== null) || data.payments.length > 0;

  function set<K extends keyof Form>(key: K, value: Form[K]) {
    onDraft((old) => ({ ...(old ?? formOf(data.settings)), [key]: value }));
    if (errors[key] !== undefined) {
      setErrors((old) => {
        const next: Errors = { ...old };
        delete next[key];
        return next;
      });
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFormError(null);
    const found = fieldErrors(form);
    const pw = validateAdminConfirm({ admin_password: password });
    if (!pw.ok) found.admin_password = pw.error;
    const firstWrong = FIELDS.find((f) => found[f] !== undefined);
    if (firstWrong) {
      setErrors(found);
      document.getElementById(firstWrong)?.focus();
      return;
    }
    setErrors({});
    setBusy(true);
    const r = await api<{ settings: Settings }>('/api/registration/admin/settings', {
      method: 'PATCH', json: { ...form, admin_password: password },
    });
    setBusy(false);
    if (!r.ok) {
      if (r.status === 401) {
        void reload();
        return;
      }
      if (isField(r.field)) {
        const next: Errors = {};
        next[r.field] = r.error;
        setErrors(next);
        document.getElementById(r.field)?.focus();
      } else {
        setFormError(r.error);
      }
      return;
    }
    setPassword('');
    const saved = formOf(r.data.settings);
    onDraft(saved);
    notify({ text: 'Settings saved.' });
    window.scrollTo({ top: 0, behavior: scrollBehavior() }); // the notice is under the tabs (a jump with reduced motion)
    // Then the form follows the stored settings again, unless the organiser has started typing meanwhile.
    if (await reload()) onDraft((d) => (d === saved ? null : d));
  }

  const describedBy = (f: FieldName, hint: boolean) =>
    [hint ? `${f}-hint` : '', errors[f] ? `${f}-error` : ''].filter(Boolean).join(' ') || undefined;

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className={`${cls.card} max-w-2xl space-y-5`}>
      <Field label="How schools can contact you *" htmlFor="contact_details" error={errors.contact_details}
        hint="Shown on the log-in page and on every school screen, for example: WhatsApp +961 …">
        <textarea id="contact_details" rows={3} value={form.contact_details} aria-invalid={errors.contact_details !== undefined}
          aria-describedby={describedBy('contact_details', true)}
          onChange={(e) => set('contact_details', e.target.value)} className={cls.textarea} />
      </Field>

      <div>
        <label className={cls.checkRow}>
          <input id="registration_open" type="checkbox" checked={form.registration_open}
            onChange={(e) => set('registration_open', e.target.checked)} className={cls.checkbox} />
          <span>Registration is open: schools can add, change and remove students</span>
        </label>
        {errors.registration_open && <p role="alert" className={cls.fieldError}>{errors.registration_open}</p>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Closing date" htmlFor="closing_date" error={errors.closing_date}
          hint="Optional. Last day schools can change students (Beirut time). Leave empty for no closing date.">
          <input id="closing_date" type="date" value={form.closing_date} aria-invalid={errors.closing_date !== undefined}
            aria-describedby={describedBy('closing_date', true)}
            onChange={(e) => set('closing_date', e.target.value)} className={cls.input} />
        </Field>
        <Field label="Reference date for ages *" htmlFor="reference_date" error={errors.reference_date}
          hint="Students' ages are counted on this date. Changing it does not change students already registered.">
          <input id="reference_date" type="date" value={form.reference_date} aria-invalid={errors.reference_date !== undefined}
            aria-describedby={describedBy('reference_date', true)}
            onChange={(e) => set('reference_date', e.target.value)} className={cls.input} />
        </Field>
      </div>

      <Field label="Currency *" htmlFor="currency" error={errors.currency}
        hint="Choose the currency before you set prices. Amounts are not converted, so it cannot be changed later.">
        <select id="currency" value={form.currency} disabled={currencyLocked} aria-invalid={errors.currency !== undefined}
          aria-describedby={describedBy('currency', true)}
          onChange={(e) => set('currency', e.target.value)} className={`${cls.select} disabled:opacity-50 sm:max-w-[12rem]`}>
          {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </Field>

      <div>
        <label className={cls.checkRow}>
          <input id="allow_multi_category" type="checkbox" checked={form.allow_multi_category}
            onChange={(e) => set('allow_multi_category', e.target.checked)} className={cls.checkbox} />
          <span>A student can be registered in more than one category (each registration is charged)</span>
        </label>
        {errors.allow_multi_category && <p role="alert" className={cls.fieldError}>{errors.allow_multi_category}</p>}
      </div>

      <Field label="Bank transfer details" htmlFor="bank_details" hint={PAYMENT_HINT} error={errors.bank_details}>
        <textarea id="bank_details" rows={4} value={form.bank_details} aria-invalid={errors.bank_details !== undefined}
          aria-describedby={describedBy('bank_details', true)}
          onChange={(e) => set('bank_details', e.target.value)} className={cls.textarea} />
      </Field>
      <Field label="OMT details" htmlFor="omt_details" hint={PAYMENT_HINT} error={errors.omt_details}>
        <textarea id="omt_details" rows={4} value={form.omt_details} aria-invalid={errors.omt_details !== undefined}
          aria-describedby={describedBy('omt_details', true)}
          onChange={(e) => set('omt_details', e.target.value)} className={cls.textarea} />
      </Field>
      <Field label="Whish Money details" htmlFor="whish_details" hint={PAYMENT_HINT} error={errors.whish_details}>
        <textarea id="whish_details" rows={4} value={form.whish_details} aria-invalid={errors.whish_details !== undefined}
          aria-describedby={describedBy('whish_details', true)}
          onChange={(e) => set('whish_details', e.target.value)} className={cls.textarea} />
      </Field>

      {/* For password managers: the organiser password has no username of its own. */}
      <input type="text" name="username" autoComplete="username" value="registration-organiser" readOnly hidden />
      <Field label="Your organiser password *" htmlFor="admin_password" error={errors.admin_password}
        hint="Needed to save the settings, because they include the payment details.">
        <PasswordInput id="admin_password" name="admin_password" autoComplete="current-password" value={password}
          aria-invalid={errors.admin_password !== undefined} aria-describedby={describedBy('admin_password', true)}
          onChange={(e) => { setPassword(e.target.value); if (errors.admin_password) setErrors((old) => ({ ...old, admin_password: undefined })); }}
          className={cls.input} />
      </Field>

      {formError && <Notice tone="error">{formError}</Notice>}

      <div className="flex justify-end">
        <button type="submit" disabled={busy} className={cls.btnPrimary}>{busy ? 'Saving…' : 'Save settings'}</button>
      </div>
    </form>
  );
}
