import 'server-only';
import {
  categoryLabel, computeStatement, registrationWindow, simFeeCentsOf, sortCategories, sortStudents, todayIn, withAccess,
} from '../logic';
import type { Account, AdminOverview, Payment, PublicInfo, SchoolDashboard, Settings, Student } from '../types';
import { classCodeForDashboard, classCodesForOverview } from './class-code';
import { isNotSetUp } from './errors';
import type { Store } from './store';

// What the dashboards and the public pages read (routes 4, 14 and 24), design 4.11.

/** A school that is not approved does not see the payment details (D18): they often hold a personal phone and name. */
function withoutPaymentDetails(s: Settings): Settings {
  return {
    registration_open: s.registration_open, closing_date: s.closing_date, reference_date: s.reference_date, currency: s.currency,
    allow_multi_category: s.allow_multi_category, bank_details: '', omt_details: '', whish_details: '',
    contact_details: s.contact_details, updated_at: s.updated_at,
  };
}

/**
 * The payments without one the organiser removed. A removed payment comes back only when a press of the record window
 * inserted it again after the removal and then failed before it could look (route 28): its id is kept in
 * reg_removed_payments, so it is removed again here, and the page that lists it (the organiser's or the club's) neither
 * shows nor counts it; nor does the simulator check, when it adds up a club's fee (server/simulator.ts). One read, and
 * only when the list holds a payment recorded by the organiser: there is none before supabase/payments-recorded.sql (if
 * its table is missing all the same, nothing is removed).
 */
export async function withoutRemoved(store: Store, payments: Payment[]): Promise<Payment[]> {
  const recorded = payments.filter((p) => p.receipt_type === null).map((p) => p.id);
  if (recorded.length === 0) return payments;
  const back = await store.payments.removedAmong(recorded).catch((e: unknown) => {
    if (isNotSetUp(e)) return [] as string[];
    throw e;
  });
  if (back.length === 0) return payments;
  for (const id of back) await store.payments.removeRecorded(id);
  return payments.filter((p) => !back.includes(p.id));
}

function byAccount<T extends { account_id: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const list = out.get(r.account_id);
    if (list) list.push(r);
    else out.set(r.account_id, [r]);
  }
  return out;
}

/** Route 4. The categories are shown to every status; students, payments, the statement and the class code only once approved. */
export async function schoolDashboard(store: Store, account: Account, now: Date): Promise<SchoolDashboard> {
  const [settings, list] = await Promise.all([store.settings.get(), store.categories.list()]);
  const windowState = registrationWindow(settings, todayIn(now));
  const categories = sortCategories(list);
  if (account.status !== 'approved') {
    return { account, window: windowState, settings: withoutPaymentDetails(settings), categories, students: [], payments: [], statement: null,
      class_code: null };
  }
  const [students, listed, classCode] = await Promise.all([
    store.students.list({ accountId: account.id }),
    store.payments.list({ accountId: account.id }),
    classCodeForDashboard(store, account),
  ]);
  const payments = await withoutRemoved(store, listed);
  return {
    account, window: windowState, settings, categories,
    students: sortStudents(students, categories),
    payments,
    statement: computeStatement(students, categories, payments, simFeeCentsOf(account)),
    class_code: classCode,
  };
}

/** Route 14: everything, with one statement per school and one row per category. */
export async function adminOverview(store: Store, now: Date): Promise<AdminOverview> {
  const [settings, list, accounts, students, listed, classCodes] = await Promise.all([
    store.settings.get(), store.categories.list(), store.accounts.list(), store.students.list(), store.payments.list(),
    classCodesForOverview(store),
  ]);
  const payments = await withoutRemoved(store, listed);
  const categories = sortCategories(list);
  const studentsOf = byAccount<Student>(students);
  const paymentsOf = byAccount<Payment>(payments);
  const byName = (a: Account, b: Account) =>
    a.org_name.localeCompare(b.org_name, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  // Schools that are approved, or that have a student or a payment whatever their status.
  const schools = accounts
    .filter((a) => a.status === 'approved' || studentsOf.has(a.id) || paymentsOf.has(a.id))
    .sort(byName)
    .map((account) => ({ account, statement: computeStatement(studentsOf.get(account.id) ?? [], categories, paymentsOf.get(account.id) ?? [],
      simFeeCentsOf(account)) }));
  const byCategory = categories.map((category) => {
    const inCategory = students.filter((s) => s.category_id === category.id);
    return {
      category, label: categoryLabel(category), students: inCategory.length,
      schools: new Set(inCategory.map((s) => s.account_id)).size,
      amount_cents: category.price_cents === null ? null : inCategory.length * category.price_cents,
    };
  });
  const totals = {
    ...withAccess(computeStatement(students, categories, payments), schools.reduce((t, r) => t + r.statement.access_cents, 0)),
    approved_accounts: accounts.filter((a) => a.status === 'approved').length,
    pending_accounts: accounts.filter((a) => a.status === 'pending').length,
  };
  return {
    settings, window: registrationWindow(settings, todayIn(now)), categories, accounts,
    students: sortStudents(students, categories, accounts), payments, schools, byCategory, totals, class_codes: classCodes,
  };
}

/** Route 24 (public): the contact text only, and nothing else. */
export async function publicInfo(store: Store): Promise<PublicInfo> {
  const settings = await store.settings.get();
  return { contact_details: settings.contact_details };
}
