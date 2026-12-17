'use client';

// The organiser's side of Registration 2027 (design 5.4): the log-in card, then six tabs over one overview. A 401 before
// the dashboard was shown means "not logged in"; after, the session ended (after 12 hours, or when the organiser password
// changed) and the log-in card says so. A tab that gets a 401 calls reload(), which lands here and shows the card.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { AdminOverview } from '@/lib/registration/types';
import PasswordInput from '../PasswordInput';
import { api } from '../request';
import { Notice, PageHeader, TabPanel, Tabs, WhatsAppButton, cls, onShownAgain, scrollBehavior } from '../ui';
import AccountsTab, { firstAccountsView, type AccountsView } from './AccountsTab';
import CategoriesTab from './CategoriesTab';
import PaymentsTab from './PaymentsTab';
import SettingsTab, { type SettingsForm } from './SettingsTab';
import StudentsTab from './StudentsTab';
import SummaryTab from './SummaryTab';

/**
 * The notice under the tabs: green for what was done, amber (tone warning) for what the organiser must check. With a
 * phone and a text it also offers the WhatsApp message.
 */
export type AdminNotice = { text: string; phone?: string; whatsapp?: string; tone?: 'success' | 'warning' };

/** The notice under the tabs, with its Dismiss button. */
export function AdminNoticeBox({ notice, onDismiss }: { notice: AdminNotice; onDismiss: () => void }) {
  const tone = notice.tone ?? 'success';
  return (
    <Notice tone={tone} live={false}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 break-words">{notice.text}</span>
        {notice.phone && notice.whatsapp && <WhatsAppButton phone={notice.phone} text={notice.whatsapp} />}
        <button type="button" onClick={onDismiss}
          className={`-my-2 ml-auto rounded-lg px-3 py-2 text-xs font-semibold underline underline-offset-2 hover:text-white ${
            tone === 'warning' ? 'text-amber-200/80' : 'text-emerald-200/80'}`}>
          Dismiss
        </button>
      </div>
    </Notice>
  );
}

/** The props of every tab but the Summary. reload resolves to the new overview, or to null on an error. */
export type AdminTabProps = {
  data: AdminOverview;
  reload: () => Promise<AdminOverview | null>;
  notify: (n: AdminNotice | null) => void;
};

type Tab = 'summary' | 'accounts' | 'students' | 'payments' | 'categories' | 'settings';
type Stage = 'loading' | 'login' | 'error' | 'dashboard';

const OVERVIEW = '/api/registration/admin/overview';
const GENERIC = 'Something went wrong. Please try again.';
const LOGOUT_FAILED = 'You are still logged in: the log-out did not reach the server. Check your connection and try again.';

/** The organiser log-in (route 12). Its errors are the server's sentences. */
function LoginCard({ expired, onLoggedIn }: { expired: boolean; onLoggedIn: () => Promise<AdminOverview | null> }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    const r = await api<{ ok: true }>('/api/registration/admin/login', { method: 'POST', json: { password } });
    if (!r.ok) {
      setBusy(false);
      setError(r.error);
      return;
    }
    // The button stays busy until the dashboard shows. Still here afterwards: the browser did not keep the cookie.
    if ((await onLoggedIn()) === null) {
      setBusy(false);
      setError(GENERIC);
    }
  }

  return (
    <main className={cls.authPage}>
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <h1 className={cls.authTitle}>Registration 2027 · Organiser</h1>
          <p className={cls.authSubtitle}>Enter the organiser password.</p>
        </div>

        {expired && <div className="mb-4"><Notice tone="info">Your session ended. Please log in again.</Notice></div>}

        <form noValidate onSubmit={(e) => void submit(e)} className={`${cls.authCard} space-y-4`}>
          {/* A fixed name, for password managers only: the organiser has no username. */}
          <input type="text" name="username" autoComplete="username" value="registration-organiser" readOnly hidden />
          <div>
            <label htmlFor="password" className={cls.authLabel}>Organiser password</label>
            <PasswordInput id="password" name="password" autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)} className={cls.authInput} />
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <button type="submit" disabled={busy} className={cls.authButton}>{busy ? 'Logging in…' : 'Log in'}</button>
        </form>

        <div className="mt-6 text-center">
          <Link href="/registration" className={cls.backLink}>← Back to Registration</Link>
        </div>
      </div>
    </main>
  );
}

