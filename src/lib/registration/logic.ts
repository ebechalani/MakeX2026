// Dates, ages, categories and teams, duplicates, statements and search. Pure and browser-safe: imports types and format only.
import { formatDate } from './format';
import type { Account, Category, Payment, Settings, Statement, Student, WindowState } from './types';
import { SIM_FEE_CENTS as FEE_CENTS } from './types';

export const BEIRUT_TZ = 'Asia/Beirut';

/** Today's date (`YYYY-MM-DD`) in a time zone, Beirut by default. */
export function todayIn(now: Date, timeZone: string = BEIRUT_TZ): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** `YYYY-MM-DD` that names a real day (`2027-02-30` is false). */
export function isIsoDate(s: string): boolean {
  if (typeof s !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 1) return false; // no year 0 in Postgres (data review, finding 8)
  const date = utcDate(y, mo, d);
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** Arabic-Indic (U+0660–U+0669) and Eastern Arabic-Indic (U+06F0–U+06F9) digits become 0–9; nothing else changes. */
export function toAsciiDigits(v: string): string {
  return v.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (c) => {
    const code = c.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function isoFromUtc(date: Date): string {
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** The student form's three fields: day 1–2 digits, month 1–12, year 4 digits, and a real date; else null. */
export function dateFromParts(day: string, month: string, year: string): string | null {
  const d = toAsciiDigits(String(day ?? '')).trim();
  const m = toAsciiDigits(String(month ?? '')).trim();
  const y = toAsciiDigits(String(year ?? '')).trim();
  if (!/^\d{1,2}$/.test(d) || !/^\d{1,2}$/.test(m) || !/^\d{4}$/.test(y)) return null;
  const mo = Number(m);
  if (mo < 1 || mo > 12) return null;
  const iso = `${y}-${pad2(mo)}-${pad2(Number(d))}`;
  return isIsoDate(iso) ? iso : null;
}

/** `2018-03-05` → `{ day: '5', month: '3', year: '2018' }` (edit mode and prefill); anything else gives empty parts. */
export function dateParts(isoDate: string): { day: string; month: string; year: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate ?? '');
  if (!m) return { day: '', month: '', year: '' };
  return { day: String(Number(m[3])), month: String(Number(m[2])), year: m[1] };
}

function ymd(iso: string): [number, number, number] {
  return [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8, 10))];
}

/** Age in full years on a date. A child born on 29 February turns a year older on 1 March in other years. */
export function ageOn(dateOfBirth: string, onDate: string): number {
  const [by, bm, bd] = ymd(dateOfBirth);
  const [y, m, d] = ymd(onDate);
  return y - by - ((m < bm || (m === bm && d < bd)) ? 1 : 0);
}

/** `4–5`, `7`, `14 and over`, `up to 12`, `all ages`. */
export function ageRangeLabel(min: number | null, max: number | null): string {
  if (min !== null && max !== null) return min === max ? `${min}` : `${min}–${max}`;
  if (min !== null) return `${min} and over`;
  if (max !== null) return `up to ${max}`;
  return 'all ages';
}

/** `Fire Cadet 4–5`, `Fire Cadet 7`, `Fire Chief 14+`, `Fire Cadet up to 5`, `Drone (all ages)`. */
export function categoryLabel(c: Pick<Category, 'name' | 'min_age' | 'max_age'>): string {
  const { name, min_age: min, max_age: max } = c;
  if (min !== null && max !== null) return min === max ? `${name} ${min}` : `${name} ${min}–${max}`;
  if (min !== null) return `${name} ${min}+`;
  if (max !== null) return `${name} up to ${max}`;
  return `${name} (all ages)`;
}

/** sort_order, then name (a new array; ties keep the input order). */
export function sortCategories(cs: Category[]): Category[] {
  return [...cs].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'en'));
}

