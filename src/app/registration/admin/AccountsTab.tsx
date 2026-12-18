'use client';

// The organiser's accounts (design 5.4, Accounts): search, a status filter, approve / reject / suspend / reactivate,
// and the password reset, which asks for the organiser password and then shows the new password once. Class code per club:
// under the name of an approved or suspended club, its class code with Copy and "New class code" (none at all while the
// database has no class codes: data.class_codes is null). Under it, the state of the club's simulator fee and "Record a
// payment", for money the club paid outside the portal (RecordPaymentModal, route 28), and for an approved club that has not
// paid it, "Fee reminder": a WhatsApp text, before its stop day the reminder, then that its codes are paused (step 2A).
// While its codes are paused for the fee, its approval and suspension texts say so too (statusMessage).
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { WA, classCodeMessage, formatDate, formatDateTime, formatPhone, formatSimCode, type SuspendedFee } from '@/lib/registration/format';
import {
  phoneSearchDigits, searchMatches, simFeeCentsOf, simFeeCovered, simFeeLastDay, simFeeMayStop, simFeeStopDay, simFeeStopped,
} from '@/lib/registration/logic';
import { ORG_TYPE_LABELS, SIM_FEE_CENTS } from '@/lib/registration/types';
import type { Account, AccountStatus, AdminOverview, Statement } from '@/lib/registration/types';
import { validateAdminConfirm } from '@/lib/registration/validate';
import CopyButton from '../CopyButton';
import PasswordInput from '../PasswordInput';
import { api } from '../request';
import { Modal } from '../Modal';
import { Badge, Field, Notice, WhatsAppButton, cls } from '../ui';
import { TableFrame } from '../TableFrame';
import type { AdminTabProps } from './page';
import RecordPaymentModal from './RecordPaymentModal';

type Filter = 'all' | AccountStatus;

/**
 * The status filter and the search. The page keeps them, so that a return to the tab finds them as they were left (UX
 * review 17); the design's default applies to the first view only.
 */
export type AccountsView = { filter: Filter; query: string };
/** The first view (design 5.4): "Pending" while sign-ups wait, else "All". */
export const firstAccountsView = (d: AdminOverview): AccountsView =>
  ({ filter: d.accounts.some((a) => a.status === 'pending') ? 'pending' : 'all', query: '' });
export type Action = 'approve' | 'reject' | 'suspend' | 'reactivate';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'pending', label: 'Pending' }, { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' }, { id: 'suspended', label: 'Suspended' },
];
const NEW_STATUS: Record<Action, 'approved' | 'rejected' | 'suspended'> = {
  approve: 'approved', reject: 'rejected', suspend: 'suspended', reactivate: 'approved',
};
const DONE_TEXT: Record<Action, (org: string) => string> = {
  approve: (org) => `${org} is approved.`,
  reject: (org) => `${org} is rejected.`,
  suspend: (org) => `${org} is suspended.`,
  reactivate: (org) => `${org} is active again.`,
};
// 9rem on a phone, where the e-mail may wrap (LINK_PHONE): the cell and the 141 px actions column fit a 360 px screen.
const TD_NAME = 'px-3 py-2.5 text-white align-top min-w-[9rem] sm:min-w-[11rem]';
// A 24 px tap target at least (WCAG 2.5.8; final review, finding 13).
const LINK = 'block py-1 text-blue-300 hover:underline break-words';
// The phone block may break a long e-mail anywhere: break-words does not make a table cell narrower, so one long address
// kept the table wider than a 360 px phone (fixC walk).
const LINK_PHONE = 'block py-1 text-blue-300 hover:underline wrap-anywhere';
// On a phone the contact, the username, the sign-up date and the status sit under the name, and their columns are hidden:
// the sticky actions column covered them (lead decision E4, point 1).
const TH_WIDE_ONLY = 'hidden text-left px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap sm:table-cell';
const TD_WIDE_ONLY = 'hidden px-3 py-2.5 text-white/80 align-top sm:table-cell';
const TD_WIDE_ONLY_NOWRAP = 'hidden px-3 py-2.5 text-white/80 align-top whitespace-nowrap sm:table-cell';
// Left-aligned, like the visible Actions header above them.
const ROW_BUTTONS = 'flex flex-col items-start gap-1 sm:flex-row sm:items-center';

