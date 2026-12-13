import 'server-only';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { isIsoDate } from '../logic';
import { DEFAULT_SETTINGS, SEED_CATEGORIES } from '../seed';
import { CURRENCIES, PAYMENT_METHODS, RECEIPT_TYPES } from '../types';
import type { Account, Category, Payment, ReceiptType, Settings, Student } from '../types';
import { EMAIL_RE, SIM_CODE_RE, SIM_GAME_RE, USERNAME_RE, UUID_RE } from '../validate';
import { DuplicateError, NotSetUpError } from './errors';
import type { AccountRecord, AttemptScope, PaymentRecord, RecordedPayment, SessionWithAccount, SimUseRow, Store } from './store';

export type MemoryStore = Store & {
  files: Map<string, { bytes: Buffer; type: ReceiptType }>;
  simUseRows(): SimUseRow[];                                            // tests and browser checks: the use rows, as copies
  openDemoReceipt(token: string, now: Date): { bytes: Buffer; type: ReceiptType } | null;
};

/**
 * seed (default true): the ten Season 2027 categories without prices, and the default settings.
 * simCode (tests only): replaces the column default of reg_students.sim_code, to make a code clash happen on purpose.
 * classCodes (default true): false is a database where supabase/simulator-class-code.sql was not run (no class code
 * column: every classCodes call is NotSetUpError, and a use row without a student is refused as by NOT NULL).
 * recordedPayments (default true): false is a database where supabase/payments-recorded.sql was not run (the receipt
 * columns are NOT NULL: payments.record is NotSetUpError, as the Supabase store maps that refusal).
 */
export interface MemoryStoreOptions { seed?: boolean; simCode?: () => string; classCodes?: boolean; recordedPayments?: boolean }

// Stored rows: the table columns the store keeps (dates as ISO strings).
type AccountRow = AccountRecord & { updated_at: string; sim_class_code: string | null };
type SessionStored = { token_hash: string; kind: 'school' | 'admin'; account_id: string | null; expires_at: string; created_at: string };
type AttemptRow = { id: string; scope: AttemptScope; key_hash: string; created_at: string };
type CategoryRow = Category & { created_at: string; updated_at: string };

const ATTEMPT_SCOPES: readonly AttemptScope[] = ['account', 'ip', 'admin_ip', 'signup_ip', 'signup_all'];
const PHONE_DB = /^\+?[0-9]{7,15}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const RECEIPT_PATH_DB = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;
// supabase/simulator-signup.sql: the code alphabet (31 characters, no 0 O 1 I L); the form checks are in validate.ts.
const SIM_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

// The CHECK, NOT NULL and foreign key constraints of supabase/registration-2027.sql and supabase/simulator-signup.sql, so that tests on this store fail
// where Postgres would. char_length counts code points; btrim removes spaces only.
const charLen = (s: unknown): number => (typeof s === 'string' ? Array.from(s).length : -1);
const spaceTrimmed = (s: unknown): boolean => typeof s === 'string' && s === s.replace(/^ +| +$/g, '');
const isTimestamp = (s: unknown): boolean => typeof s === 'string' && !Number.isNaN(Date.parse(s));
const isDate = (s: unknown): boolean => typeof s === 'string' && isIsoDate(s);
const intIn = (v: unknown, min: number, max: number): boolean => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const intOrNullIn = (v: unknown, min: number, max: number): boolean => v === null || intIn(v, min, max);
function constraint(ok: boolean, what: string, name: string): void {
  if (!ok) throw new Error(`${what}: new row violates check constraint "${name}"`);
}
function foreignKey(ok: boolean, what: string, name: string): void {
  if (!ok) throw new Error(`${what}: violates foreign key constraint "${name}"`);
}
/** Postgres refuses text with a lone UTF-16 surrogate (22P02 when PostgREST reads the JSON body); an emoji is a pair and passes. */
function wellFormed(what: string, ...texts: unknown[]): void {
  for (const t of texts) if (typeof t === 'string' && /\p{Cs}/u.test(t)) throw new Error(`${what}: invalid input: a lone UTF-16 surrogate`);
}