/** The same month and day n years before; 29 February becomes 28 February when that year is not a leap year. */
function yearsBefore(iso: string, years: number): string {
  const [y, m, d] = ymd(iso);
  const target = y - years;
  const leap = (target % 4 === 0 && target % 100 !== 0) || target % 400 === 0;
  const day = m === 2 && d === 29 && !leap ? 28 : d;
  return `${String(target).padStart(4, '0')}-${pad2(m)}-${pad2(day)}`;
}

/** A UTC date for y-m-d; setUTCFullYear also handles years below 100, which Date.UTC would move to 19xx. */
function utcDate(y: number, m: number, d: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d);
  return date;
}

function dayAfter(iso: string): string {
  return addDays(iso, 1);
}

/** `YYYY-MM-DD` plus n days (n may be negative): `2026-12-31` + 1 → `2027-01-01`. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = ymd(day);
  return isoFromUtc(utcDate(y, m, d + n));
}

// The simulator fee of a school or club (design 3.3; step 1 has the date, step 2A the reminder and the stop).
export { SIM_FEE_CENTS } from './types';
export const SIM_FEE_START_FLOOR = '2026-12-12';   // no 7 days start before this day
// No code stops for the fee before this day (Monday 4 January 2027: no stop in the holidays), whatever a row says.
export const SIM_FEE_FIRST_STOP = '2027-01-04';

/** The stop day written at approval: the approval day (never before 12 December 2026) + 7. */
export function simFeeStopOn(approvedOn: string): string {
  return addDays(approvedOn > SIM_FEE_START_FLOOR ? approvedOn : SIM_FEE_START_FLOOR, 7);
}

/** The account fields that set the dates of its simulator fee. */
export type SimFeeClock = Pick<Account, 'sim_fee_stop_on' | 'status_changed_at' | 'created_at'>;

/**
 * The account's own stop day, 7 days after its approval: the date written at approval, or, when that write failed (null),
 * the stop day of an approval on the Beirut day of its last status change (the approval), else of its sign-up. Route 16
 * writes that day before any new status replaces the last status change, so that it stays the approval.
 */
export function ownStopDay(a: SimFeeClock): string {
  if (a.sim_fee_stop_on !== null) return a.sim_fee_stop_on;
  const at = new Date(a.status_changed_at ?? a.created_at);
  return simFeeStopOn(Number.isNaN(at.getTime()) ? SIM_FEE_START_FLOOR : todayIn(at));
}

/** The first day on which the codes of the account stop if its fee is not covered: its own stop day, never before 4 January 2027. */
export function simFeeStopDay(a: SimFeeClock): string {
  const own = ownStopDay(a);
  return own > SIM_FEE_FIRST_STOP ? own : SIM_FEE_FIRST_STOP;
}

/** The last day to pay the simulator fee: the day before the stop day (Sunday 3 January 2027 at the earliest). */
export function simFeeLastDay(a: SimFeeClock): string {
  return addDays(simFeeStopDay(a), -1);
}

/**
 * The first day of the reminder on the club's page: day 5 after the approval, 2 days before its own stop day. For the clubs
 * approved by 12 December 2026 (their row says 19 December) that day is 17 December: they see the reminder as soon as step
 * 2A is live, with the stop day of 4 January 2027.
 */
export function simFeeReminderFrom(a: SimFeeClock): string {
  return addDays(ownStopDay(a), -2);
}

/**
 * The dates of birth a category accepts on the reference date: `to` is the latest date old enough (null without a
 * minimum), `from` the earliest date young enough (null without a maximum). Fire Cadet 4–5 on 2027-01-01 gives
 * from 2021-01-02 to 2023-01-01.
 */
export function birthRange(min: number | null, max: number | null, referenceDate: string): { from: string | null; to: string | null } {
  return {
    from: max === null ? null : dayAfter(yearsBefore(referenceDate, max + 1)),
    to: min === null ? null : yearsBefore(referenceDate, min),
  };
}

