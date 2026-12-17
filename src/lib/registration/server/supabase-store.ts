import 'server-only';
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import type { Account, AccountStatus, Category, Currency, OrgType, Payment, PaymentMethod, PaymentStatus, ReceiptType, Settings,
  Student } from '../types';
import { SIM_CODE_RE, USERNAME_RE, UUID_RE } from '../validate';
import { DuplicateError, NotSetUpError } from './errors';
import { supabaseReceipts } from './receipts';
import type { AccountRecord, ClassCodeOwner, PaymentRecord, SessionKind, SessionWithAccount, SimCodeOwner, Store } from './store';

// Columns read. password_hash and receipt_path are selected only by accounts.byUsername and payments.byId.
// The simulator columns come from supabase/simulator-signup.sql: a portal deployed before it answers 503 (SQL first).
const ACCOUNT_COLUMNS = 'id, username, org_name, org_type, contact_name, phone, email, consent_at, status, status_changed_at, created_at, sim_fee_stop_on, sim_fee_waived, sim_consent_at';
const CATEGORY_COLUMNS = 'id, code, name, min_age, max_age, price_cents, active, sort_order';
const SETTINGS_COLUMNS = 'registration_open, closing_date, reference_date, currency, allow_multi_category, bank_details, omt_details, whish_details, contact_details, updated_at';
const STUDENT_COLUMNS = 'id, account_id, category_id, first_name, last_name, date_of_birth, team_name, parent_phone, created_at, updated_at, sim_code';
// The simulator check reads only these (design 3.2): never a name, never the code itself back.
const SIM_OWNER_COLUMNS = 'id, account_id, account:reg_accounts(status, status_changed_at, created_at, sim_fee_stop_on, sim_fee_waived, sim_consent_at)';
// The class code (supabase/simulator-class-code.sql) is read on its own, never with ACCOUNT_COLUMNS: before that file is
// run, only these calls fail (NotSetUpError), and the log-in, the dashboards and the check keep working.
const CLASS_OWNER_COLUMNS = 'id, status, status_changed_at, created_at, sim_fee_stop_on, sim_fee_waived, sim_consent_at';
const PAYMENT_COLUMNS = 'id, account_id, method, amount_cents, paid_on, reference, receipt_type, status, review_note, reviewed_at, created_at';
const SESSION_COLUMNS = `token_hash, kind, account_id, expires_at, account:reg_accounts(${ACCOUNT_COLUMNS})`;
const PAGE = 1000; // rows asked per request; the project's API "Max rows" setting may answer fewer

type Row = Record<string, unknown>;

/**
 * The one error mapping. It reads only the code and the message of a PostgREST error, never its details or hint
 * fields: for 23505 and 23514 those hold the whole failing row (a password hash, a child's name and date of birth).
 */
function check(error: Pick<PostgrestError, 'code' | 'message'> | null, what: string): void {
  if (!error) return;
  const code = error.code ?? '';
  if (code === '23505') throw new DuplicateError(`${what}: ${error.message}`);
  // A missing table, or a missing column (42703 on a read, PGRST204 on a write): the SQL file was not run (data review, finding 7).
  if (code === '42P01' || code === '42703' || code === 'PGRST205' || code === 'PGRST204') throw new NotSetUpError(`${what}: ${error.message}`);
  // Data exceptions (class 22) repeat the refused value in their message, so only the code is kept.
  if (code.startsWith('22')) throw new Error(`${what}: invalid value (${code})`);
  throw new Error(`${what}: ${error.message}`);
}

/**
 * Every page of a list, with the stable order the caller gives (data review, findings 4 and 5). Each request asks for 1000
 * rows and the exact count (the caller selects with `{ count: 'exact' }`); the next page starts after the rows actually
 * returned, because a project's API "Max rows" may answer fewer than 1000, and the list ends once the rows returned
 * reach the count, or on an empty page (without a count, which PostgREST always sends when asked, on a short page as
 * before). A row met twice (a new row moved the others down between two pages) is kept
 * once, by its id. Each page is still read on its own: a row deleted between two pages can move another one out of
 * sight until the next load (a snapshot needs keyset pages or a database function).
 */