export default function OrganiserPage() {
  const [stage, setStage] = useState<Stage>('loading');
  const [data, setData] = useState<AdminOverview | null>(null);
  const [expired, setExpired] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('summary');
  const [notice, setNotice] = useState<AdminNotice | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // What a tab shows that must survive a visit to another tab: the Accounts filter and search (UX review 17) and the
  // Settings form not saved yet (UX review 16). Both are forgotten at log-out.
  const [accountsView, setAccountsView] = useState<AccountsView | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<SettingsForm | null>(null);
  const shownOnce = useRef(false);
  const noticeRef = useRef<HTMLDivElement>(null);

  // GET the overview. A 401 clears the data, so that nothing of the schools stays on screen behind the log-in card.
  // `quiet`: a check that nobody asked for (the page shown again) leaves any other error unsaid.
  const load = useCallback(async (quiet: boolean): Promise<AdminOverview | null> => {
    const r = await api<AdminOverview>(OVERVIEW);
    if (r.ok) {
      shownOnce.current = true;
      setData(r.data);
      setAccountsView((v) => v ?? firstAccountsView(r.data));
      setLoadError(null);
      setExpired(false);
      setStage('dashboard');
      return r.data;
    }
    if (r.status === 401) {
      setExpired(shownOnce.current);
      setData(null);
      setNotice(null);
      setLoadError(null);
      setStage('login');
      return null;
    }
    if (quiet) return null;
    setLoadError(r.error); // 503 when Registration is not set up; any other error, or no connection
    setStage((s) => (s === 'dashboard' ? s : 'error'));
    return null;
  }, []);
  const reload = useCallback(() => load(false), [load]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Lead decision E6: back on this tab after another tab or app, ask the server again, so that a session that ended
  // meanwhile (log-out in another tab, a new organiser password) shows the log-in card before anything is typed. Only
  // while the dashboard shows: the log-in card stays as it is.
  useEffect(() => (stage === 'dashboard' ? onShownAgain(document, () => void load(true)) : undefined), [stage, load]);

  // A page restored from the back/forward cache shows what it showed when the organiser left. Ask the server again, so
  // that a session that ended meanwhile (log-out in another tab, expiry, a new organiser password) clears the screen.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) void reload();
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [reload]);

  // The notice sits under the tabs, often far above the button that was pressed: bring it into view.
  useEffect(() => {
    if (notice) noticeRef.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
  }, [notice]);

  async function refresh() {
    setRefreshing(true);
    try {
      await reload();
    } finally {
      setRefreshing(false);
    }
  }

  // The cookie is HttpOnly: only the server's answer can remove it. When the log-out fails, ask the server whether the
  // session still works, and say so when it does (a shared computer must not stay logged in).
  async function logout() {
    const r = await api<{ ok: true }>('/api/registration/admin/logout', { method: 'POST', json: {} });
    if (!r.ok && (await api<AdminOverview>(OVERVIEW)).status !== 401) {
      setLoadError(LOGOUT_FAILED);
      return;
    }
    shownOnce.current = false;
    setData(null);
    setNotice(null);
    setLoadError(null);
    setExpired(false);
    setTab('summary');
    setAccountsView(null);
    setSettingsDraft(null);
    setStage('login');
  }

  if (stage === 'loading') {
    return (
      <main className={cls.authPage}>
        <p className="text-center text-sm text-white/50">Loading…</p>
      </main>
    );
  }

  if (stage === 'login') return <LoginCard expired={expired} onLoggedIn={reload} />;

  if (stage === 'error' || data === null) {
    return (
      <main className={cls.authPage}>
        <div className="w-full max-w-md space-y-3">
          <Notice tone="error">{loadError ?? GENERIC}</Notice>
          <button type="button" onClick={() => void refresh()} disabled={refreshing} className={cls.btnSecondary}>
            {refreshing ? 'Loading…' : 'Try again'}
          </button>
        </div>
      </main>
    );
  }

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'summary', label: 'Summary' },
    { id: 'accounts', label: 'Accounts', count: data.totals.pending_accounts },
    { id: 'students', label: 'Students' },
    { id: 'payments', label: 'Payments', count: data.payments.filter((p) => p.status === 'pending').length },
    { id: 'categories', label: 'Categories & prices' },
    { id: 'settings', label: 'Settings' },
  ];
  const changeTab = (t: Tab) => {
    setTab(t);
    setNotice(null);
  };
  const props: AdminTabProps = { data, reload, notify: setNotice };

  return (
    <main className={cls.page}>
      {/* Wider than cls.container (max-w-5xl), like the site's other organiser pages (admin, academy): the Students and
          All payments tables have 10 and 11 columns, and at max-w-5xl their last columns hid under the sticky actions
          column even on a 1440 px screen. */}
      <div className="max-w-7xl mx-auto">
        <PageHeader
          title="Registration 2027 · Organiser"
          subtitle="MakeX Lebanon · Season 2027"
          right={(
            <>
              <button type="button" onClick={() => void refresh()} disabled={refreshing} className={cls.btnSecondary}>Refresh</button>
              <button type="button" onClick={() => void logout()} className={cls.btnLogout}>Log out</button>
            </>
          )}
        />
        <div className="space-y-4">
          {loadError && <Notice tone="error">{loadError}</Notice>}
          <div>
            <Tabs name="organiser" label="Organiser" tabs={tabs} active={tab} onChange={changeTab} variant="pills" />
            {/* Always in the page, so that screen readers announce the text put into it (UX review 22). */}
            <div ref={noticeRef} role="status" aria-live="polite" className="scroll-mt-4">
              {notice && (
                <div className="mt-4">
                  <AdminNoticeBox notice={notice} onDismiss={() => setNotice(null)} />
                </div>
              )}
            </div>
          </div>
          <TabPanel name="organiser" active={tab} className="pt-2">
            {tab === 'summary' && <SummaryTab data={data} />}
            {tab === 'accounts' && (
              <AccountsTab {...props} view={accountsView ?? firstAccountsView(data)} onView={setAccountsView} />
            )}
            {tab === 'students' && <StudentsTab {...props} />}
            {tab === 'payments' && <PaymentsTab {...props} />}
            {tab === 'categories' && <CategoriesTab {...props} />}
            {tab === 'settings' && <SettingsTab {...props} draft={settingsDraft} onDraft={setSettingsDraft} />}
          </TabPanel>
        </div>
      </div>
    </main>
  );
}