export function birthRangeText(min: number | null, max: number | null, referenceDate: string): string {
  const { from, to } = birthRange(min, max, referenceDate);
  if (from !== null && to !== null) return `born ${formatDate(from)} to ${formatDate(to)}`;
  if (to !== null) return `born ${formatDate(to)} or before`;
  if (from !== null) return `born ${formatDate(from)} or after`;
  return 'any age';
}

function acceptsAge(c: Pick<Category, 'min_age' | 'max_age'>, age: number): boolean {
  return (c.min_age === null || age >= c.min_age) && (c.max_age === null || age <= c.max_age);
}

/** The given categories whose age range accepts this date of birth, in category order. */
export function fittingCategories(dateOfBirth: string, categories: Category[], referenceDate: string): Category[] {
  const age = ageOn(dateOfBirth, referenceDate);
  return sortCategories(categories.filter((c) => acceptsAge(c, age)));
}

export type Eligibility = { ok: true; age: number } | { ok: false; age: number; error: string };

/** The age on the reference date must be inside the category's range; open categories accept every age. */
export function checkEligibility(s: Pick<Student, 'first_name' | 'last_name' | 'date_of_birth'>, c: Category, referenceDate: string): Eligibility {
  const age = ageOn(s.date_of_birth, referenceDate);
  if (acceptsAge(c, age)) return { ok: true, age };
  const first = (s.first_name ?? '').trim();
  const last = (s.last_name ?? '').trim();
  const who = first && last ? `${first} ${last}` : 'This student';
  return {
    ok: false, age,
    error: `${who} is ${age} ${age === 1 ? 'year' : 'years'} old on ${formatDate(referenceDate)}, so cannot be registered in ${categoryLabel(c)}.`,
  };
}

/** NFC, lower case, whitespace runs collapsed, trimmed. */
function normName(v: string): string {
  return (v ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** The same child: names equal after normalisation, and the same date of birth. */
export function sameStudent(a: Pick<Student, 'first_name' | 'last_name' | 'date_of_birth'>,
  b: Pick<Student, 'first_name' | 'last_name' | 'date_of_birth'>): boolean {
  return a.date_of_birth === b.date_of_birth && normName(a.first_name) === normName(b.first_name)
    && normName(a.last_name) === normName(b.last_name);
}

export function studentKey(s: Pick<Student, 'account_id' | 'first_name' | 'last_name' | 'date_of_birth'>): string {
  return `${s.account_id}|${normName(s.first_name)}|${normName(s.last_name)}|${s.date_of_birth}`;
}

/** Children, not registrations: a child in two categories of one school counts once. */
export function countStudents(students: Pick<Student, 'account_id' | 'first_name' | 'last_name' | 'date_of_birth'>[]): number {
  return new Set(students.map(studentKey)).size;
}

/** A team name as teams are compared: NFC, lower case, whitespace runs collapsed, trimmed. No team name gives ''. */
export function normTeamName(name: string | null): string {
  return normName(name ?? '');
}

/** One category of a school's Overview (Students by category). */
export interface RosterRow {
  category_id: string;
  label: string;          // categoryLabel, as in the statement's lines
  students: number;       // registrations in the category
  teams: string[];        // its team names, each in its first-seen spelling, sorted
  without_team: number;   // registrations without a team name
}
export interface CategoryRoster {
  rows: RosterRow[];
  registrations: number;            // the rows' students added up
  students: number;                 // children (countStudents): a child in two categories counts once
  teams: number;                    // the rows' teams added up: a team belongs to one category
  without_team: number;             // the rows' without_team added up
  in_several_categories: number[];  // for each child in more than one category, its number of categories (ascending)
}

/**
 * A school's students by category, for its Overview: the categories with at least one registration, in category order
 * (an inactive category that still has students is kept), with their teams. A team is a team name in one category,
 * compared with normTeamName: "Blue" in two categories is two teams. Students of an unknown category are left out, as in
 * computeStatement.
 */
export function categoryRoster(
  students: Pick<Student, 'account_id' | 'first_name' | 'last_name' | 'date_of_birth' | 'category_id' | 'team_name'>[],
  categories: Category[],
): CategoryRoster {
  const known = new Set(categories.map((c) => c.id));
  const counted = students.filter((s) => known.has(s.category_id));
  const rows: RosterRow[] = [];
  for (const c of sortCategories(categories)) {
    const inCategory = counted.filter((s) => s.category_id === c.id);
    if (inCategory.length === 0) continue;
    const teams = new Map<string, string>(); // compared name → first-seen spelling
    let withoutTeam = 0;
    for (const s of inCategory) {
      const key = normTeamName(s.team_name);
      if (key === '') withoutTeam += 1;
      else if (!teams.has(key)) teams.set(key, (s.team_name ?? '').trim().replace(/\s+/g, ' '));
    }
    rows.push({
      category_id: c.id, label: categoryLabel(c), students: inCategory.length,
      teams: [...teams.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })), without_team: withoutTeam,
    });
  }
  const categoriesOf = new Map<string, Set<string>>(); // child → its categories
  for (const s of counted) {
    const key = studentKey(s);
    categoriesOf.set(key, (categoriesOf.get(key) ?? new Set<string>()).add(s.category_id));
  }
  let registrations = 0, teams = 0, withoutTeam = 0;
  for (const r of rows) {
    registrations += r.students;
    teams += r.teams.length;
    withoutTeam += r.without_team;
  }
  return {
    rows, registrations, students: countStudents(counted), teams, without_team: withoutTeam,
    in_several_categories: [...categoriesOf.values()].map((set) => set.size).filter((n) => n > 1).sort((a, b) => a - b),
  };
}

