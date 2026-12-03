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
export type NewAccount = Omit<AccountRecord, 'id' | 'status' | 'status_changed_at' | 'created_at'>;
export interface SessionRow { token_hash: string; kind: SessionKind; account_id: string | null; expires_at: string }
export interface SessionWithAccount extends SessionRow { account: Account | null }
export interface PaymentRecord extends Payment { receipt_path: string }
export type NewPayment = Pick<PaymentRecord, 'id' | 'account_id' | 'method' | 'amount_cents' | 'paid_on' | 'reference' | 'receipt_path' | 'receipt_type'>;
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
    insert(accountId: string, fields: StudentFields, now: Date): Promise<Student>;   // DuplicateError
    update(id: string, fields: StudentFields, now: Date): Promise<Student | null>;  // DuplicateError; never changes account_id
    remove(id: string): Promise<boolean>;
  };
  payments: {
    list(filter?: { accountId: string }): Promise<Payment[]>;          // newest first; never receipt_path; filter as in students.list
    byId(id: string): Promise<PaymentRecord | null>;                    // WITH receipt_path
    insert(row: NewPayment, now: Date): Promise<Payment>;               // always 'pending'
    review(id: string, status: Exclude<PaymentStatus, 'pending'>, note: string | null, now: Date): Promise<Payment | null>;
  };
  receipts: ReceiptStore;
}
