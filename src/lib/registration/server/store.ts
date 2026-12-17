import 'server-only';
import type { Account, AccountStatus, Category, CategoryPatch, Payment, PaymentStatus, ReceiptType, Settings,
  SettingsPatch, Student, StudentFields } from '../types';
export { DuplicateError, NotSetUpError } from './errors';

export type SessionKind = 'school' | 'admin';
export type AttemptScope = 'account' | 'ip' | 'admin_ip' | 'signup_ip' | 'signup_all';
export interface AttemptStore {                                         // as verified
  record(rows: { scope: AttemptScope; key_hash: string }[]): Promise<string[]>;
  since(keyHashes: string[], from: Date): Promise<{ key_hash: string; created_at: string }[]>;
  remove(ids: string[]): Promise<void>;
  clearKey(keyHash: string): Promise<void>;
  purge(before: Date): Promise<void>;
}
export interface AccountRecord extends Account { password_hash: string }
/** sim_consent_at is not given: the store writes consent_at there (the sign-up text names the simulator use, design 5.4). */
export type NewAccount = Omit<AccountRecord, 'id' | 'status' | 'status_changed_at' | 'created_at' | 'sim_fee_stop_on' | 'sim_fee_waived'
  | 'sim_consent_at'>;
export interface SessionRow { token_hash: string; kind: SessionKind; account_id: string | null; expires_at: string }
export interface SessionWithAccount extends SessionRow { account: Account | null }
/** receipt_path null: a payment recorded by the organiser (paid outside the portal, supabase/payments-recorded.sql). */
export interface PaymentRecord extends Payment { receipt_path: string | null }
/** The student row of a simulator code and the account fields the check needs (design 3.2, students.bySimCode). */
export interface SimCodeOwner {
  id: string; account_id: string;
  account: Pick<Account, 'status' | 'status_changed_at' | 'created_at' | 'sim_fee_stop_on' | 'sim_fee_waived' | 'sim_consent_at'>;
}
/** The account of a class code and the account fields the check needs (supabase/simulator-class-code.sql). */
export interface ClassCodeOwner { account_id: string; account: SimCodeOwner['account'] }
/**
 * One day of use of one simulator by one student row (reg_sim_use): no time, no score, no device. A row of a class code
 * has no student (student_id null): one per account, simulator and day.
 */
export interface SimUseRow { student_id: string | null; account_id: string; game: string; used_on: string }
export type NewPayment = Pick<PaymentRecord, 'id' | 'account_id' | 'method' | 'amount_cents' | 'paid_on' | 'reference'> & {
  receipt_path: string; receipt_type: ReceiptType;
};
/** A payment the organiser records for a school or club that paid outside the portal: no receipt, verified at once. */
export type RecordedPayment = Pick<Payment, 'id' | 'account_id' | 'method' | 'amount_cents' | 'paid_on' | 'reference'>;
export interface ReceiptStore {
  put(path: string, bytes: Buffer, type: ReceiptType): Promise<void>;
  link(path: string, seconds: number): Promise<string>; // absolute signed https URL, or (memory) '/api/registration/demo-receipt?token=…'
  remove(paths: string[]): Promise<void>;
}
export interface Store {
  accounts: {
    insert(row: NewAccount, now: Date): Promise<Account>;            // DuplicateError if the username exists; always 'pending'
    byId(id: string): Promise<Account | null>;                          // never the hash
    byUsername(username: string): Promise<AccountRecord | null>;        // WITH the hash: sign-up, log-in and password change only
    list(): Promise<Account[]>;                                         // org_name order
    setStatus(id: string, status: Exclude<AccountStatus, 'pending'>, now: Date): Promise<Account | null>;
    setPasswordHash(id: string, passwordHash: string, now: Date): Promise<boolean>;
    startSimFee(id: string, stopOn: string): Promise<Account | null>;  // writes the date only when it is empty; else null
  };
  sessions: {
    insert(row: SessionRow): Promise<void>;
    find(tokenHash: string, kind: SessionKind, now: Date): Promise<SessionWithAccount | null>; // unexpired, same kind
    remove(tokenHash: string): Promise<void>;
    removeForAccount(accountId: string): Promise<void>;
    purgeExpired(now: Date): Promise<void>;
  };
  attempts: AttemptStore;                                               // record, since, remove, clearKey, purge (verified)
  categories: {
    list(): Promise<Category[]>;                                        // sort_order, name
    update(id: string, patch: CategoryPatch, now: Date): Promise<Category | null>;
  };
  settings: {
    get(): Promise<Settings>;                                           // NotSetUpError if the row is missing
    update(patch: SettingsPatch, now: Date): Promise<Settings>;
  };
  students: {
    list(filter?: { accountId: string }): Promise<Student[]>;           // created_at, id; a filter's accountId must be a UUID, else it throws
    byId(id: string): Promise<Student | null>;
    insert(accountId: string, fields: StudentFields, now: Date): Promise<Student>;   // DuplicateError (a code clash names reg_students_sim_code)
    update(id: string, fields: StudentFields, now: Date): Promise<Student | null>;  // DuplicateError; never changes account_id
    remove(id: string): Promise<boolean>;                              // its use rows go with it
    bySimCode(code: string): Promise<SimCodeOwner | null>;             // null for an unknown code or one of the wrong form
  };
  simUse: {
    record(row: SimUseRow): Promise<void>;                              // the same student (or class), game and day twice: one row
  };
  // The class code of a school or club (reg_accounts.sim_class_code), never read with the account columns: a database
  // where supabase/simulator-class-code.sql was not run answers NotSetUpError here, and nowhere else.
  classCodes: {
    list(): Promise<{ account_id: string; code: string }[]>;            // the accounts that have one
    get(accountId: string): Promise<string | null>;                     // null: none yet, or no such account
    setIfEmpty(accountId: string, code: string): Promise<string | null>; // writes only an empty code; the code it has now (null: no account)
    replace(accountId: string, code: string): Promise<string | null>;   // null: no such account
    owner(code: string): Promise<ClassCodeOwner | null>;               // null for an unknown code or one of the wrong form
  };                                                                    // a clash (another account's or a student's code): DuplicateError naming reg_accounts_sim_class_code
  payments: {
    list(filter?: { accountId: string }): Promise<Payment[]>;          // newest first; never receipt_path; filter as in students.list
    byId(id: string): Promise<PaymentRecord | null>;                    // WITH receipt_path
    insert(row: NewPayment, now: Date): Promise<Payment>;               // always 'pending'
    review(id: string, status: Exclude<PaymentStatus, 'pending'>, note: string | null, now: Date): Promise<Payment | null>;
    // Recorded by the organiser (supabase/payments-recorded.sql): no receipt, 'verified' with reviewed_at = now, no note.
    // Before that file, NotSetUpError (the receipt columns are NOT NULL, and reg_removed_payments is missing).
    // removeRecorded deletes only a payment without a receipt (false when there is none with this id), after keeping its
    // id in reg_removed_payments; removed says whether a payment with this id was removed, so that it is never recorded
    // again; removedAmong gives the ids of a list that were removed (a payment that came back is removed again, views.ts).
    record(row: RecordedPayment, now: Date): Promise<Payment>;
    removeRecorded(id: string): Promise<boolean>;
    removed(id: string): Promise<boolean>;
    removedAmong(ids: string[]): Promise<string[]>;
  };
  receipts: ReceiptStore;
}
