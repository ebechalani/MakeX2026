// The look of Registration 2027 and its small shared components (design 5.1 and 5.2). No 'use client' and no hooks:
// the landing page, a server component, imports it too. Every class string is a complete literal, because Tailwind
// finds classes by scanning whole strings in the source.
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
  authInput: 'w-full bg-slate-900 border border-slate-600 rounded-xl px-4 py-3 text-white outline-none focus:ring-2 focus:ring-blue-500/30 [color-scheme:dark]',
  authButton: 'w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-semibold py-3 rounded-xl transition-colors',
  backLink: 'text-slate-500 hover:text-slate-300 text-sm',
  h1: 'text-2xl font-black text-white', h2: 'text-lg font-bold text-white', muted: 'text-white/40 text-sm',
  card: 'bg-white/5 border border-white/10 rounded-2xl p-5',
  label: 'block text-white/60 text-xs font-medium mb-1.5', hint: 'text-white/40 text-xs mt-1', fieldError: 'text-red-400 text-xs mt-1',
  input: 'w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-white/30 focus:outline-none focus:border-blue-500 text-base sm:text-sm transition-colors [color-scheme:dark]',
  select: 'w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white focus:outline-none focus:border-blue-500 text-base sm:text-sm transition-colors [&>option]:bg-[#0f1629]',
  textarea: 'w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-white/30 focus:outline-none focus:border-blue-500 text-base sm:text-sm transition-colors resize-y',
  file: 'block w-full text-sm text-white/70 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-white hover:file:bg-white/20',
  checkRow: 'flex items-start gap-2 text-sm text-white/80', checkbox: 'mt-0.5 h-4 w-4 accent-blue-500',
  btnPrimary: 'bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-semibold px-5 py-2.5 rounded-xl text-sm transition-colors',
  btnSecondary: 'bg-white/5 hover:bg-white/10 disabled:opacity-40 text-white/80 font-semibold px-4 py-2.5 rounded-xl text-sm transition-colors',
  btnExport: 'bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-semibold px-4 py-2.5 rounded-xl text-sm transition-colors',
  btnApprove: 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors',
  btnDanger: 'bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/40 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors',
  btnRow: 'text-blue-300 hover:bg-blue-500/10 text-xs font-semibold px-2.5 py-1 rounded-lg transition-colors',
  btnRowDanger: 'text-red-300 hover:bg-red-500/10 text-xs font-semibold px-2.5 py-1 rounded-lg transition-colors',
  btnLogout: 'text-xs text-red-300 border border-red-500/40 hover:bg-red-500/10 px-3 py-1.5 rounded-lg transition-colors',
  navLink: 'text-white/50 hover:text-white/80 text-sm',
  tableWrap: 'bg-white/5 border border-white/10 rounded-2xl overflow-x-auto', table: 'w-full text-sm',
  thead: 'bg-white/5 border-b border-white/10',
  th: 'text-left px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap',
  tbody: 'divide-y divide-white/5', tr: 'hover:bg-white/[0.03]', td: 'px-3 py-2.5 text-white/80 align-top',
  tdNum: 'px-3 py-2.5 text-white/80 text-right tabular-nums whitespace-nowrap', empty: 'text-center py-10 text-white/40 text-sm',
  // Actions column: stays at the right edge while the table scrolls. The colours are the opaque mix of the layers below
  // (white 5% over #0a0f1e for rows, twice for the header row), so tables are never placed inside a cls.card.
  thAction: 'text-left px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap sticky right-0 bg-[#222634]',
  tdAction: 'px-3 py-2.5 align-top whitespace-nowrap sticky right-0 bg-[#161b29]',
  statGrid: 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3', stat: 'bg-white/5 border border-white/10 rounded-2xl p-4',
  statLabel: 'text-xs font-semibold text-white/50 uppercase tracking-wider mb-1', statValue: 'text-xl sm:text-2xl font-black text-white tabular-nums',
  modalOverlay: 'fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto',
  modalPanel: 'bg-[#0f1629] border border-white/10 rounded-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto p-6',
  modalPanelWide: 'bg-[#0f1629] border border-white/10 rounded-2xl w-full max-w-3xl max-h-[90dvh] overflow-y-auto p-6',
  tabsUnderline: 'flex gap-1 border-b border-white/10 overflow-x-auto',
  tabUnderline: 'px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px whitespace-nowrap transition-colors',
  tabUnderlineOn: 'border-blue-500 text-white', tabUnderlineOff: 'border-transparent text-white/50 hover:text-white/80',
  tabsPills: 'flex flex-wrap gap-1.5 bg-white/5 border border-white/10 rounded-xl p-1',
  tabPill: 'px-4 py-2 rounded-lg font-semibold text-sm transition-colors',
  tabPillOn: 'bg-blue-600 text-white', tabPillOff: 'text-white/60 hover:text-white hover:bg-white/5',
  count: 'ml-2 text-xs px-1.5 py-0.5 rounded-full bg-amber-500 text-white',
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

