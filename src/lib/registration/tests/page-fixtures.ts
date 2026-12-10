// Data and helpers for the page tests (pages.test.ts, pages-logic.test.ts): made-up schools, students and payments, the
// two dashboards built the way the server builds them, and a render to static HTML inside a stand-in app router.
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { categoryLabel, computeStatement, registrationWindow, simFeeCentsOf, withAccess } from '@/lib/registration/logic';
import { DEFAULT_SETTINGS, SEED_CATEGORIES } from '@/lib/registration/seed';
import type { Account, AdminOverview, Category, Payment, SchoolDashboard, Settings, Student } from '@/lib/registration/types';

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const TODAY = '2026-12-03';
export const T0 = '2026-11-20T10:00:00.000Z';

export const SETTINGS: Settings = {
  ...DEFAULT_SETTINGS, updated_at: T0, bank_details: 'Test Bank\nAccount 000-111', contact_details: 'WhatsApp +961 3 000 000',
};

/** The ten categories of the seed, with the prices given by code (cents); the others have no price. */
export function categories(prices: Record<string, number> = {}, over: Record<string, Partial<Category>> = {}): Category[] {
  return SEED_CATEGORIES.map((c, i) => ({
    id: uuid(100 + i), code: c.code, name: c.name, min_age: c.min_age, max_age: c.max_age,
    price_cents: prices[c.code] ?? null, active: true, sort_order: c.sort_order, ...over[c.code],
  }));
}
export const catId = (code: string) => uuid(100 + SEED_CATEGORIES.findIndex((c) => c.code === code));

export function account(n: number, over: Partial<Account> = {}): Account {
  return {
    id: uuid(n), username: `testschool${n}`, org_name: `Test School ${n}`, org_type: 'school', contact_name: 'Rana Testperson',
    phone: '+96135550101', email: `office${n}@school.example`, consent_at: T0, status: 'approved', status_changed_at: T0,
    created_at: T0, sim_fee_stop_on: null, sim_fee_waived: false, sim_consent_at: null, ...over,
  };
}

/** A made-up simulator code of the right form for fixture student n (never a real code). */
export function fixtureSimCode(n: number): string {
  const A = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let x = n + 1;
  let out = '';
  for (let i = 0; i < 4; i += 1) { out = A[x % A.length] + out; x = Math.floor(x / A.length); }
  return `TEST${out}`;
}

export function student(n: number, accountN: number, code: string, over: Partial<Student> = {}): Student {
  return {
    id: uuid(1000 + n), account_id: uuid(accountN), category_id: catId(code), first_name: `Mira${String.fromCharCode(96 + (n % 26) + 1)}`,
    last_name: 'Quillfeather', date_of_birth: '2018-03-12', team_name: null, parent_phone: null, created_at: T0, updated_at: T0,
    sim_code: fixtureSimCode(n), ...over,
  };
}

export function payment(n: number, accountN: number, over: Partial<Payment> = {}): Payment {
  return {
    id: uuid(5000 + n), account_id: uuid(accountN), method: 'omt', amount_cents: 12050, paid_on: '2026-11-18', reference: `OMT-${n}`,
    receipt_type: 'image/jpeg', status: 'pending', review_note: null, reviewed_at: null, created_at: T0, ...over,
  };
}

/** What GET /api/registration/school answers for an approved school (statement as the server computes it). */
export function schoolDashboard(opts: {
  cats?: Category[]; students?: Student[]; payments?: Payment[]; open?: boolean; account?: Account; classCode?: string | null;
} = {}): SchoolDashboard {
  const cats = opts.cats ?? categories();
  const students = opts.students ?? [];
  const payments = opts.payments ?? [];
  const acc = opts.account ?? account(1);
  return {
    account: acc, window: registrationWindow({ registration_open: opts.open ?? true, closing_date: null }, TODAY),
    settings: SETTINGS, categories: cats, students, payments, statement: computeStatement(students, cats, payments, simFeeCentsOf(acc)),
    class_code: opts.classCode ?? null,
  };
}

