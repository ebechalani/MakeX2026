'use client';

// What a school that is not approved sees after log-in (D5): waiting, not accepted or suspended (design 5.3.4).
// "Check again" always answers: the server's error, or the time of a check that found no change.
import { useState, type ReactNode } from 'react';
import { SIM_FEE_USE, formatDateTime, formatDayLong, formatMoney, formatPhone } from '@/lib/registration/format';
import { simFeeCentsOf, simFeeLastDay, simFeeMayStop, simFeeStopDay } from '@/lib/registration/logic';
import { SIM_FEE_CENTS, type AccountStatus, type SchoolDashboard } from '@/lib/registration/types';
import { CategoryGuide, Notice, cls } from '../ui';

/**
 * The line under "Check again" after a check that reached the server: only when the status is still the one the check
 * started from (a waiting account that was suspended meanwhile shows its new screen, which is the answer).
 */
export function checkedLine(checked: { at: string; status: AccountStatus } | null, status: AccountStatus): string | null {
  if (checked === null || checked.status !== status) return null;
  return status === 'pending' ? `Still waiting for approval (checked at ${checked.at}).` : `No change (checked at ${checked.at}).`;
}

export default function StatusScreen({ data, onReload, onLogout, loadError, logoutError }: {
  data: SchoolDashboard;
  onReload: () => Promise<boolean>;          // true when the dashboard was loaded again
  onLogout: () => Promise<boolean>;          // false when the log-out failed (the page says why)
  loadError: string | null;
  logoutError: string | null;
}) {
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<{ at: string; status: AccountStatus } | null>(null);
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
        <p>{`Thank you for signing up ${account.org_name}. MakeX Lebanon will check your details and approve your account. You will get a WhatsApp message on ${formatPhone(account.phone)} when it is approved.`}</p>
        <p className="whitespace-pre-line">{`If this number is wrong, contact MakeX Lebanon${contactEnd}`}</p>
        <p className="whitespace-pre-line">
          <strong className="text-white">Simulators.</strong>
          {` After approval, your school or club gets a class code for its students, and each student you register for the competition gets a personal code. The simulator fee is ${formatMoney(SIM_FEE_CENTS, settings.currency)} per school or club in all cases, to pay within 7 days of approval. ${SIM_FEE_USE} `}
          <strong className="text-white">Class soon?</strong>
          {` Send us a message with your school or club name and we approve you quickly${contactEnd}`}
        </p>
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
    // Step 2A: from its stop day, the codes of a club whose simulator fee is not verified are paused, even once the account
    // is active again; before it, the screen names its last day and its stop day. A suspended account gets no statement
    // (route 4), so the screen says it as a condition: the fee may be verified already. Without its date on the row (a
    // failed write), Reactivate starts 7 days (route 16), so the screen says nothing about the fee.
    const feeAmount = formatMoney(SIM_FEE_CENTS, settings.currency);
    const fee = simFeeCentsOf(account) === 0 || account.sim_fee_stop_on === null ? ''
      : simFeeMayStop(account, data.window.today)
        ? ` If the simulator fee (${feeAmount}) is not verified yet, they stay paused after that until it is.`
        : ` If the simulator fee (${feeAmount}) is not verified by ${formatDayLong(simFeeLastDay(account))}, they are paused from `
          + `${formatDayLong(simFeeStopDay(account))} until it is, even once the account is active again.`;
    body = <p className="whitespace-pre-line">{`The account of ${account.org_name} is suspended. Your students' simulator codes are paused until it is active again.${fee} Please contact MakeX Lebanon${contactEnd}`}</p>;
  }

  async function check() {
    const before = account.status;
    setChecking(true);
    setChecked(null);
    try {
      // An approved account leaves this screen; otherwise say when the check found no change.
      if (await onReload()) setChecked({ at: formatDateTime(new Date().toISOString()).split(', ')[1] ?? '', status: before });
    } finally {
      setChecking(false);
    }
  }

  async function logout() {
    setLeaving(true);
    if (!(await onLogout())) setLeaving(false);
  }

  const unchanged = checkedLine(checked, account.status);

  return (
    <main className={cls.authPage}>
      <div className="w-full max-w-md">
        <div className={cls.authCard}>
          <h1 className={cls.authTitle}>{title}</h1>
          <p className={cls.authSubtitle}>MakeX Lebanon · Registration 2027</p>
          <div className="mt-4 space-y-3 text-sm text-slate-300 break-words">{body}</div>
          {(loadError || logoutError) && (
            <div className="mt-4 space-y-3">
              {loadError && <Notice tone="error">{loadError}</Notice>}
              {logoutError && <Notice tone="error">{logoutError}</Notice>}
            </div>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void check()} disabled={checking} className={cls.btnPrimary}>
              {checking ? 'Checking…' : 'Check again'}
            </button>
            <button type="button" onClick={() => void logout()} disabled={leaving} className={cls.btnLogout}>Log out</button>
          </div>
          <p role="status" className="text-sm text-slate-300">{unchanged && <span className="mt-3 block">{unchanged}</span>}</p>
        </div>
      </div>
    </main>
  );
}