const time = (s: string): number => Date.parse(s);
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// Read copies, built field by field: callers never hold a stored row, and never get a hash or a path by accident.
function publicAccount(r: AccountRow): Account {
  return { id: r.id, username: r.username, org_name: r.org_name, org_type: r.org_type, contact_name: r.contact_name, phone: r.phone,
    email: r.email, consent_at: r.consent_at, status: r.status, status_changed_at: r.status_changed_at, created_at: r.created_at,
    sim_fee_stop_on: r.sim_fee_stop_on, sim_fee_waived: r.sim_fee_waived, sim_consent_at: r.sim_consent_at };
}
function publicCategory(r: CategoryRow): Category {
  return { id: r.id, code: r.code, name: r.name, min_age: r.min_age, max_age: r.max_age, price_cents: r.price_cents, active: r.active,
    sort_order: r.sort_order };
}
function copyStudent(r: Student): Student {
  return { id: r.id, account_id: r.account_id, category_id: r.category_id, first_name: r.first_name, last_name: r.last_name,
    date_of_birth: r.date_of_birth, team_name: r.team_name, parent_phone: r.parent_phone, created_at: r.created_at,
    updated_at: r.updated_at, sim_code: r.sim_code };
}
function publicPayment(r: PaymentRecord): Payment {
  return { id: r.id, account_id: r.account_id, method: r.method, amount_cents: r.amount_cents, paid_on: r.paid_on, reference: r.reference,
    receipt_type: r.receipt_type, status: r.status, review_note: r.review_note, reviewed_at: r.reviewed_at, created_at: r.created_at };
}
function copySettings(s: Settings): Settings {
  return { registration_open: s.registration_open, closing_date: s.closing_date, reference_date: s.reference_date, currency: s.currency,
    allow_multi_category: s.allow_multi_category, bank_details: s.bank_details, omt_details: s.omt_details,
    whish_details: s.whish_details, contact_details: s.contact_details, updated_at: s.updated_at };
}

/** students.list and payments.list: a filter's accountId must be a UUID; only list() with no argument lists every school. */
function accountFilter(filter: { accountId: string } | undefined): string | null {
  if (filter === undefined) return null;
  const id = filter !== null && typeof filter === 'object' ? (filter as { accountId?: unknown }).accountId : undefined;
  if (typeof id !== 'string' || !UUID_RE.test(id)) throw new Error('accountId must be a UUID');
  return id;
}