/** A coloured box with one message. Errors are announced at once, results politely. */
export function Notice({ tone, children }: { tone: keyof typeof NOTICE; children: ReactNode }) {
  const role = tone === 'error' ? 'alert' : tone === 'success' ? 'status' : undefined;
  return <div role={role} className={`rounded-xl px-4 py-3 text-sm border ${NOTICE[tone]}`}>{children}</div>;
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

/** One figure of a stat grid. The note may hold two sentences, one per line. */
export function Stat({ label, value, note, tone = 'default' }: {
  label: string; value: string; note?: string; tone?: 'default' | 'good' | 'wait' | 'due';
}) {
  return (
    <div className={cls.stat}>
      <div className={cls.statLabel}>{label}</div>
      <div className={STAT_VALUE[tone]}>{value}</div>
      {note && <div className="mt-1 text-xs text-white/50 whitespace-pre-line">{note}</div>}
    </div>
  );
}

/**
 * A dialog that closes only with its Close button, a Cancel or Done button inside, or Escape (a key handler on the
 * panel: no hooks). A tap on the dark overlay does nothing, so a half-filled form is never lost.
 */
export function Modal({ title, onClose, wide = false, children }: {
  title: string; onClose: () => void; wide?: boolean; children: ReactNode;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    }
  };
  return (
    <div className={cls.modalOverlay}>
      <div role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={onKeyDown}
        className={wide ? `${cls.modalPanelWide} outline-none` : `${cls.modalPanel} outline-none`}>
        <div className="flex items-start justify-between gap-4 mb-4">
          <h2 className={`${cls.h2} min-w-0 break-words`}>{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose}
            className="-mr-2 -mt-1 shrink-0 rounded-lg px-2.5 py-1 text-xl leading-none text-white/50 hover:bg-white/10 hover:text-white transition-colors">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Underline tabs (school) or pills (organiser). A count bubble shows only above zero. */
export function Tabs<T extends string>({ tabs, active, onChange, variant }: {
  tabs: { id: T; label: string; count?: number }[]; active: T; onChange: (id: T) => void; variant: 'underline' | 'pills';
}) {
  const pills = variant === 'pills';
  return (
    <div role="tablist" className={pills ? cls.tabsPills : cls.tabsUnderline}>
      {tabs.map((t) => {
        const on = t.id === active;
        const look = pills
          ? `${cls.tabPill} ${on ? cls.tabPillOn : cls.tabPillOff}`
          : `${cls.tabUnderline} ${on ? cls.tabUnderlineOn : cls.tabUnderlineOff}`;
        return (
          <button key={t.id} type="button" role="tab" aria-selected={on} onClick={() => onChange(t.id)} className={look}>
            {t.label}
            {t.count !== undefined && t.count > 0 && <span className={cls.count}>{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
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

/** Opens WhatsApp with the text ready to send (the number of the account; nothing is sent by itself). */
export function WhatsAppButton({ phone, text, small = false }: { phone: string; text: string; small?: boolean }) {
  return (
    <a href={whatsappLink(phone, text)} target="_blank" rel="noopener noreferrer" className={small ? cls.btnRow : cls.btnApprove}>
      {small ? 'WhatsApp' : 'Send on WhatsApp'}
    </a>
  );
}

/** The birth dates and the price of every active category, closed until asked for. */
export function CategoryGuide({ categories, referenceDate, currency }: { categories: Category[]; referenceDate: string; currency: string }) {
  const lines = sortCategories(categories.filter((c) => c.active)).map((c) => ({
    id: c.id,
    text: `${categoryLabel(c)} · ${birthRangeText(c.min_age, c.max_age, referenceDate)} · ${
      c.price_cents === null ? 'price to be announced' : `${formatMoney(c.price_cents, currency)} per student`}`,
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
