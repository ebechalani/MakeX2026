// The organiser's Excel export (design 5.5): rows only. The page builds the workbook with xlsx in the browser.
// Pure and browser-safe. Strings stay text cells, so a value starting with `=` is never a formula.
import { formatDate, formatDateTime } from './format';
import { ageOn, categoryLabel, sortCategories, sortStudents } from './logic';
import { ACCOUNT_STATUS_LABELS, ORG_TYPE_LABELS } from './types';
import type { Account, Category, Settings, Student } from './types';

export const STUDENT_SHEET_WIDTHS: number[] = [32, 8, 14, 24, 16, 34, 20, 18, 18, 13, 12, 20, 18];

/** The header row and one row per student, in the shared order (school, category, team, last name, first name). */
export function studentSheet(students: Student[], accounts: Account[], categories: Category[], settings: Settings): (string | number)[][] {
  const header = ['School or club', 'Type', 'Account status', 'Contact person', 'Contact phone', 'Category', 'Team name',
    'Last name', 'First name', 'Date of birth', `Age on ${formatDate(settings.reference_date)}`, 'Parent or guardian phone',
    'Added on'];
  const accountById = new Map(accounts.map((a) => [a.id, a] as const));
  const categoryById = new Map(categories.map((c) => [c.id, c] as const));
  const rows = sortStudents(students, categories, accounts).map((s): (string | number)[] => {
    const a = accountById.get(s.account_id);
    const c = categoryById.get(s.category_id);
    return [
      a ? a.org_name : '', a ? ORG_TYPE_LABELS[a.org_type] : '', a ? ACCOUNT_STATUS_LABELS[a.status] : '',
      a ? a.contact_name : '', a ? a.phone : '', c ? categoryLabel(c) : '', s.team_name ?? '', s.last_name, s.first_name,
      s.date_of_birth, ageOn(s.date_of_birth, settings.reference_date), s.parent_phone ?? '', formatDateTime(s.created_at),
    ];
  });
  return [header, ...rows];
}

/**
 * An Excel sheet name: dashes made plain, a leading `MakeX ` removed, `: \ / ? * [ ]` removed, trimmed, at most 31
 * characters. Empty or already taken (Excel compares names without case) → `Category ${n}`, the first free n.
 */
export function sheetName(label: string, taken: Set<string>): string {
  const isTaken = (name: string) => [...taken].some((t) => t.toLowerCase() === name.toLowerCase());
  let name = label.replace(/[\u2013\u2014]/g, '-').replace(/^MakeX /, '').replace(/[:\\/?*[\]]/g, '').trim();
  let cut = '';
  for (const ch of Array.from(name)) {
    if (cut.length + ch.length > 31) break;
    cut += ch;
  }
  name = cut.trim();
  if (name !== '' && !isTaken(name)) return name;
  for (let n = 1; ; n += 1) if (!isTaken(`Category ${n}`)) return `Category ${n}`;
}

/** No category filter: `All`, then one sheet per category with students, in category order. A filter: one sheet. */
export function exportSheets(students: Student[], accounts: Account[], categories: Category[], settings: Settings,
  categoryId: string | null): { name: string; rows: (string | number)[][] }[] {
  const taken = new Set<string>();
  const sheet = (label: string, list: Student[]) => {
    const name = sheetName(label, taken);
    taken.add(name);
    return { name, rows: studentSheet(list, accounts, categories, settings) };
  };
  if (categoryId !== null) {
    const c = categories.find((x) => x.id === categoryId);
    return [sheet(c ? categoryLabel(c) : '', students.filter((s) => s.category_id === categoryId))];
  }
  taken.add('All');
  const out = [{ name: 'All', rows: studentSheet(students, accounts, categories, settings) }];
  for (const c of sortCategories(categories)) {
    const list = students.filter((s) => s.category_id === c.id);
    if (list.length > 0) out.push(sheet(categoryLabel(c), list));
  }
  return out;
}

/** NFKD without combining marks, lower case, runs of other characters as `-`, at most 40 characters (may be empty). */
function bareSlug(name: string): string {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
}

/** NFKD without combining marks, lower case, runs of other characters as `-`, at most 40 characters; empty → `school`. */
export function fileSlug(name: string): string {
  const slug = bareSlug(name);
  return slug === '' ? 'school' : slug;
}

/**
 * `MakeX_2027_${category code or all-categories}[_${school slug}][_filtered]_${today}.xlsx`, after the active filters.
 * `filtered` is set when a search or "Approved accounts only" narrows the rows, so that two different files never share a
 * name (correctness review of the pages, finding 5). A school name with no Latin letter (Arabic only) gives no slug: the
 * account's username stands in for it, so that two such schools never share a file name (final review, finding 22).
 */
export function exportFileName(today: string, categoryCode?: string, orgName?: string, filtered = false, username?: string): string {
  const school = orgName ? `_${bareSlug(orgName) || (username ? bareSlug(username) : '') || 'school'}` : '';
  return `MakeX_2027_${categoryCode ?? 'all-categories'}${school}${filtered ? '_filtered' : ''}_${today}.xlsx`;
}