/** What GET /api/registration/admin/overview answers (the rules of server/views.ts). */
export function adminOverview(accounts: Account[], students: Student[], payments: Payment[], cats: Category[] = categories(),
  classCodes: Record<string, string> | null = null): AdminOverview {
  const schools = accounts
    .filter((a) => a.status === 'approved' || students.some((s) => s.account_id === a.id) || payments.some((p) => p.account_id === a.id))
    .map((a) => ({
      account: a,
      statement: computeStatement(students.filter((s) => s.account_id === a.id), cats, payments.filter((p) => p.account_id === a.id),
        simFeeCentsOf(a)),
    }));
  const byCategory = cats.map((c) => {
    const inCategory = students.filter((s) => s.category_id === c.id);
    return {
      category: c, label: categoryLabel(c), students: inCategory.length, schools: new Set(inCategory.map((s) => s.account_id)).size,
      amount_cents: c.price_cents === null ? null : inCategory.length * c.price_cents,
    };
  });
  return {
    settings: SETTINGS, window: registrationWindow(SETTINGS, TODAY), categories: cats, accounts, students, payments, schools, byCategory,
    totals: {
      ...withAccess(computeStatement(students, cats, payments), schools.reduce((t, r) => t + r.statement.access_cents, 0)),
      approved_accounts: accounts.filter((a) => a.status === 'approved').length,
      pending_accounts: accounts.filter((a) => a.status === 'pending').length,
    },
    class_codes: classCodes,
  };
}

const router: AppRouterInstance = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };

/** The static HTML of an element, inside an app router (the school pages call useRouter). */
export function render(el: ReactElement): string {
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router }, el));
}

/** The visible text, with tags as spaces and entities decoded. */
export function textOf(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

/** The opening tag of the element with this id. */
export function tagWithId(html: string, id: string): string {
  const m = new RegExp(`<[a-z]+\\b[^>]*\\sid="${id}"[^>]*>`).exec(html);
  if (!m) throw new Error(`no element with id ${id}`);
  return m[0];
}

/** The value (and the note) of the stat with this label, judged by its label and not by the whole page text. */
export function statOf(html: string, label: string): { value: string; note: string | null } | null {
  const esc = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`>${esc}</div><div class="[^"]*">([^<]*)</div>(?:<div class="mt-1[^"]*">([^<]*)</div>)?`).exec(html);
  return m ? { value: textOf(m[1]), note: m[2] === undefined ? null : textOf(m[2]) } : null;
}

/** The class of the card of the stat with this label (its place in the grid). */
export function statClass(html: string, label: string): string | null {
  const esc = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`<div class="([^"]*)"><div class="[^"]*">${esc}</div>`).exec(html);
  return m ? m[1] : null;
}

/** The text of each cell of each row of the first tbody or tfoot. */
export function cells(html: string, part: 'tbody' | 'tfoot'): string[][] {
  const rows = new RegExp(`<${part}[^>]*>(.*?)</${part}>`).exec(html)?.[1] ?? '';
  return [...rows.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((c) => textOf(c[1])));
}

/**
 * The sentences of a page as it is seen from sm up: the copies made for a phone (the payment cards, the lines under a
 * table's first column) are left out. Each text between tags is cut after its full stops; a sentence ends with a full stop
 * and has three words or more.
 */
export function sentencesOf(html: string): string[] {
  const wide = html.replace(/<ul class="[^"]*\bsm:hidden\b[^"]*">[\s\S]*?<\/ul>/g, ' ')
    .replace(/<div class="[^"]*\bsm:hidden\b[^"]*">[^<]*<\/div>/g, ' ').replace(/<!-- -->/g, '');
  return [...wide.matchAll(/>([^<>]+)</g)].flatMap((m) => textOf(m[1]).split(/(?<=\.) /))
    .filter((s) => s.endsWith('.') && s.split(' ').length >= 3);
}

export const noop = () => {};
export const resolved = async () => null;