export type Duplicate = { kind: 'same_category' | 'other_category'; existing: Student };

/** Against the same school's students: the same category first; another category only when multi-category is off. */
export function findDuplicate(candidate: Pick<Student, 'first_name' | 'last_name' | 'date_of_birth' | 'category_id'>,
  existing: Student[], allowMultiCategory: boolean, exceptId?: string): Duplicate | null {
  const same = existing.filter((e) => e.id !== exceptId && sameStudent(e, candidate));
  const inCategory = same.find((e) => e.category_id === candidate.category_id);
  if (inCategory) return { kind: 'same_category', existing: inCategory };
  if (!allowMultiCategory && same.length > 0) return { kind: 'other_category', existing: same[0] };
  return null;
}

export function duplicateMessage(d: Duplicate, candidate: Pick<Student, 'first_name' | 'last_name' | 'date_of_birth'>,
  categories: Category[]): string {
  const c = categories.find((x) => x.id === d.existing.category_id);
  const label = c ? categoryLabel(c) : 'another category';
  const text = `${candidate.first_name.trim()} ${candidate.last_name.trim()}, born ${formatDate(candidate.date_of_birth)}, `
    + `is already registered in ${label}.`;
  return d.kind === 'same_category' ? text : `${text} A student can be registered in one category only.`;
}

/** Another student of the school with the same date of birth and the same first or last name (twins exist: a warning only). */
export function findLookalike(candidate: Pick<Student, 'first_name' | 'last_name' | 'date_of_birth'>, existing: Student[],
  exceptId?: string): Student | null {
  const first = normName(candidate.first_name), last = normName(candidate.last_name);
  return existing.find((e) => e.id !== exceptId && e.date_of_birth === candidate.date_of_birth
    && (normName(e.first_name) === first || normName(e.last_name) === last) && !sameStudent(e, candidate)) ?? null;
}

export type PaymentLookalike = { kind: 'same_reference' | 'same_amount_date' | 'same_amount'; other: Payment };

/**
 * A reference without the dates and amounts a note may hold: digits joined by a slash, a dot or a comma ("18/11/2026",
 * "USD 120.50", "1,800,000 LBP"; also the Arabic decimal and thousands signs) are not the number of a transfer. Arabic
 * digits are 0-9.
 */
