'use client';

// The school's dashboard (design 5.3.4): the status screen until the account is approved, then the four tabs.
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatDate } from '@/lib/registration/format';
import type { SchoolDashboard, WindowState } from '@/lib/registration/types';
import { api } from '../request';
import { Notice, PageHeader, TabPanel, Tabs, cls, onShownAgain, scrollBehavior, tabId } from '../ui';
import AccountTab from './AccountTab';
import { simFeeNotice } from './FeesSummary';
import OverviewTab from './OverviewTab';
import PaymentsTab from './PaymentsTab';
import StatusScreen from './StatusScreen';
import StudentsTab from './StudentsTab';

type Tab = 'overview' | 'students' | 'payments' | 'account';
const LOGOUT_FAILED = 'You are still logged in: the log-out did not reach the server. Check your connection and try again.';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'students', label: 'Students' }, { id: 'payments', label: 'Fees & payments' },
  { id: 'account', label: 'Account' },
];

/** The notice above the tabs for the registration window (none while it is open without a closing date). */
function windowNotice(w: WindowState, contact: string): { tone: 'info' | 'warning'; text: string } | null {
  const end = contact === '' ? '.' : `: ${contact}`;
  const still = `You can still see your students and send payment receipts. To correct a student, contact MakeX Lebanon${end}`;
  if (w.reason === 'closed') return { tone: 'warning', text: `Registration is closed. ${still}` };
  if (w.reason === 'past_closing_date') {
    return { tone: 'warning', text: `Registration closed on ${formatDate(w.closing_date ?? '')}. ${still}` };
  }
  if (w.closing_date) return { tone: 'info', text: `Last day to add or change students: ${formatDate(w.closing_date)} (Beirut time).` };
  return null;
}

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<SchoolDashboard | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');
  const [notice, setNotice] = useState<string | null>(null);
  const [startAdding, setStartAdding] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const loadedOnce = useRef(false);
  const noticeRef = useRef<HTMLDivElement>(null);
  const tabBarRef = useRef<HTMLDivElement>(null); // the tab list, with the notice region under it

  // GET the dashboard. A 401 before any data means "not logged in"; after, the session ended (7 days, a reset by
  // the organiser, a password change on another device). Resolves to the dashboard, or to null when it was not loaded.
  // `quiet`: a check that nobody asked for (the page shown again) leaves any other error unsaid.
  const load = useCallback(async (quiet: boolean): Promise<SchoolDashboard | null> => {
    const r = await api<SchoolDashboard>('/api/registration/school');
    if (r.ok) {
      loadedOnce.current = true;
      setData(r.data);
      setLoadError(null);
      return r.data;
    }
    if (r.status === 401) {
      router.replace(loadedOnce.current ? '/registration/login?expired=1' : '/registration/login');
      return null;
    }
    if (!quiet) setLoadError(r.error);
    return null;
  }, [router]);
  const reload = useCallback(() => load(false), [load]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Lead decision E6: back on this tab after another tab or app, ask the server again. A session that ended meanwhile
  // (log-out in another tab, a reset by the organiser) takes the person to the log-in page before they type anything,
  // and an open student form gets the categories as they are now (E4 point 4).
  useEffect(() => onShownAgain(document, () => void load(true)), [load]);

  // A page restored from the back/forward cache shows what it showed when the person left. Ask the server again, so that
  // a session that ended meanwhile (log-out in another tab, a reset by the organiser, expiry) clears the screen.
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

  // The cookie is HttpOnly: only the server's answer can remove it. When the log-out fails, ask the server whether the
  // session still works before leaving the page, and say so when it does (a shared computer must not stay logged in).
  const logout = useCallback(async (): Promise<boolean> => {
    setLogoutError(null);
    const r = await api<{ ok: true }>('/api/registration/logout', { method: 'POST', json: {} });
    if (!r.ok && (await api<SchoolDashboard>('/api/registration/school')).status !== 401) {
      setLogoutError(LOGOUT_FAILED);
      return false;
    }
    router.replace('/registration/login');
    return true;
  }, [router]);

  async function retry() {
    setRetrying(true);
    try {
      await reload();
    } finally {
      setRetrying(false);
    }
  }

  const errorBox = loadError && (
    <div className="space-y-3">
      <Notice tone="error">{loadError}</Notice>
      <button type="button" onClick={() => void retry()} disabled={retrying} className={cls.btnSecondary}>
        {retrying ? 'Loading…' : 'Try again'}
      </button>
    </div>
  );

  if (data === null) {
    return (
      <main className={cls.authPage}>
        <div className="w-full max-w-md">{errorBox || <p className="text-center text-sm text-white/50">Loading…</p>}</div>
      </main>
    );
  }

  if (data.account.status !== 'approved') {
    return (
      <StatusScreen data={data} onReload={async () => (await reload()) !== null} onLogout={logout} loadError={loadError}
        logoutError={logoutError} />
    );
  }

  const banner = windowNotice(data.window, data.settings.contact_details.trim());
  const feeBanner = simFeeNotice(data); // step 2A: the reminder from day 5, then the codes paused until the fee is verified
  const changeTab = (t: Tab) => {
    setTab(t);
    setNotice(null);
    setStartAdding(false);
  };
  // The Overview's two "Open Fees & payments" buttons go away with the Overview. The new tab opens with its tab bar at
  // the top of the screen (from the closing card, low on a phone page, the page stayed scrolled below Your fees: browser
  // look at 390) and the keyboard focus on the Fees & payments tab, so that keyboard and screen-reader users are not
  // left on a button that is gone. flushSync puts the new tab on the page before the scroll. changeTab empties the
  // notice, so the notice's own scroll (above) does not run; it runs again for the next notice, as before.
  const showPayments = () => {
    flushSync(() => changeTab('payments'));
    tabBarRef.current?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
    document.getElementById(tabId('school', 'payments'))?.focus({ preventScroll: true });
  };

  return (
    <main className={cls.page}>
      <div className={cls.container}>
        <PageHeader
          title={data.account.org_name}
          subtitle={`Registration 2027 · Username: ${data.account.username}`}
          right={(
            <>
              <Link href="/" className={cls.navLink}>← Home</Link>
              <button type="button" onClick={() => void logout()} className={cls.btnLogout}>Log out</button>
            </>
          )}
        />
        <div className="space-y-4">
          {logoutError && <Notice tone="error">{logoutError}</Notice>}
          {errorBox}
          {feeBanner && <Notice tone={feeBanner.tone} live={false}><span className="break-words">{feeBanner.text}</span></Notice>}
          {banner && <Notice tone={banner.tone}><span className="whitespace-pre-line">{banner.text}</span></Notice>}
          <div ref={tabBarRef} className="scroll-mt-4">
            <Tabs name="school" label="Your registration" tabs={TABS} active={tab} onChange={changeTab} variant="underline" />
            {/* Always on the page, so that a screen reader reads each new notice. */}
            <div ref={noticeRef} role="status" aria-live="polite" className="scroll-mt-4">
              {notice && <div className="mt-4"><Notice tone="success" live={false}>{notice}</Notice></div>}
            </div>
          </div>
          <TabPanel name="school" active={tab} className="pt-2">
            {tab === 'overview' && (
              <OverviewTab data={data} onAddFirst={() => { changeTab('students'); setStartAdding(true); }}
                onShowPayments={showPayments} />
            )}
            {tab === 'students' && <StudentsTab data={data} reload={reload} notify={setNotice} startAdding={startAdding} />}
            {tab === 'payments' && <PaymentsTab data={data} reload={reload} notify={setNotice} />}
            {tab === 'account' && <AccountTab data={data} notify={setNotice} />}
          </TabPanel>
        </div>
      </div>
    </main>
  );
}
