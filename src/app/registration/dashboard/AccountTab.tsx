'use client';

// The school's details (read only: MakeX Lebanon changes them) and the password change (design 5.3.8).
import { useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { formatDateTime, formatPhone } from '@/lib/registration/format';
import { ORG_TYPE_LABELS } from '@/lib/registration/types';
import type { SchoolDashboard } from '@/lib/registration/types';
import { validateNewPassword } from '@/lib/registration/validate';
import PasswordInput from '../PasswordInput';
import { api } from '../request';
import { Badge, Field, Notice, cls, describedBy } from '../ui';

type FieldName = 'current_password' | 'new_password' | 'new_password_repeat';
type Errors = Partial<Record<FieldName, string>>;
const FIELDS: readonly FieldName[] = ['current_password', 'new_password', 'new_password_repeat'];
const isField = (f: string | undefined): f is FieldName => f !== undefined && (FIELDS as readonly string[]).includes(f);
const NEW_PASSWORD_HINT = 'At least 8 characters. Use a new password: not your MakeX Academy password, and not a password you use on another site.';

export default function AccountTab({ data, notify }: { data: SchoolDashboard; notify: (text: string | null) => void }) {
  const router = useRouter();
  const { account } = data;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const contact = data.settings.contact_details.trim();

  function edited(name: FieldName) {
    if (errors[name] !== undefined) {
      setErrors((old) => {
        const copy: Errors = { ...old };
        delete copy[name];
        return copy;
      });
    }
  }

  async function change(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFormError(null);
    notify(null);
    const found: Errors = {};
    if (current.length < 1 || current.length > 200) found.current_password = 'Enter your current password.';
    const checked = validateNewPassword(next, account.username, 'new_password');
    if (!checked.ok) found.new_password = checked.error;
    if (repeat !== next) found.new_password_repeat = 'The two passwords are not the same.';
    const firstWrong = FIELDS.find((f) => found[f] !== undefined);
    if (firstWrong !== undefined) {
      setErrors(found);
      document.getElementById(firstWrong)?.focus();
      return;
    }
    setErrors({});
    setBusy(true);
    const r = await api<{ ok: true }>('/api/registration/password', { method: 'POST', json: { current_password: current, new_password: next } });
    setBusy(false);
    if (!r.ok) {
      if (r.status === 401) {
        router.replace('/registration/login?expired=1');
        return;
      }
      if (isField(r.field)) {
        const one: Errors = {};
        one[r.field] = r.error;
        setErrors(one);
        document.getElementById(r.field)?.focus();
      } else {
        setFormError(r.error);
      }
      return;
    }
    setCurrent('');
    setNext('');
    setRepeat('');
    notify('Password changed. Your other devices were logged out.');
  }

  const details: [string, ReactNode][] = [
    ['School or club', account.org_name],
    ['Type', ORG_TYPE_LABELS[account.org_type]],
    ['Contact person', account.contact_name],
    ['Phone / WhatsApp', formatPhone(account.phone)],
    ['E-mail', account.email],
    ['Username', account.username],
    ['Account created', formatDateTime(account.created_at)],
    ['Status', <Badge key="status" status={account.status} />],
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <section className={cls.card}>
        <h2 className={cls.h2}>Your details</h2>
        <dl className="mt-4 space-y-3 text-sm">
          {details.map(([term, value]) => (
            <div key={term} className="grid gap-0.5 sm:grid-cols-[10rem_1fr] sm:gap-4">
              <dt className="text-white/50">{term}</dt>
              <dd className="min-w-0 break-words text-white">{value}</dd>
            </div>
          ))}
        </dl>
        <p className={`${cls.muted} mt-4 whitespace-pre-line break-words`}>
          {`To change these details, contact MakeX Lebanon${contact === '' ? '.' : `: ${contact}`}`}
        </p>
      </section>

      <section className={cls.card}>
        <h2 className={cls.h2}>Change password</h2>
        <form noValidate onSubmit={(e) => void change(e)} className="mt-4 space-y-4">
          {/* The username, for password managers only. */}
          <input type="text" name="username" autoComplete="username" value={account.username} readOnly hidden />
          <Field label="Current password *" htmlFor="current_password" error={errors.current_password}>
            <PasswordInput id="current_password" autoComplete="current-password" value={current} className={cls.input}
              aria-invalid={errors.current_password !== undefined}
              aria-describedby={describedBy('current_password', false, errors.current_password)}
              onChange={(e) => { setCurrent(e.target.value); edited('current_password'); }} />
          </Field>
          <Field label="New password *" htmlFor="new_password" hint={NEW_PASSWORD_HINT} error={errors.new_password}>
            <PasswordInput id="new_password" autoComplete="new-password" value={next} className={cls.input}
              aria-invalid={errors.new_password !== undefined} aria-describedby={describedBy('new_password', true, errors.new_password)}
              onChange={(e) => { setNext(e.target.value); edited('new_password'); }} />
          </Field>
          <Field label="Type the new password again *" htmlFor="new_password_repeat" error={errors.new_password_repeat}>
            <PasswordInput id="new_password_repeat" autoComplete="new-password" value={repeat} className={cls.input}
              aria-invalid={errors.new_password_repeat !== undefined}
              aria-describedby={describedBy('new_password_repeat', false, errors.new_password_repeat)}
              onChange={(e) => { setRepeat(e.target.value); edited('new_password_repeat'); }} />
          </Field>
          {formError && <Notice tone="error">{formError}</Notice>}
          <button type="submit" disabled={busy} className={cls.btnPrimary}>{busy ? 'Saving…' : 'Change password'}</button>
        </form>
      </section>
    </div>
  );
}