const withoutDatesAndAmounts = (reference: string) =>
  toAsciiDigits(reference ?? '').replace(/[0-9]+(?:[/.,\u066B\u066C][0-9]+)+/g, ' ');

/** A year standing alone in a note ("MakeX 2026"): never part of a transfer number. */
const YEAR = /^(19|20)[0-9]{2}$/;

/**
 * The numbers of 5 digits or more that a reference holds, without its dates and amounts (withoutDatesAndAmounts). A number
 * may be typed in groups of 2 to 4 digits joined by one space or dash ("OMT 012 3456", "123-456-7890"), and may start with
 * a single digit ("+961 3 123 456" holds 3123456); a longer group, a single digit after a group, and a year stand alone, so
 * that "OMT 0123456 2 students" holds 0123456 and "MakeX 2026, team 3" or "2026-12-13" holds none.
 */
export function referenceNumbers(reference: string): string[] {
  const text = withoutDatesAndAmounts(reference);
  const numbers: string[] = [];
  let run = '', last = '', end = -1;
  for (const m of text.matchAll(/[0-9]+/g)) {
    const group = m[0], start = m.index ?? 0;
    const joined = end >= 0 && /^[ \-\u2013\u00a0]$/.test(text.slice(end, start)) && last.length <= 4
      && group.length >= 2 && group.length <= 4 && !YEAR.test(last) && !YEAR.test(group);
    if (!joined) {
      if (run.length >= 5) numbers.push(run);
      run = '';
    }
    run += group;
    last = group;
    end = start + group.length;
  }
  if (run.length >= 5) numbers.push(run);
  return numbers;
}

/**
 * The reference of a payment as the number of one transfer or receipt, so that the ways of typing one number compare
 * equal: its numbers of 5 digits or more (referenceNumbers: "OMT 012 3456" and "Ref: 0123456, USD 120" are 0123456);
 * with none, its letters and digits in lower case ("TRX-4411" and "trx 4411", but not "4411"). Its dates and amounts do
 * not count. '' when no digit is left, for a note such as "cash received at the training" or "paid on 18/11" names no
 * transfer.
 */
export function paymentNumber(reference: string): string {
  const numbers = referenceNumbers(reference);
  if (numbers.length > 0) return numbers.join('');
  const r = withoutDatesAndAmounts(reference).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return /[0-9]/.test(r) ? r : '';
}

/** One of the numbers of x is one of y, or holds it, or is held by it. */
const holdsOne = (x: string[], y: string[]) => x.some((m) => y.some((n) => m.includes(n) || n.includes(m)));

/**
 * Two references name the same transfer or receipt: the same number (paymentNumber), or a number of 5 digits or more of
 * one that is, holds or is held by a number of the other ("OMT 0123456, receipt 7654321" and "Ref: 7654321").
 */
export function sameTransferNumber(a: string, b: string): boolean {
  const number = paymentNumber(a);
  if (number !== '' && number === paymentNumber(b)) return true;
  return holdsOne(referenceNumbers(a), referenceNumbers(b));
}

/**
 * Two references that name two different transfers: both hold a number of 5 digits or more (referenceNumbers), and none
 * of the one is, holds or is held by a number of the other. A shorter number, a year, a date or an amount ("18/11/2026",
 * "USD 120.50"), or a note with no digit tells nothing.
 */
export function otherTransferNumber(a: string, b: string): boolean {
  const x = referenceNumbers(a), y = referenceNumbers(b);
  return x.length > 0 && y.length > 0 && !holdsOne(x, y);
}