async function selectAll(make: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: PostgrestError | null; count: number | null }>,
  what: string): Promise<Row[]> {
  const out: Row[] = [];
  const seen = new Set<string>();
  for (let from = 0; ; ) {
    const { data, error, count } = await make(from, from + PAGE - 1);
    check(error, what);
    const rows = (data ?? []) as Row[];
    for (const r of rows) {
      if (typeof r.id === 'string') {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
      }
      out.push(r);
    }
    from += rows.length;
    if (rows.length === 0 || (typeof count === 'number' ? from >= count : rows.length < PAGE)) return out;
  }
}

const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

/** students.list and payments.list: a filter's accountId must be a UUID; only list() with no argument lists every school. */
function accountFilter(filter: { accountId: string } | undefined): string | null {
  if (filter === undefined) return null;
  const id = filter !== null && typeof filter === 'object' ? (filter as { accountId?: unknown }).accountId : undefined;
  if (!isUuid(id)) throw new Error('accountId must be a UUID');
  return id;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : String(v ?? ''));
const textOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : text(v));
const intOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

// Rows are rebuilt field by field, so a column added later never reaches the browser by accident.
function toAccount(r: Row): Account {
  return {
    id: text(r.id), username: text(r.username), org_name: text(r.org_name), org_type: text(r.org_type) as OrgType,
    contact_name: text(r.contact_name), phone: text(r.phone), email: text(r.email), consent_at: text(r.consent_at),
    status: text(r.status) as AccountStatus, status_changed_at: textOrNull(r.status_changed_at), created_at: text(r.created_at),
    sim_fee_stop_on: textOrNull(r.sim_fee_stop_on), sim_fee_waived: r.sim_fee_waived === true, sim_consent_at: textOrNull(r.sim_consent_at),
  };
}
function toCategory(r: Row): Category {
  return {
    id: text(r.id), code: text(r.code), name: text(r.name), min_age: intOrNull(r.min_age), max_age: intOrNull(r.max_age),
    price_cents: intOrNull(r.price_cents), active: r.active === true, sort_order: Number(r.sort_order),
  };
}
function toSettings(r: Row): Settings {
  return {
    registration_open: r.registration_open === true, closing_date: textOrNull(r.closing_date), reference_date: text(r.reference_date),
    currency: text(r.currency) as Currency, allow_multi_category: r.allow_multi_category === true, bank_details: text(r.bank_details),
    omt_details: text(r.omt_details), whish_details: text(r.whish_details), contact_details: text(r.contact_details),
    updated_at: text(r.updated_at),
  };
}
function toStudent(r: Row): Student {
  return {
    id: text(r.id), account_id: text(r.account_id), category_id: text(r.category_id), first_name: text(r.first_name),
    last_name: text(r.last_name), date_of_birth: text(r.date_of_birth), team_name: textOrNull(r.team_name),
    parent_phone: textOrNull(r.parent_phone), created_at: text(r.created_at), updated_at: text(r.updated_at), sim_code: text(r.sim_code),
  };
}
/** The account fields the simulator check needs, field by field (never a name). */
function simAccount(a: Row): SimCodeOwner['account'] {
  return {
    status: text(a.status) as AccountStatus, status_changed_at: textOrNull(a.status_changed_at), created_at: text(a.created_at),
    sim_fee_stop_on: textOrNull(a.sim_fee_stop_on), sim_fee_waived: a.sim_fee_waived === true, sim_consent_at: textOrNull(a.sim_consent_at),
  };
}
function toPayment(r: Row): Payment {
  return {
    id: text(r.id), account_id: text(r.account_id), method: text(r.method) as PaymentMethod, amount_cents: Number(r.amount_cents),
    paid_on: text(r.paid_on), reference: text(r.reference),
    receipt_type: r.receipt_type === null || r.receipt_type === undefined ? null : text(r.receipt_type) as ReceiptType, // null: recorded
    status: text(r.status) as PaymentStatus, review_note: textOrNull(r.review_note), reviewed_at: textOrNull(r.reviewed_at),
    created_at: text(r.created_at),
  };
}