/** The same Store in memory, for tests and REGISTRATION_DEMO_STORE=memory (lost when the process ends); options above. */
export function memoryStore(options: MemoryStoreOptions = {}): MemoryStore {
  const accounts = new Map<string, AccountRow>();
  const sessions = new Map<string, SessionStored>();
  const attempts = new Map<string, AttemptRow>();
  const categories = new Map<string, CategoryRow>();
  const students = new Map<string, Student>();
  const payments = new Map<string, PaymentRecord>();
  const files = new Map<string, { bytes: Buffer; type: ReceiptType }>();
  const links = new Map<string, { path: string; expires: number }>();
  const simUse = new Map<string, SimUseRow>();                       // key: student (or class and account), game, day
  const removedIds = new Set<string>();                              // reg_removed_payments: the payments the organiser removed
  const classCodesOn = options.classCodes !== false;
  const recordedOn = options.recordedPayments !== false;
  let settings: Settings | null = null;

  /** The column default of reg_students.sim_code: 8 characters of the 31, from the strong generator. */
  function newSimCode(): string {
    if (options.simCode) return options.simCode();
    let code = '';
    for (let i = 0; i < 8; i += 1) code += SIM_CODE_ALPHABET[randomInt(SIM_CODE_ALPHABET.length)];
    return code;
  }

  if (options.seed !== false) {
    const at = new Date().toISOString();
    for (const c of SEED_CATEGORIES) {
      const id = randomUUID();
      categories.set(id, { id, code: c.code, name: c.name, min_age: c.min_age, max_age: c.max_age, price_cents: null, active: true,
        sort_order: c.sort_order, created_at: at, updated_at: at });
    }
    settings = {
      registration_open: DEFAULT_SETTINGS.registration_open, closing_date: DEFAULT_SETTINGS.closing_date,
      reference_date: DEFAULT_SETTINGS.reference_date, currency: DEFAULT_SETTINGS.currency,
      allow_multi_category: DEFAULT_SETTINGS.allow_multi_category, bank_details: DEFAULT_SETTINGS.bank_details,
      omt_details: DEFAULT_SETTINGS.omt_details, whish_details: DEFAULT_SETTINGS.whish_details,
      contact_details: DEFAULT_SETTINGS.contact_details, updated_at: at,
    };
  }

  /** The unique index reg_students_once_per_category: (account, category, lower(first), lower(last), date of birth). */
  function sameRegistration(a: Pick<Student, 'account_id' | 'category_id' | 'first_name' | 'last_name' | 'date_of_birth'>,
    b: Pick<Student, 'account_id' | 'category_id' | 'first_name' | 'last_name' | 'date_of_birth'>): boolean {
    return a.account_id === b.account_id && a.category_id === b.category_id && a.date_of_birth === b.date_of_birth
      && a.first_name.toLowerCase() === b.first_name.toLowerCase() && a.last_name.toLowerCase() === b.last_name.toLowerCase();
  }

  function checkStudentRow(r: Student, what: string): void {
    wellFormed(what, r.first_name, r.last_name, r.team_name, r.parent_phone);
    foreignKey(categories.has(r.category_id), what, 'reg_students_category_id_fkey');
    constraint(charLen(r.first_name) >= 1 && charLen(r.first_name) <= 60 && spaceTrimmed(r.first_name), what, 'reg_students_first_name_check');
    constraint(charLen(r.last_name) >= 1 && charLen(r.last_name) <= 60 && spaceTrimmed(r.last_name), what, 'reg_students_last_name_check');
    constraint(isDate(r.date_of_birth) && r.date_of_birth >= '1920-01-01', what, 'reg_students_date_of_birth_check');
    constraint(r.team_name === null || (charLen(r.team_name) >= 1 && charLen(r.team_name) <= 60), what, 'reg_students_team_name_check');
    constraint(r.parent_phone === null || (typeof r.parent_phone === 'string' && PHONE_DB.test(r.parent_phone)), what,
      'reg_students_parent_phone_check');
    constraint(typeof r.sim_code === 'string' && SIM_CODE_RE.test(r.sim_code), what, 'reg_students_sim_code_form');
    for (const other of students.values()) {
      if (other.id !== r.id && sameRegistration(other, r)) throw new DuplicateError(`${what}: duplicate key value violates unique constraint "reg_students_once_per_category"`);
      if (other.id !== r.id && other.sim_code === r.sim_code) throw new DuplicateError(`${what}: duplicate key value violates unique constraint "reg_students_sim_code"`);
    }
    // The guard of simulator-class-code.sql: a class code is never a student code (same answer as the index).
    for (const a of accounts.values()) {
      if (a.sim_class_code === r.sim_code) throw new DuplicateError(`${what}: duplicate key value violates unique constraint "reg_students_sim_code"`);
    }
  }

  /** reg_accounts.sim_class_code: its form check, its unique index and the guard against student codes. */
  function setClassCode(r: AccountRow, code: string): void {
    const what = 'class code';
    constraint(typeof code === 'string' && SIM_CODE_RE.test(code), what, 'reg_accounts_sim_class_code_form');
    const clash = () => new DuplicateError(`${what}: duplicate key value violates unique constraint "reg_accounts_sim_class_code"`);
    for (const a of accounts.values()) if (a.id !== r.id && a.sim_class_code === code) throw clash();
    for (const st of students.values()) if (st.sim_code === code) throw clash();
    r.sim_class_code = code;
  }
  function classCodesReady(): void {
    if (!classCodesOn) throw new NotSetUpError('class code: column reg_accounts.sim_class_code does not exist');
  }

  function checkPaymentReview(r: PaymentRecord, what: string): void {
    wellFormed(what, r.review_note);
    constraint((r.status === 'pending') === (r.reviewed_at === null), what, 'reg_payments_reviewed');
    // supabase/payments-recorded.sql: both receipt columns or neither; a payment without a receipt is always verified.
    constraint((r.receipt_path === null) === (r.receipt_type === null) && (r.receipt_path !== null || r.status === 'verified'),
      what, 'reg_payments_recorded');
    constraint(r.status !== 'rejected' || (r.review_note ?? '').replace(/^ +| +$/g, '').length > 0, what, 'reg_payments_reject_note');
    constraint(r.review_note === null || charLen(r.review_note) <= 500, what, 'reg_payments_review_note_check');
  }

  const store: MemoryStore = {
    files,

    accounts: {
      async insert(row, now) {
        const what = 'account insert';
        wellFormed(what, row.username, row.password_hash, row.org_name, row.contact_name, row.phone, row.email);
        constraint(typeof row.username === 'string' && USERNAME_RE.test(row.username), what, 'reg_accounts_username_check');
        constraint(typeof row.password_hash === 'string' && row.password_hash.startsWith('scrypt$'), what, 'reg_accounts_password_hash_check');
        constraint(charLen(row.org_name) >= 2 && charLen(row.org_name) <= 120 && spaceTrimmed(row.org_name), what, 'reg_accounts_org_name_check');
        constraint(row.org_type === 'school' || row.org_type === 'club', what, 'reg_accounts_org_type_check');
        constraint(charLen(row.contact_name) >= 2 && charLen(row.contact_name) <= 80 && spaceTrimmed(row.contact_name), what,
          'reg_accounts_contact_name_check');
        constraint(typeof row.phone === 'string' && PHONE_DB.test(row.phone), what, 'reg_accounts_phone_check');
        constraint(charLen(row.email) <= 254 && typeof row.email === 'string' && EMAIL_RE.test(row.email), what, 'reg_accounts_email_check');
        constraint(isTimestamp(row.consent_at), what, 'reg_accounts_consent_at_not_null');
        for (const a of accounts.values()) {
          if (a.username === row.username) throw new DuplicateError(`${what}: duplicate key value violates unique constraint "reg_accounts_username_key"`);
        }
        const at = now.toISOString();
        const id = randomUUID();
        const rec: AccountRow = {
          id, username: row.username, password_hash: row.password_hash, org_name: row.org_name, org_type: row.org_type,
          contact_name: row.contact_name, phone: row.phone, email: row.email, consent_at: row.consent_at, status: 'pending',
          status_changed_at: null, created_at: at, updated_at: at,
          sim_fee_stop_on: null, sim_fee_waived: false, sim_consent_at: row.consent_at, sim_class_code: null,
        };
        accounts.set(id, rec);
        return publicAccount(rec);
      },
      async byId(id) {
        const r = accounts.get(id);
        return r ? publicAccount(r) : null;
      },
      async byUsername(username) {
        for (const r of accounts.values()) {
          if (r.username === username) return { ...publicAccount(r), password_hash: r.password_hash };
        }
        return null;
      },
      async list() {
        return [...accounts.values()]
          .sort((a, b) => a.org_name.localeCompare(b.org_name, 'en') || byText(a.id, b.id))
          .map(publicAccount);
      },
      async setStatus(id, status, now) {
        const r = accounts.get(id);
        if (!r) return null;
        constraint(status === 'approved' || status === 'rejected' || status === 'suspended', 'account status', 'reg_accounts_status_check');
        const at = now.toISOString();
        r.status = status;
        r.status_changed_at = at;
        r.updated_at = at;
        return publicAccount(r);
      },
      async setPasswordHash(id, passwordHash, now) {
        const r = accounts.get(id);
        if (!r) return false;
        constraint(typeof passwordHash === 'string' && passwordHash.startsWith('scrypt$'), 'account password', 'reg_accounts_password_hash_check');
        r.password_hash = passwordHash;
        r.updated_at = now.toISOString();
        return true;
      },
      async startSimFee(id, stopOn) {
        const r = accounts.get(id);
        if (!r || r.sim_fee_stop_on !== null) return null;
        constraint(isDate(stopOn), 'account simulator fee', 'reg_accounts_sim_fee_stop_on');
        r.sim_fee_stop_on = stopOn;
        return publicAccount(r);
      },
    },

    sessions: {
      async insert(row) {
        const what = 'session insert';
        constraint(typeof row.token_hash === 'string' && HEX64.test(row.token_hash), what, 'reg_sessions_token_hash_check');
        constraint(row.kind === 'school' || row.kind === 'admin', what, 'reg_sessions_kind_check');
        const accountId = row.account_id ?? null;
        constraint((row.kind === 'admin') === (accountId === null), what, 'reg_sessions_kind_account');
        foreignKey(accountId === null || accounts.has(accountId), what, 'reg_sessions_account_id_fkey');
        constraint(isTimestamp(row.expires_at), what, 'reg_sessions_expires_at_not_null');
        if (sessions.has(row.token_hash)) throw new DuplicateError(`${what}: duplicate key value violates unique constraint "reg_sessions_pkey"`);
        sessions.set(row.token_hash, { token_hash: row.token_hash, kind: row.kind, account_id: accountId, expires_at: row.expires_at,
          created_at: new Date().toISOString() });
      },
      async find(tokenHash, kind, now) {
        const s = sessions.get(tokenHash);
        if (!s || s.kind !== kind || time(s.expires_at) <= now.getTime()) return null;
        const a = s.account_id === null ? undefined : accounts.get(s.account_id);
        const found: SessionWithAccount = { token_hash: s.token_hash, kind: s.kind, account_id: s.account_id, expires_at: s.expires_at,
          account: a ? publicAccount(a) : null };
        return found;
      },
      async remove(tokenHash) {
        sessions.delete(tokenHash);
      },
      async removeForAccount(accountId) {
        for (const [hash, s] of sessions) if (s.account_id === accountId) sessions.delete(hash);
      },
      async purgeExpired(now) {
        for (const [hash, s] of sessions) if (time(s.expires_at) < now.getTime()) sessions.delete(hash);
      },
    },

    attempts: {
      async record(rows) {
        for (const r of rows) {
          constraint(ATTEMPT_SCOPES.includes(r.scope), 'attempt insert', 'reg_login_attempts_scope_check');
          constraint(typeof r.key_hash === 'string' && HEX64.test(r.key_hash), 'attempt insert', 'reg_login_attempts_key_hash_check');
        }
        const at = new Date().toISOString();
        return rows.map((r) => {
          const id = randomUUID();
          attempts.set(id, { id, scope: r.scope, key_hash: r.key_hash, created_at: at });
          return id;
        });
      },
      async since(keyHashes, from) {
        return [...attempts.values()]
          .filter((a) => keyHashes.includes(a.key_hash) && time(a.created_at) >= from.getTime())
          .sort((a, b) => time(a.created_at) - time(b.created_at) || byText(a.id, b.id))
          .map((a) => ({ key_hash: a.key_hash, created_at: a.created_at }));
      },
      async remove(ids) {
        for (const id of ids) attempts.delete(id);
      },
      async clearKey(keyHash) {
        for (const [id, a] of attempts) if (a.key_hash === keyHash) attempts.delete(id);
      },
      async purge(before) {
        for (const [id, a] of attempts) if (time(a.created_at) < before.getTime()) attempts.delete(id);
      },
    },

    categories: {
      async list() {
        return [...categories.values()]
          .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'en') || byText(a.id, b.id))
          .map(publicCategory);
      },
      async update(id, patch, now) {
        const r = categories.get(id);
        if (!r) return null;
        const what = 'category update';
        wellFormed(what, patch.name);
        constraint(charLen(patch.name) >= 2 && charLen(patch.name) <= 80 && spaceTrimmed(patch.name), what, 'reg_categories_name_check');
        const minAge = patch.min_age ?? null, maxAge = patch.max_age ?? null, price = patch.price_cents ?? null;
        constraint(intOrNullIn(minAge, 0, 99), what, 'reg_categories_min_age_check');
        constraint(intOrNullIn(maxAge, 0, 99), what, 'reg_categories_max_age_check');
        constraint(intOrNullIn(price, 0, 10_000_000), what, 'reg_categories_price_cents_check');
        constraint(typeof patch.active === 'boolean', what, 'reg_categories_active_not_null');
        constraint(intIn(patch.sort_order, 0, 999), what, 'reg_categories_sort_order_check');
        constraint(minAge === null || maxAge === null || minAge <= maxAge, what, 'reg_categories_age_order');
        r.name = patch.name;
        r.min_age = minAge;
        r.max_age = maxAge;
        r.price_cents = price;
        r.active = patch.active;
        r.sort_order = patch.sort_order;
        r.updated_at = now.toISOString();
        return publicCategory(r);
      },
    },

    settings: {
      async get() {
        if (!settings) throw new NotSetUpError('reg_settings row missing');
        return copySettings(settings);
      },
      async update(patch, now) {
        if (!settings) throw new NotSetUpError('reg_settings row missing');
        const what = 'settings update';
        wellFormed(what, patch.bank_details, patch.omt_details, patch.whish_details, patch.contact_details);
        constraint(typeof patch.registration_open === 'boolean' && typeof patch.allow_multi_category === 'boolean', what,
          'reg_settings_not_null');
        const closingDate = patch.closing_date ?? null;
        constraint(closingDate === null || isDate(closingDate), what, 'reg_settings_closing_date');
        constraint(isDate(patch.reference_date), what, 'reg_settings_reference_date');
        constraint(CURRENCIES.includes(patch.currency), what, 'reg_settings_currency_check');
        constraint(charLen(patch.bank_details) >= 0 && charLen(patch.bank_details) <= 1000, what, 'reg_settings_bank_details_check');
        constraint(charLen(patch.omt_details) >= 0 && charLen(patch.omt_details) <= 1000, what, 'reg_settings_omt_details_check');
        constraint(charLen(patch.whish_details) >= 0 && charLen(patch.whish_details) <= 1000, what, 'reg_settings_whish_details_check');
        constraint(charLen(patch.contact_details) >= 0 && charLen(patch.contact_details) <= 300, what, 'reg_settings_contact_details_check');
        settings = {
          registration_open: patch.registration_open, closing_date: closingDate, reference_date: patch.reference_date,
          currency: patch.currency, allow_multi_category: patch.allow_multi_category, bank_details: patch.bank_details,
          omt_details: patch.omt_details, whish_details: patch.whish_details, contact_details: patch.contact_details,
          updated_at: now.toISOString(),
        };
        return copySettings(settings);
      },
    },

    students: {
      async list(filter) {
        const accountId = accountFilter(filter);
        return [...students.values()]
          .filter((s) => accountId === null || s.account_id === accountId)
          .sort((a, b) => time(a.created_at) - time(b.created_at) || byText(a.id, b.id))
          .map(copyStudent);
      },
      async byId(id) {
        const r = students.get(id);
        return r ? copyStudent(r) : null;
      },
      async insert(accountId, fields, now) {
        const what = 'student insert';
        foreignKey(accounts.has(accountId), what, 'reg_students_account_id_fkey');
        const at = now.toISOString();
        const row: Student = {
          id: randomUUID(), account_id: accountId, category_id: fields.category_id, first_name: fields.first_name,
          last_name: fields.last_name, date_of_birth: fields.date_of_birth, team_name: fields.team_name ?? null,
          parent_phone: fields.parent_phone ?? null, created_at: at, updated_at: at, sim_code: newSimCode(),
        };
        checkStudentRow(row, what);
        students.set(row.id, row);
        return copyStudent(row);
      },
      async update(id, fields, now) {
        const r = students.get(id);
        if (!r) return null;
        const next: Student = {
          id: r.id, account_id: r.account_id, category_id: fields.category_id, first_name: fields.first_name,
          last_name: fields.last_name, date_of_birth: fields.date_of_birth, team_name: fields.team_name ?? null,
          parent_phone: fields.parent_phone ?? null, created_at: r.created_at, updated_at: now.toISOString(), sim_code: r.sim_code,
        };
        checkStudentRow(next, 'student update');
        students.set(id, next);
        return copyStudent(next);
      },
      async remove(id) {
        for (const [key, u] of simUse) if (u.student_id === id) simUse.delete(key); // ON DELETE CASCADE
        return students.delete(id);
      },
      async bySimCode(code) {
        if (typeof code !== 'string' || !SIM_CODE_RE.test(code)) return null;
        for (const r of students.values()) {
          if (r.sim_code !== code) continue;
          const a = accounts.get(r.account_id);
          if (!a) return null;
          return { id: r.id, account_id: r.account_id, account: { status: a.status, status_changed_at: a.status_changed_at,
            created_at: a.created_at, sim_fee_stop_on: a.sim_fee_stop_on, sim_fee_waived: a.sim_fee_waived, sim_consent_at: a.sim_consent_at } };
        }
        return null;
      },
    },

    simUse: {
      async record(row) {
        const what = 'simulator use insert';
        const studentId = row.student_id ?? null;
        if (studentId === null && !classCodesOn) throw new Error(`${what}: null value in column "student_id" violates not-null constraint`);
        foreignKey(studentId === null || students.has(studentId), what, 'reg_sim_use_student_id_fkey');
        foreignKey(accounts.has(row.account_id), what, 'reg_sim_use_account_id_fkey');
        constraint(typeof row.game === 'string' && SIM_GAME_RE.test(row.game), what, 'reg_sim_use_game_check');
        constraint(isDate(row.used_on) && row.used_on >= '2026-12-01', what, 'reg_sim_use_used_on_check');
        // reg_sim_use_student_day, and reg_sim_use_once_a_day (NULLS NOT DISTINCT) for the rows of a class code
        const key = studentId === null ? `class|${row.account_id}|${row.game}|${row.used_on}` : `${studentId}|${row.game}|${row.used_on}`;
        if (!simUse.has(key)) simUse.set(key, { student_id: studentId, account_id: row.account_id, game: row.game, used_on: row.used_on });
      },
    },

    classCodes: {
      async list() {
        classCodesReady();
        return [...accounts.values()].filter((a) => a.sim_class_code !== null).sort((a, b) => byText(a.id, b.id))
          .map((a) => ({ account_id: a.id, code: a.sim_class_code as string }));
      },
      async get(accountId) {
        classCodesReady();
        return accounts.get(accountId)?.sim_class_code ?? null;
      },
      async setIfEmpty(accountId, code) {
        classCodesReady();
        const r = accounts.get(accountId);
        if (!r) return null;
        if (r.sim_class_code === null) setClassCode(r, code);
        return r.sim_class_code;
      },
      async replace(accountId, code) {
        classCodesReady();
        const r = accounts.get(accountId);
        if (!r) return null;
        setClassCode(r, code);
        return r.sim_class_code;
      },
      async owner(code) {
        classCodesReady();
        if (typeof code !== 'string' || !SIM_CODE_RE.test(code)) return null;
        for (const a of accounts.values()) {
          if (a.sim_class_code !== code) continue;
          return { account_id: a.id, account: { status: a.status, status_changed_at: a.status_changed_at, created_at: a.created_at,
            sim_fee_stop_on: a.sim_fee_stop_on, sim_fee_waived: a.sim_fee_waived, sim_consent_at: a.sim_consent_at } };
        }
        return null;
      },
    },

    payments: {
      async list(filter) {
        const accountId = accountFilter(filter);
        return [...payments.values()]
          .filter((p) => accountId === null || p.account_id === accountId)
          .sort((a, b) => time(b.created_at) - time(a.created_at) || byText(b.id, a.id))
          .map(publicPayment);
      },
      async byId(id) {
        const r = payments.get(id);
        return r ? { ...publicPayment(r), receipt_path: r.receipt_path } : null;
      },
      async insert(row, now) {
        const what = 'payment insert';
        wellFormed(what, row.reference);
        constraint(typeof row.id === 'string' && UUID_RE.test(row.id), what, 'reg_payments_id_uuid');
        foreignKey(accounts.has(row.account_id), what, 'reg_payments_account_id_fkey');
        constraint(PAYMENT_METHODS.includes(row.method), what, 'reg_payments_method_check');
        constraint(intIn(row.amount_cents, 1, 100_000_000), what, 'reg_payments_amount_cents_check');
        constraint(isDate(row.paid_on) && row.paid_on >= '2026-01-01', what, 'reg_payments_paid_on_check');
        constraint(charLen(row.reference) >= 0 && charLen(row.reference) <= 100, what, 'reg_payments_reference_check');
        constraint(typeof row.receipt_path === 'string' && RECEIPT_PATH_DB.test(row.receipt_path), what, 'reg_payments_receipt_path_check');
        constraint(RECEIPT_TYPES.includes(row.receipt_type), what, 'reg_payments_receipt_type_check');
        if (payments.has(row.id)) throw new DuplicateError(`${what}: duplicate key value violates unique constraint "reg_payments_pkey"`);
        for (const p of payments.values()) {
          if (p.receipt_path === row.receipt_path) throw new DuplicateError(`${what}: duplicate key value violates unique constraint "reg_payments_receipt_path_key"`);
        }
        const rec: PaymentRecord = {
          id: row.id, account_id: row.account_id, method: row.method, amount_cents: row.amount_cents, paid_on: row.paid_on,
          reference: row.reference, receipt_path: row.receipt_path, receipt_type: row.receipt_type, status: 'pending',
          review_note: null, reviewed_at: null, created_at: now.toISOString(),
        };
        payments.set(rec.id, rec);
        return publicPayment(rec);
      },
      async review(id, status, note, now) {
        const r = payments.get(id);
        if (!r) return null;
        constraint(status === 'verified' || status === 'rejected', 'payment review', 'reg_payments_status_check');
        const next: PaymentRecord = {
          id: r.id, account_id: r.account_id, method: r.method, amount_cents: r.amount_cents, paid_on: r.paid_on, reference: r.reference,
          receipt_path: r.receipt_path, receipt_type: r.receipt_type, status, review_note: note ?? null, reviewed_at: now.toISOString(),
          created_at: r.created_at,
        };
        checkPaymentReview(next, 'payment review');
        payments.set(id, next);
        return publicPayment(next);
      },
      async record(row: RecordedPayment, now) {
        const what = 'payment record';
        // Before supabase/payments-recorded.sql the receipt columns are NOT NULL (23502, which the Supabase store maps).
        if (!recordedOn) throw new NotSetUpError(`${what}: null value in column "receipt_path" violates not-null constraint`);
        wellFormed(what, row.reference);
        constraint(typeof row.id === 'string' && UUID_RE.test(row.id), what, 'reg_payments_id_uuid');
        foreignKey(accounts.has(row.account_id), what, 'reg_payments_account_id_fkey');
        constraint(PAYMENT_METHODS.includes(row.method), what, 'reg_payments_method_check');
        constraint(intIn(row.amount_cents, 1, 100_000_000), what, 'reg_payments_amount_cents_check');
        constraint(isDate(row.paid_on) && row.paid_on >= '2026-01-01', what, 'reg_payments_paid_on_check');
        constraint(charLen(row.reference) >= 0 && charLen(row.reference) <= 100, what, 'reg_payments_reference_check');
        if (payments.has(row.id)) throw new DuplicateError(`${what}: duplicate key value violates unique constraint "reg_payments_pkey"`);
        const at = now.toISOString();
        const rec: PaymentRecord = {
          id: row.id, account_id: row.account_id, method: row.method, amount_cents: row.amount_cents, paid_on: row.paid_on,
          reference: row.reference, receipt_path: null, receipt_type: null, status: 'verified', review_note: null, reviewed_at: at,
          created_at: at,
        };
        checkPaymentReview(rec, what);
        payments.set(rec.id, rec);
        return publicPayment(rec);
      },
      async removeRecorded(id) {
        const r = payments.get(id);
        if (!r || r.receipt_path !== null) return false;
        removedIds.add(id); // reg_removed_payments, before the row goes
        payments.delete(id);
        return true;
      },
      async removed(id) {
        if (!recordedOn) throw new NotSetUpError('payment removed: relation "public.reg_removed_payments" does not exist');
        return removedIds.has(id);
      },
      async removedAmong(ids) {
        if (!recordedOn) throw new NotSetUpError('payments removed: relation "public.reg_removed_payments" does not exist');
        return [...new Set(ids)].filter((id) => removedIds.has(id));
      },
    },

    receipts: {
      async put(path, bytes, type) {
        if (!RECEIPT_TYPES.includes(type)) throw new Error('receipt upload failed: mime type not supported');
        if (files.has(path)) throw new Error('receipt upload failed: The resource already exists');
        files.set(path, { bytes: Buffer.from(bytes), type });
      },
      async link(path, seconds) {
        if (!files.has(path)) throw new Error('receipt link failed: Object not found');
        const now = Date.now();
        for (const [t, l] of links) if (l.expires <= now) links.delete(t);
        const token = randomBytes(32).toString('base64url');
        links.set(token, { path, expires: now + seconds * 1000 });
        return `/api/registration/demo-receipt?token=${token}`;
      },
      async remove(paths) {
        for (const p of paths) files.delete(p);
      },
    },

    simUseRows() {
      return [...simUse.values()].map((u) => ({ student_id: u.student_id, account_id: u.account_id, game: u.game, used_on: u.used_on }));
    },

    openDemoReceipt(token, now) {
      const l = typeof token === 'string' ? links.get(token) : undefined;
      if (!l || now.getTime() >= l.expires) return null;
      const f = files.get(l.path);
      return f ? { bytes: Buffer.from(f.bytes), type: f.type } : null;
    },
  };
  return store;
}
