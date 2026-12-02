'use client';

// The school's dashboard (design 5.3.4): the status screen until the account is approved, then the four tabs.
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatDate } from '@/lib/registration/format';
import type { SchoolDashboard, WindowState } from '@/lib/registration/types';
import { api } from '../request';
import { Notice, PageHeader, Tabs, cls } from '../ui';
import AccountTab from './AccountTab';
import OverviewTab from './OverviewTab';
import PaymentsTab from './PaymentsTab';
import StatusScreen from './StatusScreen';
import StudentsTab from './StudentsTab';

type Tab = 'overview' | 'students' | 'payments' | 'account';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'students', label: 'Students' }, { id: 'payments', label: 'Payments' },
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
  const loadedOnce = useRef(false);

  // GET the dashboard. A 401 before any data means "not logged in"; after, the session ended (7 days, a reset by
  // the organiser, a password change on another device).
  const reload = useCallback(async () => {
    const r = await api<SchoolDashboard>('/api/registration/school');
    if (r.ok) {
      loadedOnce.current = true;
      setData(r.data);
      setLoadError(null);
      return;
    }
    if (r.status === 401) {
      router.replace(loadedOnce.current ? '/registration/login?expired=1' : '/registration/login');
      return;
    }
    setLoadError(r.error);
  }, [router]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const logout = useCallback(async () => {
    await api<{ ok: true }>('/api/registration/logout', { method: 'POST', json: {} });
    router.replace('/registration/login');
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

  if (data.account.status !== 'approved') return <StatusScreen data={data} onReload={reload} onLogout={logout} />;

  const banner = windowNotice(data.window, data.settings.contact_details.trim());
  const changeTab = (t: Tab) => {
    setTab(t);
    setNotice(null);
    setStartAdding(false);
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
          {errorBox}
          {banner && <Notice tone={banner.tone}><span className="whitespace-pre-line">{banner.text}</span></Notice>}
          <Tabs tabs={TABS} active={tab} onChange={changeTab} variant="underline" />
          {notice && <Notice tone="success">{notice}</Notice>}
          <div className="pt-2">
            {tab === 'overview' && (
              <OverviewTab data={data} onAddFirst={() => { changeTab('students'); setStartAdding(true); }} />
            )}
            {tab === 'students' && <StudentsTab data={data} reload={reload} notify={setNotice} startAdding={startAdding} />}
            {tab === 'payments' && <PaymentsTab data={data} reload={reload} notify={setNotice} />}
            {tab === 'account' && <AccountTab data={data} notify={setNotice} />}
          </div>
        </div>
      </div>
    </main>
  );
}