/**
 * Organiser warnings: the same reference anywhere (in one school, also the same number typed another way:
 * sameTransferNumber), or the same amount and date in one school (a reference missing or equal). A payment the organiser
 * recorded has no receipt, and its reference is a note ("cash received at the training") or the number of a transfer
 * whose receipt the club did not send here. So it is compared by number with the receipts of its own school only, never
 * across schools or with another recorded payment. Next to a receipt of its school, the same amount and date make it a
 * possible duplicate whatever the references, and so does the same amount on another date: the payment form and the
 * record window both start on today, so a club's copy often has another date.
 */
export function paymentLookalikes(p: Payment, all: Payment[]): PaymentLookalike[] {
  const ref = p.reference.trim().toLowerCase();
  const out: PaymentLookalike[] = [];
  for (const o of all) {
    if (o.id === p.id) continue;
    const otherRef = o.reference.trim().toLowerCase();
    const sameSchool = o.account_id === p.account_id;
    const recorded = p.receipt_type === null || o.receipt_type === null;
    const receiptAndRecorded = (p.receipt_type === null) !== (o.receipt_type === null); // one of each
    const sameReference = recorded
      ? receiptAndRecorded && sameSchool && sameTransferNumber(p.reference, o.reference)
      : (ref !== '' && ref === otherRef) || (sameSchool && sameTransferNumber(p.reference, o.reference));
    if (sameReference) out.push({ kind: 'same_reference', other: o });
    else if (sameSchool && o.amount_cents === p.amount_cents && o.paid_on === p.paid_on
      && (recorded || ref === '' || otherRef === '' || ref === otherRef)) out.push({ kind: 'same_amount_date', other: o });
    else if (sameSchool && receiptAndRecorded && o.amount_cents === p.amount_cents) out.push({ kind: 'same_amount', other: o });
  }
  return out;
}

/**
 * The cheapest way to give each row a column of its own (no more rows than columns). A cost is a list of numbers, all of
 * the same length: costs add up number by number and compare number by number, the first one that differs deciding. The
 * Hungarian method (Kuhn and Munkres) with potentials, exact, in rows² × columns steps. Returns the column of each row.
 * The rejected receipts of a club and the payments recorded for it use it (unansweredRejections).
 */
export function cheapestAssignment(cost: number[][][]): number[] {
  const n = cost.length;
  if (n === 0) return [];
  const m = cost[0].length;
  if (m < n) throw new Error('cheapestAssignment: more rows than columns');
  const size = cost[0][0].length;
  const zero = () => new Array<number>(size).fill(0);
  const plus = (a: number[], b: number[]) => a.map((x, k) => x + b[k]);
  const minus = (a: number[], b: number[]) => a.map((x, k) => x - b[k]);
  const below = (a: number[], b: number[]) => {
    for (let k = 0; k < size; k++) if (a[k] !== b[k]) return a[k] < b[k];
    return false;
  };
  // Rows and columns count from 1 here; column 0 is where each row starts. rowIn[j] is the row given column j (0: none).
  const u = Array.from({ length: n + 1 }, zero);
  const v = Array.from({ length: m + 1 }, zero);
  const rowIn = new Array<number>(m + 1).fill(0);
  const way = new Array<number>(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    rowIn[0] = i;
    let j0 = 0;
    const least = new Array<number[] | null>(m + 1).fill(null); // null: not reached yet
    const done = new Array<boolean>(m + 1).fill(false);
    do {
      done[j0] = true;
      const i0 = rowIn[j0];
      let delta: number[] | null = null;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (done[j]) continue;
        const reduced = minus(minus(cost[i0 - 1][j - 1], u[i0]), v[j]);
        const known = least[j];
        if (known === null || below(reduced, known)) {
          least[j] = reduced;
          way[j] = j0;
        }
        const now = least[j] as number[];
        if (delta === null || below(now, delta)) {
          delta = now;
          j1 = j;
        }
      }
      const step = delta as number[]; // a free column is always left: rows <= columns
      for (let j = 0; j <= m; j++) {
        if (done[j]) {
          u[rowIn[j]] = plus(u[rowIn[j]], step);
          v[j] = minus(v[j], step);
        } else {
          least[j] = minus(least[j] as number[], step);
        }
      }
      j0 = j1;
    } while (rowIn[j0] !== 0);
    do {
      const j1 = way[j0];
      rowIn[j0] = rowIn[j1];
      j0 = j1;
    } while (j0 !== 0);
  }
  const columnOf = new Array<number>(n).fill(-1);
  for (let j = 1; j <= m; j++) if (rowIn[j] !== 0) columnOf[rowIn[j] - 1] = j - 1;
  return columnOf;
}