/** The site's address for the WhatsApp texts; the tabs render only in the browser, after the overview has loaded. */
const siteOrigin = () => (typeof window === 'undefined' ? '' : window.location.origin);

const byName = (a: Account, b: Account) =>
  a.org_name.localeCompare(b.org_name, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The statement of an account in the overview (an approved account, or one with students or payments), else null. */
const statementOf = (data: AdminOverview, id: string): Statement | null =>
  data.schools.find((r) => r.account.id === id)?.statement ?? null;

/** An e-mail address that a narrow phone cell breaks after the @ rather than at any letter. */
function EmailText({ email }: { email: string }) {
  const at = email.lastIndexOf('@');
  if (at <= 0) return <>{email}</>;
  return <>{email.slice(0, at + 1)}<wbr />{email.slice(at + 1)}</>;
}

/**
 * The question before Suspend: what the club loses until it is reactivated, its class code and its students' simulator
 * codes included. `classCode`: false while the database has no class codes (review P5).
 */
export function suspendConfirm(org: string, classCode = true): string {
  return `Suspend ${org}? They will not be able to see or change their students or send payment receipts until you reactivate `
    + `the account. ${classCode ? "Their class code and their students'" : "Their students'"} simulator codes stop too.`;
}

/**
 * The WhatsApp text that goes with an account's status (a pending account has none). `reactivated`: the text right after
 * Reactivate, which does not ask for the simulator fee again (see WA.approved) unless it is still owed. `classCode`: whether
 * the database has class codes (data.class_codes !== null), so that no text promises one (review P4). `s`: what is verified
 * and waiting for the account (its statement; null: nothing). The simulator fee (step 2A), so that no text promises the
 * codes with the account alone (review of step 2A):
 * - while the codes are paused for it (simFeeStopped: from the stop day, less than USD 20 verified), the approval text says
 *   that they stay paused until it is verified (or until the receipt sent is verified), and the suspension text that they
 *   come back with the account and the fee;
 * - before the stop day, while it is not covered, the suspension text names the last day and the stop day, and so does the
 *   text after Reactivate unless the receipts waiting to be verified make the fee up (those are for you to verify);
 * - a suspended account without its date on the row (a failed write) gets 7 days from its reactivation (route 16), so its
 *   suspension text says nothing about the fee.
 */
export function statusMessage(a: Account, origin: string, w: AdminTabProps['data']['window'], currency: string, classCode: boolean,
  s: Pick<Statement, 'verified_cents' | 'pending_cents'> | null, reactivated = false): string | null {
  const verified = s?.verified_cents ?? 0;
  const sent = verified + (s?.pending_cents ?? 0) >= SIM_FEE_CENTS;
  const owed = !simFeeCovered(a, verified);
  const paused = simFeeStopped(a, verified, w.today);
  if (a.status === 'approved') {
    const text = WA.approved(a, origin, w, currency, reactivated ? null : simFeeLastDay(a), classCode);
    if (paused) return `${text} ${WA.simFeeStillPaused(currency, verified, sent, classCode)}`;
    if (reactivated && owed && !sent) {
      return `${text} ${WA.simFeeDue(currency, verified, simFeeLastDay(a), simFeeStopDay(a), classCode)}`;
    }
    return text;
  }
  if (a.status === 'rejected') return WA.rejected(a);
  if (a.status === 'suspended') {
    const fee: SuspendedFee | null = !owed || a.sim_fee_stop_on === null ? null : paused ? { paused: true }
      : { paused: false, currency, lastDay: simFeeLastDay(a), stopDay: simFeeStopDay(a) };
    return WA.suspended(a, classCode, fee);
  }
  return null;
}

/**
 * The WhatsApp text offered right after an action on an account (act): the text of its new status, with what is verified
 * and waiting for it in the overview loaded before the action (the action changes neither).
 */
export function actionMessage(updated: Account, data: AdminOverview, action: Action, origin: string): string | null {
  return statusMessage(updated, origin, data.window, data.settings.currency, data.class_codes !== null, statementOf(data, updated.id),
    action === 'reactivate');
}

/**
 * The simulator fee of an approved or suspended account, in a few words for its row: none (waived), paid (USD 20 or more
 * verified, recorded payments included), a receipt waiting to be verified, by its last day (only what is verified counts
 * at the stop day), or not paid with its last day. From its stop day (step 2A, never before 4 January 2027) a fee that is
 * not covered adds "(codes paused)": the simulators pause the codes until USD 20 or more is verified (a suspended
 * account's codes are paused anyway). A suspended account without its date on the row (a failed write) gets 7 days from
 * its reactivation (route 16), so its line names no day.
 */
export function simFeeLine(a: Account, s: Pick<Statement, 'verified_cents' | 'pending_cents'> | null, today: string):
  { text: string; tone: 'none' | 'paid' | 'wait' | 'late' } {
  const verified = s?.verified_cents ?? 0;
  if (simFeeCentsOf(a) === 0) return { text: 'Simulator fee: none', tone: 'none' };
  if (simFeeCovered(a, verified)) return { text: 'Simulator fee: paid', tone: 'paid' };
  if (a.status === 'suspended' && a.sim_fee_stop_on === null) {
    return verified + (s?.pending_cents ?? 0) >= SIM_FEE_CENTS
      ? { text: 'Simulator fee: receipt to verify', tone: 'wait' }
      : { text: 'Simulator fee: not paid yet (7 days from its reactivation)', tone: 'wait' };
  }
  const paused = simFeeMayStop(a, today);
  const lastDay = simFeeLastDay(a);
  if (verified + (s?.pending_cents ?? 0) >= SIM_FEE_CENTS) {
    return paused
      ? { text: 'Simulator fee: receipt to verify (codes paused)', tone: 'late' }
      : { text: `Simulator fee: receipt to verify by ${formatDate(lastDay)}`, tone: 'wait' };
  }
  return paused
    ? { text: `Simulator fee: not paid, last day was ${formatDate(lastDay)} (codes paused)`, tone: 'late' }
    : { text: `Simulator fee: not paid yet, last day ${formatDate(lastDay)}`, tone: 'wait' };
}

/**
 * The WhatsApp text of "Fee reminder" (step 2A) for an approved account whose simulator fee is not covered and whose
 * receipts waiting to be verified do not make it up (those are for you to verify): before its stop day the reminder with
 * its last day, from its stop day that its codes are paused. Null otherwise (a suspended account gets the suspension text).
 */
export function simFeeMessage(a: Account, s: Pick<Statement, 'verified_cents' | 'pending_cents'> | null, origin: string,
  currency: string, today: string, classCode: boolean): string | null {
  const verified = s?.verified_cents ?? 0;
  if (a.status !== 'approved' || simFeeCovered(a, verified) || verified + (s?.pending_cents ?? 0) >= SIM_FEE_CENTS) return null;
  return simFeeMayStop(a, today)
    ? WA.simFeePaused(a, origin, currency, verified, simFeeLastDay(a), classCode)
    : WA.simFeeReminder(a, origin, currency, verified, simFeeLastDay(a), simFeeStopDay(a), classCode);
}
const FEE_TONE: Record<ReturnType<typeof simFeeLine>['tone'], string> = {
  none: 'text-white/60', paid: 'text-emerald-300', wait: 'text-amber-300', late: 'text-red-300',
};

/** The mailto: link of an address; `%` is the only character of an allowed address that a mail client would decode. */
export const mailtoHref = (email: string) => `mailto:${email.replace(/%/g, '%25')}`;

/** For a pending sign-up: the other accounts with the same phone or the same e-mail (one person signing up twice). */
function sameContact(a: Account, all: Account[]): string[] {
  const digits = phoneSearchDigits(a.phone);
  const email = a.email.toLowerCase();
  const lines: string[] = [];
  for (const o of all) {
    if (o.id === a.id) continue;
    if (digits !== '' && phoneSearchDigits(o.phone) === digits) lines.push(`Same phone as ${o.org_name}`);
    if (email !== '' && o.email.toLowerCase() === email) lines.push(`Same e-mail as ${o.org_name}`);
  }
  return lines;
}

/** The reset modal: the organiser password first (route 15), then the new password, shown only here and only once. */
function ResetPasswordModal({ account, onClose, sessionEnded }: { account: Account; onClose: () => void; sessionEnded: () => void }) {
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ password: string; account: Account } | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  // The form is gone once the password is set: move the focus to the result, so the keyboard stays in the dialog.
  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFormError(null);
    const checked = validateAdminConfirm({ admin_password: password });
    if (!checked.ok) {
      setFieldError(checked.error);
      return;
    }
    setFieldError(null);
    setBusy(true);
    const r = await api<{ password: string; account: Account }>(`/api/registration/admin/accounts/${account.id}/password`, {
      method: 'POST', json: { admin_password: password },
    });
    setBusy(false);
    if (!r.ok) {
      if (r.status === 401) {
        sessionEnded();
        return;
      }
      if (r.field === 'admin_password') setFieldError(r.error);
      else setFormError(r.error);
      return;
    }
    setPassword('');
    setResult(r.data);
  }

  const a = result?.account ?? account;
  return (
    <Modal title={result ? `New password for ${account.org_name}` : `Reset the password of ${account.org_name}?`} onClose={onClose}>
      {result === null ? (
        <form noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
          <p className="text-sm text-white/70">Their current password will stop working and they will be logged out.</p>
          {/* For password managers: the organiser password belongs to the organiser, not to this school. */}
          <input type="text" name="username" autoComplete="username" value="registration-organiser" readOnly hidden />
          <Field label="Your organiser password *" htmlFor="admin_password" error={fieldError ?? undefined}>
            <PasswordInput id="admin_password" name="admin_password" autoComplete="current-password" autoFocus value={password}
              aria-invalid={fieldError !== null} aria-describedby={fieldError ? 'admin_password-error' : undefined}
              onChange={(e) => { setPassword(e.target.value); setFieldError(null); }} className={cls.input} />
          </Field>
          {formError && <Notice tone="error">{formError}</Notice>}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className={cls.btnSecondary}>Cancel</button>
            <button type="submit" disabled={busy} className={cls.btnPrimary}>{busy ? 'Saving…' : 'Set a new password'}</button>
          </div>
        </form>
      ) : (
        <div ref={resultRef} tabIndex={-1} className="space-y-4 outline-none">
          <p className="text-sm text-white/80">{`Username: ${a.username}`}</p>
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3">
            <span className="font-mono text-lg text-white break-all select-all">{result.password}</span>
            <CopyButton text={result.password} />
          </div>
          <div>
            <WhatsAppButton phone={a.phone} text={WA.newPassword(a, siteOrigin())} />
          </div>
          <p className="text-sm text-white/70">
            This password is shown only once. Send the WhatsApp message, then send the password in a second message: copy it
            with the Copy button. The school should choose a new password in its Account tab.
          </p>
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className={cls.btnSecondary}>Done</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function AccountsTab({ data, reload, notify, view, onView }: AdminTabProps & {
  view: AccountsView; onView: (v: AccountsView) => void;
}) {
  const { query, filter } = view;
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resetting, setResetting] = useState<Account | null>(null);
  const [recording, setRecording] = useState<Account | null>(null);

  const origin = siteOrigin();
  const sorted = [...data.accounts].sort(byName);
  const rows = sorted.filter((a) => (filter === 'all' || a.status === filter)
    && searchMatches(query, [a.org_name, a.contact_name, a.username, a.email], [a.phone]));

  async function act(a: Account, action: Action) {
    if (action === 'reject'
      && !window.confirm(`Reject the sign-up of ${a.org_name}? They will not be able to register students.`)) return;
    if (action === 'suspend' && !window.confirm(suspendConfirm(a.org_name, data.class_codes !== null))) return;
    setError(null);
    notify(null);
    setBusyId(a.id);
    const r = await api<{ account: Account }>(`/api/registration/admin/accounts/${a.id}`, {
      method: 'PATCH', json: { status: NEW_STATUS[action] },
    });
    setBusyId(null);
    if (!r.ok) {
      if (r.status === 401) {
        void reload();
        return;
      }
      setError(r.error);
      if (r.status === 404) void reload();
      return;
    }
    const updated = r.data.account;
    notify({
      text: DONE_TEXT[action](updated.org_name),
      phone: updated.phone,
      whatsapp: actionMessage(updated, data, action, origin) ?? undefined,
    });
    void reload();
  }

  async function newClassCode(a: Account) {
    if (!window.confirm(`Make a new class code for ${a.org_name}? The old code stops working at once.`)) return;
    setError(null);
    notify(null);
    setBusyId(a.id);
    const r = await api<{ class_code: string }>(`/api/registration/admin/accounts/${a.id}/class-code`, { method: 'POST', json: {} });
    setBusyId(null);
    if (!r.ok) {
      if (r.status === 401) {
        void reload();
        return;
      }
      setError(r.error);
      if (r.status === 400 || r.status === 404) void reload();
      return;
    }
    notify({ text: `New class code for ${a.org_name}: ${formatSimCode(r.data.class_code)}. The old code no longer works.` });
    void reload();
  }

  const emptyText = data.accounts.length === 0
    ? 'No accounts yet.'
    : query.trim() !== '' ? 'No accounts match this search.' : 'No accounts with this status.';

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <input type="search" aria-label="Search accounts" placeholder="Search: name, username, phone or e-mail" value={query}
          autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          onChange={(e) => onView({ query: e.target.value, filter: 'all' })} className={`${cls.input} lg:max-w-sm`} />
        <div role="group" aria-label="Status" className={cls.tabsPills}>
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => onView({ query, filter: f.id })}
              className={`${cls.tabPill} ${filter === f.id ? cls.tabPillOn : cls.tabPillOff}`}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {rows.length === 0 ? (
        <div className={cls.card}>
          <p className="text-sm text-white/60">{emptyText}</p>
        </div>
      ) : (
        <TableFrame label="Accounts">
          <table className={cls.table}>
            <thead className={cls.thead}>
              <tr>
                <th className={cls.th}>School or club</th>
                <th className={TH_WIDE_ONLY}>Contact</th>
                <th className={TH_WIDE_ONLY}>Username</th>
                <th className={TH_WIDE_ONLY}>Signed up</th>
                <th className={TH_WIDE_ONLY}>Status</th>
                <th className={cls.thAction}>Actions</th>
              </tr>
            </thead>
            <tbody className={cls.tbody}>
              {rows.map((a) => {
                const busy = busyId === a.id;
                const warnings = a.status === 'pending' ? sameContact(a, data.accounts) : [];
                const owes = a.status === 'approved' || a.status === 'suspended';
                const statement = owes ? statementOf(data, a.id) : null;
                const message = statusMessage(a, origin, data.window, data.settings.currency, data.class_codes !== null, statement);
                const fee = owes ? simFeeLine(a, statement, data.window.today) : null;
                const feeMessage = owes
                  ? simFeeMessage(a, statement, origin, data.settings.currency, data.window.today, data.class_codes !== null) : null;
                return (
                  <tr key={a.id} className={cls.tr}>
                    <td className={TD_NAME}>
                      <div className="font-semibold break-words">{a.org_name}</div>
                      <div className="text-xs text-white/60">{ORG_TYPE_LABELS[a.org_type]}</div>
                      {warnings.map((w) => <div key={w} className="mt-1 text-xs text-amber-300">{w}</div>)}
                      {data.class_codes !== null && (a.status === 'approved' || a.status === 'suspended') && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-white/70">
                          <span>
                            {'Class code: '}
                            {data.class_codes[a.id]
                              ? <span className="font-mono text-white">{formatSimCode(data.class_codes[a.id])}</span>
                              : 'not made yet'}
                          </span>
                          {data.class_codes[a.id] && (
                            <CopyButton text={classCodeMessage(data.class_codes[a.id])} ariaLabel={`Copy the class code of ${a.org_name}`} />
                          )}
                          <button type="button" disabled={busy} onClick={() => void newClassCode(a)} className={cls.btnRow}
                            aria-label={`New class code for ${a.org_name}`}>
                            New class code
                          </button>
                        </div>
                      )}
                      {fee && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                          <span className={FEE_TONE[fee.tone]}>{fee.text}</span>
                          <button type="button" disabled={busy} onClick={() => { setError(null); notify(null); setRecording(a); }}
                            className={cls.btnRow} aria-label={`Record a payment from ${a.org_name}`}>
                            Record a payment
                          </button>
                          {feeMessage !== null && (
                            <WhatsAppButton phone={a.phone} text={feeMessage} small label="Fee reminder"
                              ariaLabel={`Send ${a.org_name} the simulator fee reminder on WhatsApp`} />
                          )}
                        </div>
                      )}
                      <div className="mt-1 space-y-0.5 text-sm wrap-anywhere sm:hidden">
                        <div className="text-white/80 wrap-anywhere">{a.contact_name}</div>
                        <a href={`tel:${a.phone}`} className={LINK_PHONE}>{formatPhone(a.phone)}</a>
                        <a href={mailtoHref(a.email)} className={LINK_PHONE}><EmailText email={a.email} /></a>
                        <div className="text-xs text-white/60 wrap-anywhere">{`${a.username} · signed up ${formatDateTime(a.created_at)}`}</div>
                        <div className="pt-1"><Badge status={a.status} /></div>
                      </div>
                    </td>
                    <td className={`${TD_WIDE_ONLY} min-w-[12rem]`}>
                      <div>{a.contact_name}</div>
                      <a href={`tel:${a.phone}`} className={LINK}>{formatPhone(a.phone)}</a>
                      {/* A % in the address is written %25, so that a mail client that decodes the link gets the address as
                          typed and no extra ?cc= or body (security review of the pages, finding 5). */}
                      <a href={mailtoHref(a.email)} className={LINK}>{a.email}</a>
                    </td>
                    <td className={TD_WIDE_ONLY_NOWRAP}>{a.username}</td>
                    <td className={TD_WIDE_ONLY_NOWRAP}>{formatDateTime(a.created_at)}</td>
                    <td className={TD_WIDE_ONLY}><Badge status={a.status} /></td>
                    <td className={cls.tdAction}>
                      <div className={ROW_BUTTONS}>
                        {a.status === 'pending' && (
                          <>
                            <button type="button" disabled={busy} onClick={() => void act(a, 'approve')} className={cls.btnApprove}
                              aria-label={`Approve ${a.org_name}`}>
                              Approve
                            </button>
                            <button type="button" disabled={busy} onClick={() => void act(a, 'reject')} className={cls.btnDanger}
                              aria-label={`Reject ${a.org_name}`}>
                              Reject
                            </button>
                          </>
                        )}
                        {a.status === 'approved' && (
                          <button type="button" disabled={busy} onClick={() => void act(a, 'suspend')} className={cls.btnDanger}
                            aria-label={`Suspend ${a.org_name}`}>
                            Suspend
                          </button>
                        )}
                        {a.status === 'rejected' && (
                          <button type="button" disabled={busy} onClick={() => void act(a, 'approve')} className={cls.btnApprove}
                            aria-label={`Approve ${a.org_name}`}>
                            Approve
                          </button>
                        )}
                        {a.status === 'suspended' && (
                          <button type="button" disabled={busy} onClick={() => void act(a, 'reactivate')} className={cls.btnApprove}
                            aria-label={`Reactivate ${a.org_name}`}>
                            Reactivate
                          </button>
                        )}
                        <button type="button" disabled={busy} onClick={() => { setError(null); setResetting(a); }} className={cls.btnRow}
                          aria-label={`Reset the password of ${a.org_name}`}>
                          Reset password
                        </button>
                        {message !== null && <WhatsAppButton phone={a.phone} text={message} small />}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableFrame>
      )}

      {resetting && (
        <ResetPasswordModal key={resetting.id} account={resetting} onClose={() => setResetting(null)}
          sessionEnded={() => { setResetting(null); void reload(); }} />
      )}
      {recording && (
        <RecordPaymentModal key={recording.id} account={recording} data={data} reload={reload} notify={notify}
          onClose={() => setRecording(null)} />
      )}
    </div>
  );
}
