'use client';

// Sign-up of a school or club (design 5.3.2). The new account is logged in at once and waits for approval.
import { useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { validateSignup } from '@/lib/registration/validate';
import ContactLine from '../ContactLine';
import PasswordInput from '../PasswordInput';
import { api } from '../request';
import { Notice, cls, describedBy } from '../ui';

type FieldName = 'org_name' | 'org_type' | 'contact_name' | 'phone' | 'email' | 'username' | 'password' | 'password_repeat' | 'consent';
type Errors = Partial<Record<FieldName, string>>;
type Checked = Exclude<FieldName, 'password_repeat'>;

const FIELDS: readonly FieldName[] = ['org_name', 'org_type', 'contact_name', 'phone', 'email', 'username', 'password', 'password_repeat', 'consent'];
const isField = (f: string | undefined): f is FieldName => f !== undefined && (FIELDS as readonly string[]).includes(f);
/** The control that receives the focus for a field's error. */
const CONTROL: Record<FieldName, string> = {
  org_name: 'org_name', org_type: 'org_type_school', contact_name: 'contact_name', phone: 'phone', email: 'email',
  username: 'username', password: 'password', password_repeat: 'password_repeat', consent: 'consent',
};
/** Values that pass validateSignup. They stand in for a wrong field, so that one check finds every wrong field. */
const VALID: Record<Checked, string | boolean> = {
  org_name: 'Valid School', org_type: 'school', contact_name: 'Valid Name', phone: '+9613000000', email: 'name@example.com',
  username: 'valid.user', password: 'Kq7-Zt3-Wv9-Rp5', consent: true,
};
const HEADING = 'text-xs font-semibold uppercase tracking-wider text-slate-400';
/** A radio with its word: taller than a check row, so that it is easy to tap on a phone (UX review 20). */
const RADIO_ROW = `${cls.checkRow} py-2`;
// Simulator sign-up (design 5.4): the agreement covers the simulators and the record of their use too.
const CONSENT = 'I confirm that the parents or guardians of the students I will register agreed to share their names, dates of birth and phone numbers with MakeX Lebanon for the MakeX 2027 competition and its simulators, and that MakeX Lebanon records on which days each student uses the simulators, and which ones. MakeX Lebanon keeps the registration data until 31 March 2028 and the simulator use for 90 days, and then deletes them.';

/** Every wrong field with its sentence (validateSignup itself stops at the first one). */
function signupErrors(input: Record<Checked, string | boolean>): Errors {
  const body: Record<string, string | boolean> = { ...input };
  const out: Errors = {};
  for (let i = 0; i < FIELDS.length; i++) {
    const c = validateSignup(body);
    if (c.ok || !isField(c.field) || c.field === 'password_repeat' || out[c.field] !== undefined) break;
    out[c.field] = c.error;
    body[c.field] = VALID[c.field];
  }
  return out;
}

function AuthField({ label, htmlFor, hint, error, children }: {
  label: string; htmlFor: string; hint?: string; error?: string; children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className={cls.authLabel}>{label}</label>
      {children}
      {hint && <p id={`${htmlFor}-hint`} className={cls.hint}>{hint}</p>}
      {error && <p id={`${htmlFor}-error`} role="alert" className={cls.fieldError}>{error}</p>}
    </div>
  );
}

export default function SignupPage() {
  const router = useRouter();
  const [orgName, setOrgName] = useState('');
  const [orgType, setOrgType] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordRepeat, setPasswordRepeat] = useState('');
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState(''); // the honeypot: people never see it
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function edited(name: FieldName) {
    if (errors[name] !== undefined) {
      setErrors((old) => {
        const next: Errors = { ...old };
        delete next[name];
        return next;
      });
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFormError(null);
    const found = signupErrors({
      org_name: orgName, org_type: orgType, contact_name: contactName, phone, email, username, password, consent,
    });
    if (passwordRepeat !== password) found.password_repeat = 'The two passwords are not the same.';
    const firstWrong = FIELDS.find((f) => found[f] !== undefined);
    if (firstWrong !== undefined) {
      setErrors(found);
      document.getElementById(CONTROL[firstWrong])?.focus();
      return;
    }
    setErrors({});
    setBusy(true);
    const r = await api<{ ok: true; status: string }>('/api/registration/signup', {
      method: 'POST',
      json: { org_name: orgName, org_type: orgType, contact_name: contactName, phone, email, username, password, consent: true, website },
    });
    if (r.ok) {
      router.replace('/registration/dashboard'); // logged in at once; the dashboard shows "Waiting for approval"
      return;
    }
    setBusy(false);
    if ((r.status === 400 || r.status === 409) && isField(r.field)) {
      const next: Errors = {};
      next[r.field] = r.error;
      setErrors(next);
      document.getElementById(CONTROL[r.field])?.focus();
    } else {
      setFormError(r.error);
    }
  }

  return (
    <main className={cls.authPage}>
      <div className="w-full max-w-lg">
        <div className="mb-6 text-center">
          <h1 className={cls.authTitle}>Create a school or club account</h1>
          <p className={cls.authSubtitle}>MakeX Lebanon · Registration 2027</p>
        </div>

        <form noValidate onSubmit={(e) => void submit(e)} className={`${cls.authCard} space-y-6`}>
          <p className="text-sm text-slate-400">Fields marked * must be filled in.</p>
          <section className="space-y-4">
            <h2 className={HEADING}>Your school or club</h2>
            <AuthField label="Name of the school or club *" htmlFor="org_name" error={errors.org_name}>
              <input id="org_name" aria-required="true" type="text" autoComplete="organization" value={orgName} aria-invalid={errors.org_name !== undefined}
                aria-describedby={describedBy('org_name', false, errors.org_name)}
                onChange={(e) => { setOrgName(e.target.value); edited('org_name'); }} className={cls.authInput} />
            </AuthField>
            <fieldset className="min-w-0">
              <legend className={cls.authLabel}>School or club? *</legend>
              <div className="flex flex-wrap gap-6">
                <label htmlFor="org_type_school" className={RADIO_ROW}>
                  <input id="org_type_school" type="radio" name="org_type" value="school" checked={orgType === 'school'}
                    aria-describedby={describedBy('org_type', false, errors.org_type)}
                    onChange={() => { setOrgType('school'); edited('org_type'); }} className={cls.checkbox} />
                  School
                </label>
                <label htmlFor="org_type_club" className={RADIO_ROW}>
                  <input id="org_type_club" type="radio" name="org_type" value="club" checked={orgType === 'club'}
                    aria-describedby={describedBy('org_type', false, errors.org_type)}
                    onChange={() => { setOrgType('club'); edited('org_type'); }} className={cls.checkbox} />
                  Club
                </label>
              </div>
              {errors.org_type && <p id="org_type-error" role="alert" className={cls.fieldError}>{errors.org_type}</p>}
            </fieldset>
          </section>

          <section className="space-y-4">
            <h2 className={HEADING}>Contact person</h2>
            <AuthField label="Full name *" htmlFor="contact_name" error={errors.contact_name}>
              <input id="contact_name" aria-required="true" type="text" autoComplete="name" autoCapitalize="words" autoCorrect="off" spellCheck={false}
                value={contactName} aria-invalid={errors.contact_name !== undefined}
                aria-describedby={describedBy('contact_name', false, errors.contact_name)}
                onChange={(e) => { setContactName(e.target.value); edited('contact_name'); }} className={cls.authInput} />
            </AuthField>
            <AuthField label="Phone / WhatsApp *" htmlFor="phone" hint="MakeX Lebanon will contact you on WhatsApp." error={errors.phone}>
              <input id="phone" aria-required="true" type="tel" autoComplete="tel" placeholder="+961 3 123 456" value={phone} aria-invalid={errors.phone !== undefined}
                aria-describedby={describedBy('phone', true, errors.phone)}
                onChange={(e) => { setPhone(e.target.value); edited('phone'); }} className={cls.authInput} />
            </AuthField>
            <AuthField label="E-mail *" htmlFor="email" error={errors.email}>
              <input id="email" aria-required="true" type="email" autoComplete="email" placeholder="name@example.com" value={email}
                aria-invalid={errors.email !== undefined} aria-describedby={describedBy('email', false, errors.email)}
                onChange={(e) => { setEmail(e.target.value); edited('email'); }} className={cls.authInput} />
            </AuthField>
          </section>

          <section className="space-y-4">
            <h2 className={HEADING}>Log-in details</h2>
            <AuthField label="Username *" htmlFor="username" error={errors.username}
              hint="3 to 32 characters: lowercase letters, digits, dot (.), dash (-) or underscore (_).">
              <input id="username" aria-required="true" name="username" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off"
                spellCheck={false} value={username} aria-invalid={errors.username !== undefined}
                aria-describedby={describedBy('username', true, errors.username)}
                onChange={(e) => { setUsername(e.target.value); edited('username'); }} className={cls.authInput} />
            </AuthField>
            <AuthField label="Password *" htmlFor="password" error={errors.password}
              hint="At least 8 characters. Use a new password: not your MakeX Academy password, and not a password you use on another site.">
              <PasswordInput id="password" aria-required="true" name="password" autoComplete="new-password" value={password}
                aria-invalid={errors.password !== undefined} aria-describedby={describedBy('password', true, errors.password)}
                onChange={(e) => { setPassword(e.target.value); edited('password'); edited('password_repeat'); }} className={cls.authInput} />
            </AuthField>
            <AuthField label="Type the password again *" htmlFor="password_repeat" error={errors.password_repeat}>
              <PasswordInput id="password_repeat" aria-required="true" autoComplete="new-password" value={passwordRepeat}
                aria-invalid={errors.password_repeat !== undefined}
                aria-describedby={describedBy('password_repeat', false, errors.password_repeat)}
                onChange={(e) => { setPasswordRepeat(e.target.value); edited('password_repeat'); }} className={cls.authInput} />
            </AuthField>
          </section>

          <section className="space-y-2">
            <label htmlFor="consent" className={cls.checkRow}>
              <input id="consent" type="checkbox" checked={consent} aria-invalid={errors.consent !== undefined}
                aria-describedby={describedBy('consent', false, errors.consent)}
                onChange={(e) => { setConsent(e.target.checked); edited('consent'); }} className={cls.checkbox} />
              <span>{CONSENT}</span>
            </label>
            {errors.consent && <p id="consent-error" role="alert" className={cls.fieldError}>{errors.consent}</p>}
            <ContactLine lead="For questions about these data, or to have them deleted, contact MakeX Lebanon" />
          </section>

          {/* Honeypot: hidden from people and from screen readers; a bot that fills it is refused. */}
          <div className="absolute -left-[9999px] h-px w-px overflow-hidden" aria-hidden="true">
            <label htmlFor="website">Leave this field empty</label>
            <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" value={website}
              onChange={(e) => setWebsite(e.target.value)} />
          </div>

          {formError && <Notice tone="error">{formError}</Notice>}
          <button type="submit" disabled={busy} className={cls.authButton}>{busy ? 'Creating account…' : 'Create account'}</button>
        </form>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm">
          <Link href="/registration/login" className="text-blue-300 hover:text-blue-200">Already have an account? Log in</Link>
          <Link href="/registration" className={cls.backLink}>← Back</Link>
        </div>
      </div>
    </main>
  );
}
