'use client';

// What a school that is not approved sees after log-in (D5): waiting, not accepted or suspended (design 5.3.4).
import { useState, type ReactNode } from 'react';
import type { SchoolDashboard } from '@/lib/registration/types';
import { CategoryGuide, cls } from '../ui';

export default function StatusScreen({ data, onReload, onLogout }: {
  data: SchoolDashboard; onReload: () => Promise<void>; onLogout: () => Promise<void>;
}) {
  const [checking, setChecking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const { account, settings } = data;
  const contact = settings.contact_details.trim();
  const contactEnd = contact === '' ? '.' : `: ${contact}`;

  let title: string;
  let body: ReactNode;
  if (account.status === 'pending') {
    title = 'Waiting for approval';
    body = (
      <>
        <p>{`Thank you for signing up ${account.org_name}. MakeX Lebanon will check your details and approve your account. You will get a WhatsApp message on ${account.phone} when it is approved.`}</p>
        <p className="whitespace-pre-line">{`If this number is wrong, contact MakeX Lebanon${contactEnd}`}</p>
        <p>While you wait, prepare for each student: first name, last name, date of birth and category (team name and a parent&apos;s phone are optional).</p>
        <CategoryGuide categories={data.categories} referenceDate={settings.reference_date} currency={settings.currency} />
      </>
    );
  } else if (account.status === 'rejected') {
    title = 'Sign-up not accepted';
    body = (
      <p className="whitespace-pre-line">
        {`The sign-up of ${account.org_name} was not accepted. If you think this is a mistake, please contact MakeX Lebanon${contactEnd}`}
      </p>
    );
  } else {
    title = 'Account suspended';
    body = <p className="whitespace-pre-line">{`The account of ${account.org_name} is suspended. Please contact MakeX Lebanon${contactEnd}`}</p>;
  }

  async function check() {
    setChecking(true);
    try {
      await onReload();
    } finally {
      setChecking(false);
    }
  }

  async function logout() {
    setLeaving(true);
    await onLogout();
  }

  return (
    <main className={cls.authPage}>
      <div className="w-full max-w-md">
        <div className={cls.authCard}>
          <h1 className={cls.authTitle}>{title}</h1>
          <p className={cls.authSubtitle}>MakeX Lebanon · Registration 2027</p>
          <div className="mt-4 space-y-3 text-sm text-slate-300 break-words">{body}</div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void check()} disabled={checking} className={cls.btnPrimary}>
              {checking ? 'Checking…' : 'Check again'}
            </button>
            <button type="button" onClick={() => void logout()} disabled={leaving} className={cls.btnLogout}>Log out</button>
          </div>
        </div>
      </div>
    </main>
  );
}