/** Digits only, without one leading 00961, 961 or 0, so that every way of typing a Lebanese number compares. */
export function phoneSearchDigits(v: string): string {
  const digits = toAsciiDigits(v ?? '').replace(/\D/g, '');
  for (const prefix of ['00961', '961', '0']) if (digits.startsWith(prefix)) return digits.slice(prefix.length);
  return digits;
}

/** An empty query matches everything; else a case-insensitive text match, or a phone match from 3 digits on. */
export function searchMatches(query: string, texts: string[], phones: string[]): boolean {
  const q = (query ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  if (q === '') return true;
  if (texts.some((t) => (t ?? '').toLowerCase().includes(q))) return true;
  const digits = phoneSearchDigits(q);
  return digits.length >= 3 && phones.some((p) => phoneSearchDigits(p ?? '').includes(digits));
}

/**
 * The simulator fee the statement of an account counts (decision C1: USD 20 per school or club in all cases): approved
 * and suspended accounts owe it; pending and rejected ones do not, nor the organiser's account whose fee is waived.
 */
export function simFeeCentsOf(a: Pick<Account, 'status' | 'sim_fee_waived'>): number {
  return !a.sim_fee_waived && (a.status === 'approved' || a.status === 'suspended') ? FEE_CENTS : 0;
}

/**
 * Whether the simulator fee of an account is covered: it owes none (simFeeCentsOf), or USD 20 or more is verified, the
 * payments the organiser recorded for money received outside the portal included (they are verified from the start).
 * From its stop day the simulators pause the codes of an account whose fee is not covered (simFeeStopped).
 */
export function simFeeCovered(a: Pick<Account, 'status' | 'sim_fee_waived'>, verifiedCents: number): boolean {
  return simFeeCentsOf(a) === 0 || verifiedCents >= FEE_CENTS;
}

/**
 * Whether the codes of an account stop today if its simulator fee is not covered (step 2A): it owes the fee
 * (simFeeCentsOf: never the organiser's account whose fee is waived) and today is its stop day (simFeeStopDay) or later.
 * The simulator check reads the account's payments only then.
 */
export function simFeeMayStop(a: Pick<Account, 'status' | 'sim_fee_waived'> & SimFeeClock, today: string): boolean {
  return simFeeCentsOf(a) > 0 && today >= simFeeStopDay(a);
}

/**
 * Whether the simulator fee stops the codes of an account today: they may stop (simFeeMayStop) and less than USD 20 is
 * verified. A receipt that waits to be verified does not count: the codes work again once it is verified, or once the
 * organiser records the money.
 */
export function simFeeStopped(a: Pick<Account, 'status' | 'sim_fee_waived'> & SimFeeClock, verifiedCents: number,
  today: string): boolean {
  return simFeeMayStop(a, today) && !simFeeCovered(a, verifiedCents);
}

/**
 * Lines per category (students × price), totals of priced categories only, payments by status, balance = due − verified.
 * `simFeeCents` (simFeeCentsOf, 0 for the organiser's totals) is the least the account pays (decision C1): the USD 20 is
 * deducted from the registration fees, and without registrations it is the price of simulator access. When the priced fees
 * are under it, `access_cents` is the rest, and the total is the fee. Registrations that all wait for a price keep a total
 * "to be announced" (due 0), as before.
 */
export function computeStatement(students: Pick<Student, 'category_id'>[], categories: Category[],
  payments: Pick<Payment, 'amount_cents' | 'status'>[], simFeeCents = 0): Statement {
  const counts = new Map<string, number>();
  for (const s of students) counts.set(s.category_id, (counts.get(s.category_id) ?? 0) + 1);
  const lines = sortCategories(categories).filter((c) => (counts.get(c.id) ?? 0) > 0).map((c) => {
    const n = counts.get(c.id) ?? 0;
    return { category_id: c.id, label: categoryLabel(c), students: n, price_cents: c.price_cents,
      amount_cents: c.price_cents === null ? null : n * c.price_cents };
  });
  let registrations = 0, due = 0, unpricedStudents = 0, unpricedCategories = 0;
  for (const l of lines) {
    registrations += l.students;
    if (l.amount_cents === null) { unpricedStudents += l.students; unpricedCategories += 1; } else due += l.amount_cents;
  }
  let verified = 0, pending = 0, rejected = 0;
  for (const p of payments) {
    if (p.status === 'verified') verified += p.amount_cents;
    else if (p.status === 'pending') pending += p.amount_cents;
    else if (p.status === 'rejected') rejected += p.amount_cents;
  }
  const access = due === 0 && unpricedStudents > 0 ? 0 : Math.max(simFeeCents - due, 0);
  return { lines, students: registrations, due_cents: due + access, access_cents: access, unpriced_students: unpricedStudents,
    unpriced_categories: unpricedCategories, verified_cents: verified, pending_cents: pending, rejected_cents: rejected,
    balance_cents: due + access - verified };
}

/**
 * The organiser's totals (computeStatement of every registration and payment) with the schools' simulator fees that their
 * priced fees do not cover: the sum of their access_cents (decision C1), so that Total due is the schools' totals added up.
 */
export function withAccess(s: Statement, access: number): Statement {
  return { ...s, due_cents: s.due_cents + access, access_cents: s.access_cents + access, balance_cents: s.balance_cents + access };
}

/** Closed by the switch, or after the closing date (inclusive, Beirut day; ISO strings compare as dates). */
export function registrationWindow(s: Pick<Settings, 'registration_open' | 'closing_date'>, today: string): WindowState {
  const closing = s.closing_date ?? null;
  if (!s.registration_open) return { open: false, reason: 'closed', closing_date: closing, today };
  if (closing !== null && today > closing) return { open: false, reason: 'past_closing_date', closing_date: closing, today };
  return { open: true, reason: 'open', closing_date: closing, today };
}

/**
 * One order for every list and the Excel file: school (when accounts are given), category order, team (students
 * without a team last), last name, first name. Text compares with localeCompare('en', base). Stable: ties keep the
 * input order. Two schools with the same name, or two categories with the same order and name, stay apart.
 */
export function sortStudents(students: Student[], categories: Category[], accounts?: Account[]): Student[] {
  const cmp = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });
  const rank = new Map(sortCategories(categories).map((c, i) => [c.id, i] as const));
  const orgName = new Map((accounts ?? []).map((a) => [a.id, a.org_name] as const));
  return [...students].sort((a, b) => {
    if (accounts) {
      const byOrg = cmp(orgName.get(a.account_id) ?? '', orgName.get(b.account_id) ?? '');
      if (byOrg !== 0) return byOrg;
      if (a.account_id !== b.account_id) return a.account_id < b.account_id ? -1 : 1;
    }
    const byCat = (rank.get(a.category_id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.category_id) ?? Number.MAX_SAFE_INTEGER);
    if (byCat !== 0) return byCat;
    const ta = a.team_name ?? '', tb = b.team_name ?? '';
    if (ta === '' && tb !== '') return 1;
    if (tb === '' && ta !== '') return -1;
    return cmp(ta, tb) || cmp(a.last_name, b.last_name) || cmp(a.first_name, b.first_name);
  });
}
