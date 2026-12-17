// The look of Registration 2027 and its small shared components (design 5.1 and 5.2). No 'use client' and no hooks:
// the landing page, a server component, imports it too; the dialog, which needs hooks, is in Modal.tsx. Every class
// string is a complete literal, because Tailwind finds classes by scanning whole strings in the source.
// Text colours: on this dark background, white at 60% or more and slate-400 keep the 4.5:1 contrast of WCAG AA.
import type { KeyboardEvent, ReactNode } from 'react';
import { formatMoney, whatsappLink } from '@/lib/registration/format';
import { birthRangeText, categoryLabel, sortCategories } from '@/lib/registration/logic';
import { ACCOUNT_STATUS_LABELS, PAYMENT_STATUS_LABELS } from '@/lib/registration/types';
import type { AccountStatus, Category, PaymentStatus, ReceiptType } from '@/lib/registration/types';

export const cls = {
  page: 'min-h-screen bg-[#0a0f1e] px-4 py-6 sm:px-6 sm:py-8', container: 'max-w-5xl mx-auto',
  authPage: 'min-h-screen bg-[#0a0f1e] flex items-center justify-center px-4 py-8 sm:p-6',
  authCard: 'bg-slate-800 border border-slate-700 rounded-2xl p-6', authTitle: 'text-2xl font-bold text-white mb-1',
  authSubtitle: 'text-slate-400 text-sm', authLabel: 'block text-sm font-medium text-slate-300 mb-1.5',
  authInput: 'w-full bg-slate-900 border border-slate-600 rounded-xl px-4 py-3 text-white outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 [color-scheme:dark]',
  authButton: 'w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-semibold py-3 rounded-xl transition-colors',
  backLink: 'text-slate-400 hover:text-slate-200 text-sm',
  h1: 'text-2xl font-black text-white', h2: 'text-lg font-bold text-white', muted: 'text-white/60 text-sm',
  card: 'bg-white/5 border border-white/10 rounded-2xl p-5',
  label: 'block text-white/60 text-xs font-medium mb-1.5', hint: 'text-white/60 text-xs mt-1', fieldError: 'text-red-400 text-xs mt-1',
  input: 'w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-white/50 focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-400 text-base sm:text-sm transition-colors [color-scheme:dark]',
  select: 'w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-400 text-base sm:text-sm transition-colors [&>option]:bg-[#0f1629]',
  textarea: 'w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-white/50 focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-400 text-base sm:text-sm transition-colors resize-y',
  file: 'block w-full text-sm text-white/70 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-white hover:file:bg-white/20',
  checkRow: 'flex items-start gap-2 text-sm text-white/80', checkbox: 'mt-0.5 h-4 w-4 accent-blue-500',
  btnPrimary: 'bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-semibold px-5 py-2.5 rounded-xl text-sm transition-colors',
  btnSecondary: 'bg-white/5 hover:bg-white/10 disabled:opacity-40 text-white/80 font-semibold px-4 py-2.5 rounded-xl text-sm transition-colors',
  btnExport: 'bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-semibold px-4 py-2.5 rounded-xl text-sm transition-colors',
  btnApprove: 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors',
  btnDanger: 'bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/40 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors',
  // Row buttons: a bigger target on phones (fingers), compact from sm up.
  btnRow: 'inline-block text-blue-300 hover:bg-blue-500/10 text-xs font-semibold px-3 py-2 sm:px-2.5 sm:py-1 rounded-lg transition-colors',
  btnRowDanger: 'inline-block text-red-300 hover:bg-red-500/10 text-xs font-semibold px-3 py-2 sm:px-2.5 sm:py-1 rounded-lg transition-colors',
  btnLogout: 'text-xs text-red-300 border border-red-500/40 hover:bg-red-500/10 px-3 py-1.5 rounded-lg transition-colors',
  navLink: 'text-white/50 hover:text-white/80 text-sm',
  // `relative`: the frame is the containing block of the hidden labels (sr-only) in its cells, so it clips them; without
  // it they stayed at their place in the wide table and widened a phone page (fixB browser walk).
  tableWrap: 'relative bg-white/5 border border-white/10 rounded-2xl overflow-x-auto', table: 'w-full text-sm',
  thead: 'bg-white/5 border-b border-white/10',
  th: 'text-left px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap',
  tbody: 'divide-y divide-white/5', tr: 'hover:bg-white/[0.03]', td: 'px-3 py-2.5 text-white/80 align-top',
  tdNum: 'px-3 py-2.5 text-white/80 text-right tabular-nums whitespace-nowrap', empty: 'text-center py-10 text-white/60 text-sm',
  // Actions column: stays at the right edge while the table scrolls. The colours are the opaque mix of the layers below
  // (white 5% over #0a0f1e for rows, twice for the header row), so tables are never placed inside a cls.card.
  thAction: 'text-left px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap sticky right-0 bg-[#222634]',
  tdAction: 'px-3 py-2.5 align-top whitespace-nowrap sticky right-0 bg-[#161b29]',
  statGrid: 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3', stat: 'bg-white/5 border border-white/10 rounded-2xl p-4',
  statLabel: 'text-xs font-semibold text-white/50 uppercase tracking-wider mb-1', statValue: 'text-xl sm:text-2xl font-black text-white tabular-nums',
  // The <dialog> of Modal.tsx, centred, with its backdrop. `block`: it is displayed a moment before it opens, so that a
  // field with autoFocus can take the focus (Modal.tsx). The wide one (payment review) has a button bar stuck to its
  // bottom edge: `scroll-pb-24` keeps a focused field clear of it (final review, E4 point 3).
  modalPanel: 'fixed inset-0 m-auto block h-fit max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-white/10 bg-[#0f1629] p-6 text-inherit backdrop:bg-black/70 backdrop:backdrop-blur-sm',
  modalPanelWide: 'fixed inset-0 m-auto block h-fit max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-3xl overflow-y-auto overscroll-contain scroll-pb-24 rounded-2xl border border-white/10 bg-[#0f1629] p-6 text-inherit backdrop:bg-black/70 backdrop:backdrop-blur-sm',
  tabsUnderline: 'flex gap-1 border-b border-white/10 overflow-x-auto',
  // The four school tabs fit a 360 px phone (328 px inside the page): with "Fees & payments" they measure 320 px in Inter
  // at 13 px with px-1, and 373 px at 14 px with px-2, which hid part of the Account tab even at 390 px.
  tabUnderline: 'px-1 sm:px-4 py-2.5 text-[13px] sm:text-sm font-semibold border-b-2 -mb-px whitespace-nowrap transition-colors',
  tabUnderlineOn: 'border-blue-500 text-white', tabUnderlineOff: 'border-transparent text-white/50 hover:text-white/80',
  tabsPills: 'flex flex-wrap gap-1.5 bg-white/5 border border-white/10 rounded-xl p-1',
  tabPill: 'px-4 py-2 rounded-lg font-semibold text-sm transition-colors',
  tabPillOn: 'bg-blue-600 text-white', tabPillOff: 'text-white/60 hover:text-white hover:bg-white/5',
  count: 'ml-2 text-xs px-1.5 py-0.5 rounded-full bg-amber-400 text-amber-950',
} as const;
export const BADGE = { // base 'text-xs font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap' + tone
  pending: 'bg-amber-500/15 text-amber-300 border-amber-500/30', approved: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  verified: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', rejected: 'bg-red-500/15 text-red-300 border-red-500/30',
  suspended: 'bg-slate-500/20 text-slate-300 border-slate-500/30' } as const;
