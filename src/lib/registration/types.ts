// Shared by the server and the browser. No imports.
export type OrgType = 'school' | 'club';
export type AccountStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type PaymentMethod = 'bank_transfer' | 'omt' | 'whish' | 'cash' | 'other';
export type PaymentStatus = 'pending' | 'verified' | 'rejected';
export type ReceiptType = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
export type Currency = 'USD' | 'EUR';

export const ORG_TYPE_LABELS: Record<OrgType, string> = { school: 'School', club: 'Club' };
export const ACCOUNT_STATUS_LABELS: Record<AccountStatus, string> = {
  pending: 'Pending', approved: 'Approved', rejected: 'Rejected', suspended: 'Suspended',
};
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending: 'Not verified yet', verified: 'Verified', rejected: 'Rejected',
};
export const PAYMENT_METHODS: readonly PaymentMethod[] = ['bank_transfer', 'omt', 'whish', 'cash', 'other'];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: 'Bank transfer', omt: 'OMT', whish: 'Whish Money', cash: 'Cash', other: 'Other',
};
export const CURRENCIES: readonly Currency[] = ['USD', 'EUR'];
export const RECEIPT_TYPES: readonly ReceiptType[] = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
export const RECEIPT_MAX_BYTES = 4 * 1024 * 1024;                     // 4194304
export const RECEIPT_REQUEST_MAX_BYTES = RECEIPT_MAX_BYTES + 64 * 1024; // 4259840, below Vercel's 4.5 MB
export const SIM_FEE_CENTS = 2000;                                    // the simulator fee of a school or club (USD 20.00)

export interface Account {
  id: string; username: string; org_name: string; org_type: OrgType; contact_name: string;
  phone: string; email: string; consent_at: string; status: AccountStatus;
  status_changed_at: string | null; created_at: string;
  sim_fee_stop_on: string | null;  // first Beirut day without simulator codes if the fee is unpaid; null until approval
  sim_fee_waived: boolean;          // no simulator fee (the organiser's account for students without a club)
  sim_consent_at: string | null;    // when the school or club agreed to the simulator use record; null = nothing recorded
}
export interface Category {
  id: string; code: string; name: string; min_age: number | null; max_age: number | null;
  price_cents: number | null; active: boolean; sort_order: number;
}
export interface Settings {
  registration_open: boolean; closing_date: string | null; reference_date: string; currency: Currency;
  allow_multi_category: boolean; bank_details: string; omt_details: string; whish_details: string;
  contact_details: string; updated_at: string;
}
export interface Student {
  id: string; account_id: string; category_id: string; first_name: string; last_name: string;
  date_of_birth: string; team_name: string | null; parent_phone: string | null; created_at: string; updated_at: string;
  sim_code: string;                 // the simulator code: 8 characters, made by the database, shown as FIRE-XXXX-XXXX
}
export interface Payment {
  id: string; account_id: string; method: PaymentMethod; amount_cents: number; paid_on: string; reference: string;
  receipt_type: ReceiptType | null;  // null: recorded by the organiser (paid outside the portal), no receipt, always verified
  status: PaymentStatus; review_note: string | null; reviewed_at: string | null; created_at: string;
}
export type StudentFields = Pick<Student, 'category_id' | 'first_name' | 'last_name' | 'date_of_birth' | 'team_name' | 'parent_phone'>;
export type CategoryPatch = Pick<Category, 'name' | 'min_age' | 'max_age' | 'price_cents' | 'active' | 'sort_order'>;
export type SettingsPatch = Omit<Settings, 'updated_at'>;

export interface FeeLine { category_id: string; label: string; students: number; price_cents: number | null; amount_cents: number | null }
export interface Statement {
  lines: FeeLine[]; students: number; due_cents: number; unpriced_students: number; unpriced_categories: number;
  access_cents: number;  // in due_cents: the rest of the simulator fee when the priced fees are under it (logic.ts computeStatement)
  verified_cents: number; pending_cents: number; rejected_cents: number; balance_cents: number; // balance = due − verified; < 0 means overpaid
}
export interface WindowState { open: boolean; reason: 'open' | 'closed' | 'past_closing_date'; closing_date: string | null; today: string }

export interface SchoolDashboard {
  account: Account; window: WindowState;
  settings: Settings;                                                // bank, OMT and Whish details are '' unless approved
  categories: Category[];                                            // for every status
  students: Student[]; payments: Payment[];                          // [] unless approved
  statement: Statement | null;                                       // null unless approved
  class_code: string | null;                                         // the class code; null unless approved (or before simulator-class-code.sql)
}
export interface AdminSchoolRow { account: Account; statement: Statement }
export interface AdminCategoryRow { category: Category; label: string; students: number; schools: number; amount_cents: number | null }
export interface AdminOverview {
  settings: Settings; window: WindowState; categories: Category[]; accounts: Account[]; students: Student[]; payments: Payment[];
  schools: AdminSchoolRow[]; byCategory: AdminCategoryRow[];
  totals: Statement & { approved_accounts: number; pending_accounts: number };
  class_codes: Record<string, string> | null;                        // account id → class code; null before simulator-class-code.sql
}
export interface PublicInfo { contact_details: string }

// Request bodies (JSON). Payments use multipart fields: method, amount, paid_on, reference, receipt (File).
export interface SignupInput {
  org_name: string; org_type: OrgType; contact_name: string; phone: string; email: string; username: string; password: string;
  consent: boolean; website?: string;                                // website: hidden honeypot, must be empty
}
export interface LoginInput { username: string; password: string }
export interface PasswordChangeInput { current_password: string; new_password: string }
export interface StudentInput { first_name: string; last_name: string; date_of_birth: string; category_id: string; team_name: string; parent_phone: string }
export interface AdminStudentInput extends StudentInput { account_id: string }
export interface CategoryInput { name: string; min_age: number | null; max_age: number | null; price: string; active: boolean; sort_order: number }
export interface SettingsInput {
  registration_open: boolean; closing_date: string; reference_date: string; currency: string; allow_multi_category: boolean;
  bank_details: string; omt_details: string; whish_details: string; contact_details: string;
}
export interface AdminConfirm { admin_password: string }             // routes 15 and 18 (D16)
export interface AccountStatusInput { status: 'approved' | 'rejected' | 'suspended' }
export interface ReviewInput { status: 'verified' | 'rejected'; note: string }
/** A payment the organiser records for a school or club that paid outside the portal (route 28): no receipt. */
export interface RecordPaymentInput { account_id: string; method: string; amount: string; paid_on: string; reference: string }
export interface ApiError { error: string; field?: string }
