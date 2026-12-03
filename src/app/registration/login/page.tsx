'use client';

// School / club log-in (design 5.3.3). A school that is still logged in goes straight to its dashboard.
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { SchoolDashboard } from '@/lib/registration/types';
import { validateLogin } from '@/lib/registration/validate';
import ContactLine from '../ContactLine';
import PasswordInput from '../PasswordInput';
import { api } from '../request';
import { Notice, cls } from '../ui';

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    // Read here, not with useSearchParams (which needs a Suspense boundary when the page is built).
    setExpired(new URLSearchParams(window.location.search).get('expired') === '1');
    let alive = true;
    void api<SchoolDashboard>('/api/registration/school').then((r) => {
      if (alive && r.ok) router.replace('/registration/dashboard');
    });
    return () => {
      alive = false;
    };
  }, [router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const checked = validateLogin({ username, password });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setError(null);
    setBusy(true);
    const r = await api<{ ok: true; status: string }>('/api/registration/login', { method: 'POST', json: { username, password } });
    if (r.ok) {
      router.replace('/registration/dashboard'); // the button stays busy until the dashboard shows
      return;
    }
    setBusy(false);
    setError(r.error);
  }

  return (
    <main className={cls.authPage}>
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <h1 className={cls.authTitle}>School / club log-in</h1>
          <p className={cls.authSubtitle}>MakeX Lebanon · Registration 2027</p>
          <p className="mt-3 text-xs text-slate-400">
            New for Season 2027: your 2026 academy username and password do not work here.{' '}
            <Link href="/registration/signup" className="font-semibold text-blue-300 hover:text-blue-200 underline">Create a new account</Link>
          </p>
        </div>

        {expired && <div className="mb-4"><Notice tone="info">Your session ended. Please log in again.</Notice></div>}

        <form noValidate onSubmit={(e) => void submit(e)} className={`${cls.authCard} space-y-4`}>
          <div>
            <label htmlFor="username" className={cls.authLabel}>Username</label>
            <input id="username" name="username" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off"
              spellCheck={false} value={username} aria-describedby="username-hint" onChange={(e) => setUsername(e.target.value)}
              className={cls.authInput} />
            {/* Returning users often type the e-mail they gave at sign-up (final review, finding 3). */}
            <p id="username-hint" className="mt-1.5 text-xs text-slate-400">The username you chose when you signed up (not your e-mail).</p>
          </div>
          <div>
            <label htmlFor="password" className={cls.authLabel}>Password</label>
            <PasswordInput id="password" name="password" autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)} className={cls.authInput} />
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <button type="submit" disabled={busy} className={cls.authButton}>{busy ? 'Logging in…' : 'Log in'}</button>
        </form>

        <div className="mt-4 space-y-1 text-center text-sm">
          <p className="text-slate-400">Forgot your password? Ask MakeX Lebanon to reset it.</p>
          <ContactLine />
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm">
          <Link href="/registration/signup" className="text-blue-300 hover:text-blue-200">No account yet? Create one</Link>
          <Link href="/registration" className={cls.backLink}>← Back</Link>
        </div>
      </div>
    </main>
  );
}