/** The store on Supabase, through the service-role client. Writes name their columns (D17); filters are typed builders only. */
export function supabaseStore(db: SupabaseClient): Store {
  async function classCodeOf(accountId: string): Promise<string | null> {
    if (!isUuid(accountId)) return null;
    const { data, error } = await db.from('reg_accounts').select('sim_class_code').eq('id', accountId).maybeSingle();
    check(error, 'class code lookup');
    return data ? textOrNull((data as Row).sim_class_code) : null;
  }

  return {
    accounts: {
      async insert(row, now) {
        const at = now.toISOString();
        const { data, error } = await db.from('reg_accounts').insert({
          username: row.username, password_hash: row.password_hash, org_name: row.org_name, org_type: row.org_type,
          contact_name: row.contact_name, phone: row.phone, email: row.email, consent_at: row.consent_at,
          sim_consent_at: row.consent_at, created_at: at, updated_at: at,
        }).select(ACCOUNT_COLUMNS).single();
        check(error, 'account insert');
        return toAccount(data as Row);
      },
      async byId(id) {
        if (!isUuid(id)) return null;
        const { data, error } = await db.from('reg_accounts').select(ACCOUNT_COLUMNS).eq('id', id).maybeSingle();
        check(error, 'account lookup');
        return data ? toAccount(data as Row) : null;
      },
      async byUsername(username) {
        if (typeof username !== 'string' || !USERNAME_RE.test(username)) return null;
        const { data, error } = await db.from('reg_accounts').select(`${ACCOUNT_COLUMNS}, password_hash`)
          .eq('username', username).maybeSingle();
        check(error, 'account lookup');
        if (!data) return null;
        const record: AccountRecord = { ...toAccount(data as Row), password_hash: text((data as Row).password_hash) };
        return record;
      },
      async list() {
        const rows = await selectAll((from, to) => db.from('reg_accounts').select(ACCOUNT_COLUMNS, { count: 'exact' })
          .order('org_name').order('id').range(from, to), 'account list');
        return rows.map(toAccount);
      },
      async setStatus(id, status, now) {
        if (!isUuid(id)) return null;
        const at = now.toISOString();
        const { data, error } = await db.from('reg_accounts').update({ status, status_changed_at: at, updated_at: at })
          .eq('id', id).select(ACCOUNT_COLUMNS).maybeSingle();
        check(error, 'account status');
        return data ? toAccount(data as Row) : null;
      },
      async setPasswordHash(id, passwordHash, now) {
        if (!isUuid(id)) return false;
        const { data, error } = await db.from('reg_accounts').update({ password_hash: passwordHash, updated_at: now.toISOString() })
          .eq('id', id).select('id');
        check(error, 'account password');
        return (data ?? []).length === 1;
      },
      async startSimFee(id, stopOn) {
        if (!isUuid(id)) return null;
        const { data, error } = await db.from('reg_accounts').update({ sim_fee_stop_on: stopOn })
          .eq('id', id).is('sim_fee_stop_on', null).select(ACCOUNT_COLUMNS).maybeSingle();
        check(error, 'account simulator fee');
        return data ? toAccount(data as Row) : null;
      },
    },

    sessions: {
      async insert(row) {
        const { error } = await db.from('reg_sessions').insert({
          token_hash: row.token_hash, kind: row.kind, account_id: row.account_id ?? null, expires_at: row.expires_at,
          created_at: new Date().toISOString(),
        });
        check(error, 'session insert');
      },
      async find(tokenHash, kind, now) {
        const { data, error } = await db.from('reg_sessions').select(SESSION_COLUMNS)
          .eq('token_hash', tokenHash).eq('kind', kind).gt('expires_at', now.toISOString()).maybeSingle();
        check(error, 'session lookup');
        if (!data) return null;
        const r = data as Row;
        const account = r.account !== null && typeof r.account === 'object' ? toAccount(r.account as Row) : null;
        const found: SessionWithAccount = {
          token_hash: text(r.token_hash), kind: text(r.kind) as SessionKind, account_id: textOrNull(r.account_id),
          expires_at: text(r.expires_at), account,
        };
        return found;
      },
      async remove(tokenHash) {
        const { error } = await db.from('reg_sessions').delete().eq('token_hash', tokenHash);
        check(error, 'session delete');
      },
      async removeForAccount(accountId) {
        if (!isUuid(accountId)) return;
        const { error } = await db.from('reg_sessions').delete().eq('account_id', accountId);
        check(error, 'session delete');
      },
      async purgeExpired(now) {
        const { error } = await db.from('reg_sessions').delete().lt('expires_at', now.toISOString());
        check(error, 'session purge');
      },
    },

    attempts: {
      async record(rows) {
        if (rows.length === 0) return [];
        const { data, error } = await db.from('reg_login_attempts')
          .insert(rows.map((r) => ({ scope: r.scope, key_hash: r.key_hash }))).select('id');
        check(error, 'attempt insert');
        return ((data ?? []) as Row[]).map((r) => text(r.id));
      },
      async since(keyHashes, from) {
        if (keyHashes.length === 0) return [];
        const rows = await selectAll((start, end) => db.from('reg_login_attempts').select('key_hash, created_at', { count: 'exact' })
          .in('key_hash', keyHashes).gte('created_at', from.toISOString()).order('created_at').order('id').range(start, end),
        'attempt count');
        return rows.map((r) => ({ key_hash: text(r.key_hash), created_at: text(r.created_at) }));
      },
      async remove(ids) {
        if (ids.length === 0) return;
        const { error } = await db.from('reg_login_attempts').delete().in('id', ids);
        check(error, 'attempt delete');
      },
      async clearKey(keyHash) {
        const { error } = await db.from('reg_login_attempts').delete().eq('key_hash', keyHash);
        check(error, 'attempt clear');
      },
      async purge(before) {
        const { error } = await db.from('reg_login_attempts').delete().lt('created_at', before.toISOString());
        check(error, 'attempt purge');
      },
    },

    categories: {
      async list() {
        const rows = await selectAll((from, to) => db.from('reg_categories').select(CATEGORY_COLUMNS, { count: 'exact' })
          .order('sort_order').order('name').order('id').range(from, to), 'category list');
        return rows.map(toCategory);
      },
      async update(id, patch, now) {
        if (!isUuid(id)) return null;
        const { data, error } = await db.from('reg_categories').update({
          name: patch.name, min_age: patch.min_age ?? null, max_age: patch.max_age ?? null, price_cents: patch.price_cents ?? null,
          active: patch.active, sort_order: patch.sort_order, updated_at: now.toISOString(),
        }).eq('id', id).select(CATEGORY_COLUMNS).maybeSingle();
        check(error, 'category update');
        return data ? toCategory(data as Row) : null;
      },
    },

    settings: {
      async get() {
        const { data, error } = await db.from('reg_settings').select(SETTINGS_COLUMNS).eq('id', 1).maybeSingle();
        check(error, 'settings lookup');
        if (!data) throw new NotSetUpError('reg_settings row missing');
        return toSettings(data as Row);
      },
      async update(patch, now) {
        const { data, error } = await db.from('reg_settings').update({
          registration_open: patch.registration_open, closing_date: patch.closing_date ?? null, reference_date: patch.reference_date,
          currency: patch.currency, allow_multi_category: patch.allow_multi_category, bank_details: patch.bank_details,
          omt_details: patch.omt_details, whish_details: patch.whish_details, contact_details: patch.contact_details,
          updated_at: now.toISOString(),
        }).eq('id', 1).select(SETTINGS_COLUMNS).maybeSingle();
        check(error, 'settings update');
        if (!data) throw new NotSetUpError('reg_settings row missing');
        return toSettings(data as Row);
      },
    },

    students: {
      async list(filter) {
        const accountId = accountFilter(filter);
        const rows = await selectAll((from, to) => {
          const q = db.from('reg_students').select(STUDENT_COLUMNS, { count: 'exact' });
          return (accountId === null ? q : q.eq('account_id', accountId)).order('created_at').order('id').range(from, to);
        }, 'student list');
        return rows.map(toStudent);
      },
      async byId(id) {
        if (!isUuid(id)) return null;
        const { data, error } = await db.from('reg_students').select(STUDENT_COLUMNS).eq('id', id).maybeSingle();
        check(error, 'student lookup');
        return data ? toStudent(data as Row) : null;
      },
      async insert(accountId, fields, now) {
        const at = now.toISOString();
        const { data, error } = await db.from('reg_students').insert({
          account_id: accountId, category_id: fields.category_id, first_name: fields.first_name, last_name: fields.last_name,
          date_of_birth: fields.date_of_birth, team_name: fields.team_name ?? null, parent_phone: fields.parent_phone ?? null,
          created_at: at, updated_at: at,
        }).select(STUDENT_COLUMNS).single();
        check(error, 'student insert');
        return toStudent(data as Row);
      },
      async update(id, fields, now) {
        if (!isUuid(id)) return null;
        const { data, error } = await db.from('reg_students').update({
          category_id: fields.category_id, first_name: fields.first_name, last_name: fields.last_name,
          date_of_birth: fields.date_of_birth, team_name: fields.team_name ?? null, parent_phone: fields.parent_phone ?? null,
          updated_at: now.toISOString(),
        }).eq('id', id).select(STUDENT_COLUMNS).maybeSingle();
        check(error, 'student update');
        return data ? toStudent(data as Row) : null;
      },
      async remove(id) {
        if (!isUuid(id)) return false;
        const { data, error } = await db.from('reg_students').delete().eq('id', id).select('id');
        check(error, 'student delete');
        return (data ?? []).length === 1;
      },
      async bySimCode(code) {
        if (typeof code !== 'string' || !SIM_CODE_RE.test(code)) return null;
        const { data, error } = await db.from('reg_students').select(SIM_OWNER_COLUMNS).eq('sim_code', code).maybeSingle();
        check(error, 'simulator code lookup');
        if (!data) return null;
        const r = data as Row;
        const a = r.account !== null && typeof r.account === 'object' ? (r.account as Row) : null;
        if (!a) return null;
        const owner: SimCodeOwner = { id: text(r.id), account_id: text(r.account_id), account: simAccount(a) };
        return owner;
      },
    },

    simUse: {
      async record(row) {
        if (row.student_id === null) {
          // A class row: the unique index reg_sim_use_once_a_day (NULLS NOT DISTINCT) is the arbiter, so a row already
          // there for the account, game and day is skipped by ON CONFLICT DO NOTHING (no ERROR in the database log).
          const { error } = await db.from('reg_sim_use').upsert(
            { student_id: null, account_id: row.account_id, game: row.game, used_on: row.used_on },
            { onConflict: 'student_id,account_id,game,used_on', ignoreDuplicates: true },
          );
          check(error, 'simulator use insert');
          return;
        }
        const { error } = await db.from('reg_sim_use').upsert(
          { student_id: row.student_id, account_id: row.account_id, game: row.game, used_on: row.used_on },
          { onConflict: 'student_id,game,used_on', ignoreDuplicates: true },
        );
        check(error, 'simulator use insert');
      },
    },

    classCodes: {
      async list() {
        const rows = await selectAll((from, to) => db.from('reg_accounts').select('id, sim_class_code', { count: 'exact' })
          .not('sim_class_code', 'is', null).order('id').range(from, to), 'class code list');
        return rows.map((r) => ({ account_id: text(r.id), code: text(r.sim_class_code) }));
      },
      get: classCodeOf,
      async setIfEmpty(accountId, code) {
        if (!isUuid(accountId)) return null;
        const { data, error } = await db.from('reg_accounts').update({ sim_class_code: code })
          .eq('id', accountId).is('sim_class_code', null).select('sim_class_code').maybeSingle();
        check(error, 'class code');
        if (data) return textOrNull((data as Row).sim_class_code);
        return classCodeOf(accountId); // a code was there already (or no such account: null)
      },
      async replace(accountId, code) {
        if (!isUuid(accountId)) return null;
        const { data, error } = await db.from('reg_accounts').update({ sim_class_code: code })
          .eq('id', accountId).select('sim_class_code').maybeSingle();
        check(error, 'class code');
        return data ? textOrNull((data as Row).sim_class_code) : null;
      },
      async owner(code) {
        if (typeof code !== 'string' || !SIM_CODE_RE.test(code)) return null;
        const { data, error } = await db.from('reg_accounts').select(CLASS_OWNER_COLUMNS).eq('sim_class_code', code).maybeSingle();
        check(error, 'class code lookup');
        if (!data) return null;
        const owner: ClassCodeOwner = { account_id: text((data as Row).id), account: simAccount(data as Row) };
        return owner;
      },
    },

    payments: {
      async list(filter) {
        const accountId = accountFilter(filter);
        const rows = await selectAll((from, to) => {
          const q = db.from('reg_payments').select(PAYMENT_COLUMNS, { count: 'exact' });
          return (accountId === null ? q : q.eq('account_id', accountId))
            .order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, to);
        }, 'payment list');
        return rows.map(toPayment);
      },
      async byId(id) {
        if (!isUuid(id)) return null;
        const { data, error } = await db.from('reg_payments').select(`${PAYMENT_COLUMNS}, receipt_path`).eq('id', id).maybeSingle();
        check(error, 'payment lookup');
        if (!data) return null;
        const record: PaymentRecord = { ...toPayment(data as Row), receipt_path: textOrNull((data as Row).receipt_path) };
        return record;
      },
      async insert(row, now) {
        const { data, error } = await db.from('reg_payments').insert({
          id: row.id, account_id: row.account_id, method: row.method, amount_cents: row.amount_cents, paid_on: row.paid_on,
          reference: row.reference, receipt_path: row.receipt_path, receipt_type: row.receipt_type, created_at: now.toISOString(),
        }).select(PAYMENT_COLUMNS).single();
        check(error, 'payment insert');
        return toPayment(data as Row);
      },
      async review(id, status, note, now) {
        if (!isUuid(id)) return null;
        const { data, error } = await db.from('reg_payments').update({ status, review_note: note ?? null, reviewed_at: now.toISOString() })
          .eq('id', id).select(PAYMENT_COLUMNS).maybeSingle();
        check(error, 'payment review');
        return data ? toPayment(data as Row) : null;
      },
      async record(row, now) {
        const at = now.toISOString();
        const { data, error } = await db.from('reg_payments').insert({
          id: row.id, account_id: row.account_id, method: row.method, amount_cents: row.amount_cents, paid_on: row.paid_on,
          reference: row.reference, receipt_path: null, receipt_type: null, status: 'verified', reviewed_at: at, created_at: at,
        }).select(PAYMENT_COLUMNS).single();
        // Before supabase/payments-recorded.sql the receipt columns are NOT NULL: the file was not run.
        if (error?.code === '23502') throw new NotSetUpError(`payment record: ${error.message}`);
        check(error, 'payment record');
        return toPayment(data as Row);
      },
      async removeRecorded(id) {
        if (!isUuid(id)) return false;
        const { data: found, error: findError } = await db.from('reg_payments').select('id').eq('id', id).is('receipt_path', null)
          .maybeSingle();
        check(findError, 'payment remove');
        if (!found) return false;
        // Its id is kept first: a press of the record window that reaches the database after the row is deleted finds it
        // (route 28 looks again after its insert), so the payment never comes back. Kept already: a removal tried before.
        const { error: keepError } = await db.from('reg_removed_payments').insert({ id });
        if (keepError?.code !== '23505') check(keepError, 'payment remove');
        const { data, error } = await db.from('reg_payments').delete().eq('id', id).is('receipt_path', null).select('id');
        check(error, 'payment remove');
        return (data ?? []).length > 0;
      },
      async removed(id) {
        if (!isUuid(id)) return false;
        const { data, error } = await db.from('reg_removed_payments').select('id').eq('id', id).maybeSingle();
        check(error, 'payment removed');
        return data !== null;
      },
      async removedAmong(ids) {
        const wanted = [...new Set(ids.filter(isUuid))];
        const out: string[] = [];
        for (let i = 0; i < wanted.length; i += 100) { // 100 ids per read, so that the address stays short
          const { data, error } = await db.from('reg_removed_payments').select('id').in('id', wanted.slice(i, i + 100));
          check(error, 'payments removed');
          for (const r of (data ?? []) as Row[]) out.push(text(r.id));
        }
        return out;
      },
    },

    receipts: supabaseReceipts(db),
  };
}