export const NOTICE = { // base 'rounded-xl px-4 py-3 text-sm border' + tone
  info: 'bg-blue-500/10 border-blue-500/30 text-blue-200', warning: 'bg-amber-500/10 border-amber-500/30 text-amber-200',
  error: 'bg-red-500/10 border-red-500/30 text-red-400', success: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' } as const;

/** The value of a Stat in each tone: cls.statValue with its colour replaced (one complete string each). */
const STAT_VALUE = {
  default: 'text-xl sm:text-2xl font-black text-white tabular-nums',
  good: 'text-xl sm:text-2xl font-black text-emerald-300 tabular-nums',
  wait: 'text-xl sm:text-2xl font-black text-amber-300 tabular-nums',
  due: 'text-xl sm:text-2xl font-black text-blue-300 tabular-nums',
} as const;

/** An account status, or a payment status with kind="payment" (a pending payment reads "Not verified yet"). */
export function Badge({ status, kind = 'account' }: { status: AccountStatus | PaymentStatus; kind?: 'account' | 'payment' }) {
  const text = kind === 'payment'
    ? PAYMENT_STATUS_LABELS[status as PaymentStatus]
    : ACCOUNT_STATUS_LABELS[status as AccountStatus] ?? PAYMENT_STATUS_LABELS[status as PaymentStatus];
  return <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${BADGE[status]}`}>{text}</span>;
}

/**
 * A coloured box with one message. Errors are announced at once, results politely. With live={false} it has no role:
 * it sits inside a live region that is always on the page (a region added together with its text is often not read).
 */
export function Notice({ tone, live = true, children }: { tone: keyof typeof NOTICE; live?: boolean; children: ReactNode }) {
  const role = !live ? undefined : tone === 'error' ? 'alert' : tone === 'success' ? 'status' : undefined;
  return <div role={role} className={`rounded-xl px-4 py-3 text-sm border ${NOTICE[tone]}`}>{children}</div>;
}

/** What onShownAgain needs of the page's document (a test passes a stand-in). */
export type VisibilityTarget = {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
};

/**
 * Calls `run` each time the page is shown again after another tab or app was in front, and returns the function that
 * stops listening. Lead decision E6: a session that ended in another tab is noticed before anything is typed, and the
 * categories that the organiser changed meanwhile reach an open student form (E4 point 4).
 */
export function onShownAgain(doc: VisibilityTarget, run: () => void): () => void {
  const listener = () => {
    if (doc.visibilityState === 'visible') run();
  };
  doc.addEventListener('visibilitychange', listener);
  return () => doc.removeEventListener('visibilitychange', listener);
}

/** 'auto' (a jump) when the person asked their system for less motion (WCAG 2.3.3), else 'smooth'. */
export function scrollBehavior(
  win: Pick<Window, 'matchMedia'> | undefined = typeof window === 'undefined' ? undefined : window,
): ScrollBehavior {
  return win !== undefined && win.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

/** The aria-describedby of a control: its hint and its error, by the ids that Field renders (`${id}-hint`, `${id}-error`). */
export function describedBy(id: string, hint?: unknown, error?: unknown): string | undefined {
  return [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
}

/** A label, the control, then its hint and its error. The caller ends a required field's label with " *". */
export function Field({ label, htmlFor, hint, error, children }: {
  label: string; htmlFor: string; hint?: string; error?: string; children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className={cls.label}>{label}</label>
      {children}
      {hint && <p id={`${htmlFor}-hint`} className={cls.hint}>{hint}</p>}
      {error && <p id={`${htmlFor}-error`} role="alert" className={cls.fieldError}>{error}</p>}
    </div>
  );
}

/** One figure of a stat grid. The note may hold two sentences, one per line. `className`: its place in the grid. */
export function Stat({ label, value, note, tone = 'default', className }: {
  label: string; value: string; note?: string; tone?: 'default' | 'good' | 'wait' | 'due'; className?: string;
}) {
  return (
    <div className={className ? `${cls.stat} ${className}` : cls.stat}>
      <div className={cls.statLabel}>{label}</div>
      <div className={STAT_VALUE[tone]}>{value}</div>
      {note && <div className="mt-1 text-xs text-white/50 whitespace-pre-line">{note}</div>}
    </div>
  );
}

/** The id that Tabs gives the tab `id` of the tabs called `name` (a page that moves the focus to a tab uses it too). */
export function tabId(name: string, id: string): string {
  return `${name}-tab-${id}`;
}

/**
 * Underline tabs (school) or pills (organiser), with the ARIA tab pattern: only the active tab is in the Tab order, the
 * arrow keys, Home and End show another tab, and the content goes in a TabPanel with the same `name`. A count bubble
 * shows only above zero.
 */
export function Tabs<T extends string>({ name, label, tabs, active, onChange, variant }: {
  name: string; label: string; tabs: { id: T; label: string; count?: number }[]; active: T; onChange: (id: T) => void;
  variant: 'underline' | 'pills';
}) {
  const pills = variant === 'pills';
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((t) => t.id === active);
    const k = tabs.length;
    const to = e.key === 'ArrowRight' ? (i + 1) % k : e.key === 'ArrowLeft' ? (i - 1 + k) % k
      : e.key === 'Home' ? 0 : e.key === 'End' ? k - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    onChange(tabs[to].id);
    document.getElementById(tabId(name, tabs[to].id))?.focus();
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={pills ? cls.tabsPills : cls.tabsUnderline}>
      {tabs.map((t) => {
        const on = t.id === active;
        const look = pills
          ? `${cls.tabPill} ${on ? cls.tabPillOn : cls.tabPillOff}`
          : `${cls.tabUnderline} ${on ? cls.tabUnderlineOn : cls.tabUnderlineOff}`;
        return (
          <button key={t.id} id={tabId(name, t.id)} type="button" role="tab" aria-selected={on}
            aria-controls={on ? `${name}-panel` : undefined} tabIndex={on ? 0 : -1} onClick={() => onChange(t.id)} className={look}>
            {t.label}
            {t.count !== undefined && t.count > 0 && <span className={cls.count}>{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** The content of the active tab of the Tabs with the same `name`. */
export function TabPanel({ name, active, className, children }: { name: string; active: string; className?: string; children: ReactNode }) {
  return <div role="tabpanel" id={`${name}-panel`} aria-labelledby={tabId(name, active)} className={className}>{children}</div>;
}

export function PageHeader({ title, subtitle, right }: { title: string; subtitle: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
      <div className="min-w-0">
        <h1 className={`${cls.h1} break-words`}>{title}</h1>
        <p className={`${cls.muted} break-words`}>{subtitle}</p>
      </div>
      {right !== undefined && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

export function EmptyRow({ colSpan, text }: { colSpan: number; text: string }) {
  return (
    <tr>
      <td colSpan={colSpan} className={cls.empty}>{text}</td>
    </tr>
  );
}

/**
 * The link to a receipt (a route that answers with a short-lived link). With onOpen it is a button instead (the
 * organiser's review modal). With `thumbnail`, an image receipt shows itself; a PDF shows the text PDF.
 */
export function ReceiptLink({ href, type, thumbnail = false, onOpen }: {
  href: string; type: ReceiptType; thumbnail?: boolean; onOpen?: () => void;
}) {
  const content = thumbnail && type !== 'application/pdf'
    ? <img src={href} alt="Receipt" loading="lazy" decoding="async" className="h-12 w-12 object-cover rounded-lg border border-white/10" />
    : type === 'application/pdf' ? 'PDF' : 'View receipt';
  if (onOpen) return <button type="button" onClick={onOpen} className={cls.btnRow}>{content}</button>;
  return <a href={href} target="_blank" rel="noopener noreferrer" className={cls.btnRow}>{content}</a>;
}

/**
 * Opens WhatsApp with the text ready to send (the number of the account; nothing is sent by itself). `label` and
 * `ariaLabel`: for a second WhatsApp text on the same row (the simulator fee reminder in Accounts).
 */
export function WhatsAppButton({ phone, text, small = false, label, ariaLabel }: {
  phone: string; text: string; small?: boolean; label?: string; ariaLabel?: string;
}) {
  return (
    <a href={whatsappLink(phone, text)} target="_blank" rel="noopener noreferrer" className={small ? cls.btnRow : cls.btnApprove}
      aria-label={ariaLabel}>
      {label ?? (small ? 'WhatsApp' : 'Send on WhatsApp')}
    </a>
  );
}

/**
 * The birth dates and the price of every active category, closed until asked for. With prices={false}, the birth dates
 * only: an approved school finds its fees and the price of each category on its Fees & payments tab (the organiser asked
 * to keep the price there).
 */
export function CategoryGuide({ categories, referenceDate, currency, prices = true }: {
  categories: Category[]; referenceDate: string; currency: string; prices?: boolean;
}) {
  const lines = sortCategories(categories.filter((c) => c.active)).map((c) => ({
    id: c.id,
    text: `${categoryLabel(c)} · ${birthRangeText(c.min_age, c.max_age, referenceDate)}${!prices ? ''
      : ` · ${c.price_cents === null ? 'price to be announced' : `${formatMoney(c.price_cents, currency)} per student`}`}`,
  }));
  return (
    <details className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-sm">
      <summary className="cursor-pointer font-semibold text-white/80">Which category? Birth dates for each category</summary>
      <ul className="mt-3 space-y-1.5 text-white/70">
        {lines.map((l) => <li key={l.id}>{l.text}</li>)}
      </ul>
    </details>
  );
}
