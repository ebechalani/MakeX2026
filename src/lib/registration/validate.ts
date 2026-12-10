// Input rules (design 3.6). The server is authoritative; the browser runs the same functions before sending.
// Every validator returns a NEW object built field by field: never the input, a spread of it or Object.assign (D17).
// Pure and browser-safe: imports types, format, logic and common-passwords only.
import { COMMON_PASSWORDS } from './common-passwords';
import { formatDate } from './format';
import { isIsoDate, toAsciiDigits } from './logic';
import { CURRENCIES, PAYMENT_METHODS } from './types';
import type { CategoryPatch, LoginInput, OrgType, PaymentMethod, SettingsPatch, SignupInput, StudentFields } from './types';

export type Check<T> = { ok: true; value: T } | { ok: false; field: string; error: string };

export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
/** A simulator code as stored and sent between the two sites: 8 of 31 characters (no 0 O 1 I L), no FIRE, no dash. */
export const SIM_CODE_RE = /^[2-9A-HJKMNP-Z]{8}$/;
/** The name of a simulator in a check and in a use row (`fire-chief`); the portal keeps no list. */
export const SIM_GAME_RE = /^[a-z0-9-]{2,40}$/;
/**
 * Control characters, zero-width and invisible characters, direction marks and overrides: they let two names look the
 * same. Also the blank "filler" letters (U+115F, U+1160, U+3164, U+FFA0), the soft hyphen, the blank Braille pattern and the
 * other invisible format characters (security review, nit 4). U+200C and U+200D stay allowed: Persian script and emoji
 * need them (names refuse them through the name pattern). Also a lone UTF-16 surrogate (\p{Cs} with the u flag never
 * matches a pair, so emoji pass): JSON can carry one, and Postgres refuses it, which would end the request with a 500.
 */
export const FORBIDDEN_CHARS_RE =
  /[\p{Cc}\p{Cs}\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFEFF\uFFA0\uFFF0-\uFFFB\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}]/u;
/** Direction marks, embeddings and isolates: a phone number copied from a phone's contacts carries them (phones review, finding 2). */
const DIRECTION_MARKS_RE = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

const NAME_RE = /^[\p{L}\p{M}](?:[\p{L}\p{M} .'’-]*[\p{L}\p{M}.])?$/u;
const PHONE_RE = /^\+?\d{7,15}$/;
const AMOUNT_RE = /^(\d{1,9})(?:[.,\u066B](\d{1,2}))?$/;

const S = {
  orgName: 'Enter the name of the school or club (2 to 120 characters).',
  orgType: 'Choose School or Club.',
  contactName: "Enter the contact person's full name (2 to 80 characters: letters, spaces, hyphens and apostrophes).",
  phone: 'Enter a phone number with 7 to 15 digits, for example +961 3 123 456.',
  email: 'Enter a valid e-mail address, for example name@example.com.',
  username: 'Choose a username of 3 to 32 characters: lowercase letters, digits, dot (.), dash (-) or underscore (_).',
  pwShort: 'Choose a password of at least 8 characters.',
  pwLong: 'The password can have at most 200 characters.',
  pwUsername: 'The password must not contain the username.',
  pwEasy: 'This password is too easy to guess. Choose another one.',
  consent: 'Please confirm that the parents or guardians agreed.',
  login: 'Enter your username and password.',
  loginUsername: 'This is not a username. Use the username you chose when you signed up (letters, digits, dot, dash or underscore, no spaces), not your e-mail address.',
  firstName: "Enter the student's first name (letters, spaces, hyphens and apostrophes; at most 60 characters).",
  lastName: "Enter the student's last name (letters, spaces, hyphens and apostrophes; at most 60 characters).",
  dob: 'Enter the date of birth.',
  category: 'Choose a category.',
  team: 'The team name can have at most 60 characters.',
  parentPhone: "Enter the parent's phone number with 7 to 15 digits, or leave it empty.",
  method: 'Choose how you paid.',
  amount: 'Enter the amount in numbers only, for example 120 or 120.50 (at most one million).',
  paidOn: 'Enter the date of the payment (from 1 January 2026 to today).',
  reference: 'The reference can have at most 100 characters.',
  reviewStatus: 'Choose verify or reject.',
  noteRequired: 'Write why the payment is rejected.',
  noteLong: 'The note can have at most 500 characters.',
  noteHidden: 'The note contains a hidden character (often copied with the text). Type it again.',
  accountStatus: 'Choose approve, reject or suspend.',
  categoryName: 'Enter the category name (2 to 80 characters).',
  ages: 'Ages must be whole numbers from 0 to 99, or empty.',
  ageOrder: 'The youngest age must not be above the oldest age.',
  price: 'Enter the price, for example 50 or 50.00, or leave it empty if it is not set yet.',
  sortOrder: 'The display order must be a whole number from 0 to 999.',
  invalid: 'The request is not valid.',
  referenceDate: 'Enter the reference date for ages (between 2020 and 2035).',
  closingDate: 'Enter a valid closing date (between 2020 and 2035), or leave it empty.',
  currency: 'Choose USD or EUR.',
  details: 'This text can have at most 1000 characters.',
  contactDetails: 'Enter how schools can contact you, for example a WhatsApp number (at most 300 characters).',
  adminPassword: 'Enter your organiser password.',
} as const;

/** Lead decision E5: a hidden character in a one-line field gets the wording of C8 (the review note) with the field's name. */
const hidden = (what: string) => `${what} contains a hidden character (often copied with the text). Type it again.`;
const H = {
  orgName: hidden('The name of the school or club'),
  contactName: hidden("The contact person's name"),
  phone: hidden('The phone number'),
  email: hidden('The e-mail address'),
  firstName: hidden('The first name'),
  lastName: hidden('The last name'),
  team: hidden('The team name'),
  parentPhone: hidden("The parent's phone number"),
  reference: hidden('The reference'),
  categoryName: hidden('The category name'),
} as const;

type Failure = { ok: false; field: string; error: string };
const fail = (field: string, error: string): Failure => ({ ok: false, field, error });

/** Reads one field of a request body (a JSON object, or a form state object in the browser). */
function get(b: object, key: string): unknown {
  return (b as Record<string, unknown>)[key];
}

/** Length as Postgres char_length counts it: code points, not UTF-16 units. */
function len(s: string): number {
  return Array.from(s).length;
}

function hasForbidden(raw: unknown): boolean {
  return typeof raw === 'string' && FORBIDDEN_CHARS_RE.test(raw);
}

/** A non-string becomes ''; then NFC, trim, and every whitespace run becomes one space. */
export function cleanLine(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.normalize('NFC').trim().replace(/\s+/g, ' ');
}

/**
 * NFC, \r\n becomes \n, a tab becomes a space (pasted from a bank statement or a spreadsheet), each line trimmed, the
 * whole trimmed. The validators allow at most 20 lines.
 */
export function cleanMultiline(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.normalize('NFC').replace(/\r\n/g, '\n').replace(/\t/g, ' ').split('\n').map((line) => line.trim()).join('\n').trim();
}

/** A string is trimmed and lower-cased; anything else becomes ''. */
export function normaliseUsername(v: unknown): string {
  return typeof v === 'string' ? v.trim().toLowerCase() : '';
}

/** One line of text: no forbidden character (its own sentence, E5), then cleanLine, then a length in code points. */
function lineText(raw: unknown, field: string, error: string, hiddenError: string, min: number, max: number): Check<string> {
  if (hasForbidden(raw)) return fail(field, hiddenError);
  const v = cleanLine(raw);
  const n = len(v);
  return n < min || n > max ? fail(field, error) : { ok: true, value: v };
}

/**
 * A person's name: lineText plus the name pattern (letters of any script, inner spaces, . ' ’ -). A hyphen or an en dash
 * pasted from a word processor becomes "-". A zero-width non-joiner or joiner fails the pattern with the hidden-character
 * sentence (E5).
 */
function personName(raw: unknown, field: string, error: string, hiddenError: string, min: number, max: number): Check<string> {
  const c = lineText(raw, field, error, hiddenError, min, max);
  if (!c.ok) return c;
  const v = c.value.replace(/[\u2010\u2011\u2013]/g, '-');
  if (NAME_RE.test(v)) return { ok: true, value: v };
  return fail(field, /[\u200C\u200D]/.test(v) ? hiddenError : error);
}

/** Multi-line text: \n is the only control character kept (a tab becomes a space), at most 20 lines, a length in code points. */
function multilineText(raw: unknown, field: string, error: string, min: number, max: number): Check<string> {
  if (typeof raw !== 'string' || FORBIDDEN_CHARS_RE.test(raw.replace(/\r\n/g, '\n').replace(/[\n\t]/g, ''))) return fail(field, error);
  const v = cleanMultiline(raw);
  const n = len(v);
  if (n < min || n > max || v.split('\n').length > 20) return fail(field, error);
  return { ok: true, value: v };
}

/**
 * Phone rule: direction marks removed (only + and digits are kept, so they can hide nothing), then any other hidden
 * character is refused with its own sentence; Arabic digits to ASCII, spaces and - ( ) . \ / removed, a leading 00
 * becomes +, then 7 to 15 digits.
 */
function phoneField(raw: unknown, field: string, error: string, hiddenError: string): Check<string> {
  if (typeof raw !== 'string') return fail(field, error);
  const unmarked = raw.replace(DIRECTION_MARKS_RE, '');
  if (FORBIDDEN_CHARS_RE.test(unmarked)) return fail(field, hiddenError);
  let s = toAsciiDigits(unmarked.normalize('NFC')).replace(/[\s\-().\\/]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  return PHONE_RE.test(s) ? { ok: true, value: s } : fail(field, error);
}

function isEmpty(raw: unknown): boolean {
  return raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
}

/**
 * Amount text to integer cents without floating point: digits, then one decimal mark (`.`, `,` or the Arabic
 * U+066B) with 1 or 2 digits. Signs, spaces, exponents and thousands separators are refused (`1,200` is refused).
 */
export function parseAmountToCents(text: string, opts: { allowZero: boolean; maxCents: number }): number | null {
  if (typeof text !== 'string') return null;
  const m = AMOUNT_RE.exec(toAsciiDigits(text).trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + (m[2] === undefined ? 0 : Number(m[2].padEnd(2, '0')));
  if (cents === 0 && !opts.allowZero) return null;
  return cents > opts.maxCents ? null : cents;
}

/** `5000` → `"50.00"`, `null` → `""` (the price field of the category form). */
export function centsToInput(cents: number | null): string {
  if (cents === null) return '';
  return `${Math.trunc(cents / 100)}.${String(Math.abs(cents % 100)).padStart(2, '0')}`;
}

/**
 * Password rules, in this order: 8 to 200 UTF-16 units; must not contain the username (skipped when it is empty);
 * lower-cased, must not contain "makex" or be a common password. The password itself is never trimmed or changed.
 */
export function validateNewPassword(password: unknown, username: string, field = 'password'): Check<string> {
  if (typeof password !== 'string' || password.length < 8) return fail(field, S.pwShort);
  if (password.length > 200) return fail(field, S.pwLong);
  const lower = password.toLowerCase();
  if (username && lower.includes(username.toLowerCase())) return fail(field, S.pwUsername);
  if (lower.includes('makex') || COMMON_PASSWORDS.has(lower)) return fail(field, S.pwEasy);
  return { ok: true, value: password };
}

/** Sign-up fields (consent required; the honeypot `website` is checked by the route first). */
export function validateSignup(b: object): Check<Omit<SignupInput, 'consent' | 'website'>> {
  const orgName = lineText(get(b, 'org_name'), 'org_name', S.orgName, H.orgName, 2, 120);
  if (!orgName.ok) return orgName;
  const rawType = get(b, 'org_type');
  if (rawType !== 'school' && rawType !== 'club') return fail('org_type', S.orgType);
  const orgType: OrgType = rawType;
  const contactName = personName(get(b, 'contact_name'), 'contact_name', S.contactName, H.contactName, 2, 80);
  if (!contactName.ok) return contactName;
  const phone = phoneField(get(b, 'phone'), 'phone', S.phone, H.phone);
  if (!phone.ok) return phone;
  const rawEmail = get(b, 'email');
  if (hasForbidden(rawEmail)) return fail('email', H.email);
  const email = cleanLine(rawEmail).toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) return fail('email', S.email);
  const username = normaliseUsername(get(b, 'username'));
  if (!USERNAME_RE.test(username)) return fail('username', S.username);
  const password = validateNewPassword(get(b, 'password'), username, 'password');
  if (!password.ok) return password;
  if (get(b, 'consent') !== true) return fail('consent', S.consent);
  return {
    ok: true,
    value: { org_name: orgName.value, org_type: orgType, contact_name: contactName.value, phone: phone.value, email, username,
      password: password.value },
  };
}

/**
 * School log-in: the normalised username must match USERNAME_RE, and the password has 1 to 200 characters. A username
 * that is typed but can never exist (an e-mail address, a space) gets its own sentence (phones review, finding 3); it
 * says nothing about which accounts exist.
 */
export function validateLogin(b: object): Check<LoginInput> {
  const username = normaliseUsername(get(b, 'username'));
  if (username === '') return fail('username', S.login);
  if (!USERNAME_RE.test(username)) return fail('username', S.loginUsername);
  const password = get(b, 'password');
  if (typeof password !== 'string' || password.length < 1 || password.length > 200) return fail('password', S.login);
  return { ok: true, value: { username, password } };
}

/** Student fields. The route then checks that the category exists (and is active for a school) and the age. */
export function validateStudent(b: object, ctx: { today: string; referenceDate: string }): Check<StudentFields> {
  const first = personName(get(b, 'first_name'), 'first_name', S.firstName, H.firstName, 1, 60);
  if (!first.ok) return first;
  const last = personName(get(b, 'last_name'), 'last_name', S.lastName, H.lastName, 1, 60);
  if (!last.ok) return last;
  const rawDob = get(b, 'date_of_birth');
  const dob = typeof rawDob === 'string' ? rawDob.trim() : '';
  if (!isIsoDate(dob)) return fail('date_of_birth', S.dob);
  const max = ctx.today < ctx.referenceDate ? ctx.today : ctx.referenceDate;
  if (dob < '1920-01-01' || dob > max) {
    return fail('date_of_birth', `Check the date of birth: it must be between 1 January 1920 and ${formatDate(max)}.`);
  }
  const category = get(b, 'category_id');
  if (typeof category !== 'string' || !UUID_RE.test(category)) return fail('category_id', S.category);
  const rawTeam = get(b, 'team_name');
  let team: string | null = null;
  if (!isEmpty(rawTeam)) {
    const t = lineText(rawTeam, 'team_name', S.team, H.team, 0, 60);
    if (!t.ok) return t;
    team = t.value === '' ? null : t.value;
  }
  const rawParent = get(b, 'parent_phone');
  let parentPhone: string | null = null;
  if (!isEmpty(rawParent)) {
    const p = phoneField(rawParent, 'parent_phone', S.parentPhone, H.parentPhone);
    if (!p.ok) return p;
    parentPhone = p.value;
  }
  return {
    ok: true,
    value: { category_id: category, first_name: first.value, last_name: last.value, date_of_birth: dob, team_name: team,
      parent_phone: parentPhone },
  };
}

/** The four text fields of a payment form. The receipt file is checked by the route. */
export function validatePaymentFields(b: { method: unknown; amount: unknown; paid_on: unknown; reference: unknown },
  ctx: { today: string }): Check<{ method: PaymentMethod; amount_cents: number; paid_on: string; reference: string }> {
  const method = PAYMENT_METHODS.find((m) => m === b.method);
  if (method === undefined) return fail('method', S.method);
  const rawAmount = typeof b.amount === 'number' ? String(b.amount) : b.amount;
  const amount = typeof rawAmount === 'string' ? parseAmountToCents(rawAmount, { allowZero: false, maxCents: 100_000_000 }) : null;
  if (amount === null) return fail('amount', S.amount);
  const paidOn = typeof b.paid_on === 'string' ? b.paid_on.trim() : '';
  if (!isIsoDate(paidOn) || paidOn < '2026-01-01' || paidOn > ctx.today) return fail('paid_on', S.paidOn);
  const reference = lineText(b.reference ?? '', 'reference', S.reference, H.reference, 0, 100);
  if (!reference.ok) return reference;
  return { ok: true, value: { method, amount_cents: amount, paid_on: paidOn, reference: reference.value } };
}

/** An age field: null or '' is empty; a whole number 0–99 (also as digits in a string); anything else is refused. */
function ageValue(raw: unknown): number | null | undefined {
  if (raw === null || (typeof raw === 'string' && raw.trim() === '')) return null;
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d{1,2}$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= 99 ? n : undefined;
}

/** All fields of the organiser's category form. */
export function validateCategory(b: object): Check<CategoryPatch> {
  const name = lineText(get(b, 'name'), 'name', S.categoryName, H.categoryName, 2, 80);
  if (!name.ok) return name;
  const min = ageValue(get(b, 'min_age'));
  if (min === undefined) return fail('min_age', S.ages);
  const max = ageValue(get(b, 'max_age'));
  if (max === undefined) return fail('max_age', S.ages);
  if (min !== null && max !== null && min > max) return fail('min_age', S.ageOrder);
  const rawPrice = get(b, 'price');
  let price: number | null = null;
  if (rawPrice === undefined) return fail('price', S.price);
  if (!isEmpty(rawPrice)) {
    const text = typeof rawPrice === 'number' ? String(rawPrice) : rawPrice;
    price = typeof text === 'string' ? parseAmountToCents(text, { allowZero: true, maxCents: 10_000_000 }) : null;
    if (price === null) return fail('price', S.price);
  }
  const rawOrder = get(b, 'sort_order');
  const order = typeof rawOrder === 'number' ? rawOrder
    : typeof rawOrder === 'string' && /^\d{1,3}$/.test(rawOrder.trim()) ? Number(rawOrder.trim()) : NaN;
  if (!Number.isInteger(order) || order < 0 || order > 999) return fail('sort_order', S.sortOrder);
  const active = get(b, 'active');
  if (typeof active !== 'boolean') return fail('active', S.invalid);
  return { ok: true, value: { name: name.value, min_age: min, max_age: max, price_cents: price, active, sort_order: order } };
}

/** All fields of the organiser's settings form (route 18 checks the currency change and the password itself). */
export function validateSettings(b: object): Check<SettingsPatch> {
  const contact = multilineText(get(b, 'contact_details'), 'contact_details', S.contactDetails, 1, 300);
  if (!contact.ok) return contact;
  const open = get(b, 'registration_open');
  if (typeof open !== 'boolean') return fail('registration_open', S.invalid);
  const rawClosing = get(b, 'closing_date');
  let closing: string | null = null;
  if (rawClosing === undefined) return fail('closing_date', S.closingDate);
  if (!isEmpty(rawClosing)) {
    closing = typeof rawClosing === 'string' ? rawClosing.trim() : '';
    // The same years as the reference date: Postgres has no year 0, and a typo year would close registration for all.
    if (!isIsoDate(closing) || closing < '2020-01-01' || closing > '2035-12-31') return fail('closing_date', S.closingDate);
  }
  const rawReference = get(b, 'reference_date');
  const reference = typeof rawReference === 'string' ? rawReference.trim() : '';
  if (!isIsoDate(reference) || reference < '2020-01-01' || reference > '2035-12-31') return fail('reference_date', S.referenceDate);
  const rawCurrency = get(b, 'currency');
  const currency = CURRENCIES.find((c) => typeof rawCurrency === 'string' && c === rawCurrency.trim().toUpperCase());
  if (currency === undefined) return fail('currency', S.currency);
  const multi = get(b, 'allow_multi_category');
  if (typeof multi !== 'boolean') return fail('allow_multi_category', S.invalid);
  const bank = multilineText(get(b, 'bank_details'), 'bank_details', S.details, 0, 1000);
  if (!bank.ok) return bank;
  const omt = multilineText(get(b, 'omt_details'), 'omt_details', S.details, 0, 1000);
  if (!omt.ok) return omt;
  const whish = multilineText(get(b, 'whish_details'), 'whish_details', S.details, 0, 1000);
  if (!whish.ok) return whish;
  const value: SettingsPatch = {
    registration_open: open, closing_date: closing, reference_date: reference, currency,
    allow_multi_category: multi, bank_details: bank.value, omt_details: omt.value, whish_details: whish.value,
    contact_details: contact.value,
  };
  return { ok: true, value };
}

/** The organiser's decision on a payment: a note is required to reject. */
export function validateReview(b: object): Check<{ status: 'verified' | 'rejected'; note: string | null }> {
  const status = get(b, 'status');
  if (status !== 'verified' && status !== 'rejected') return fail('status', S.reviewStatus);
  const rawNote = get(b, 'note');
  // Lead decision C8: the note has its own sentence for a hidden character, for both decisions.
  if (hasForbidden(rawNote)) return fail('note', S.noteHidden);
  const note = cleanLine(rawNote);
  if (len(note) > 500) return fail('note', S.noteLong);
  if (status === 'rejected' && note === '') return fail('note', S.noteRequired);
  return { ok: true, value: { status, note: note === '' ? null : note } };
}

export function validateAccountStatus(b: object): Check<'approved' | 'rejected' | 'suspended'> {
  const status = get(b, 'status');
  if (status !== 'approved' && status !== 'rejected' && status !== 'suspended') return fail('status', S.accountStatus);
  return { ok: true, value: status };
}

/** The `admin_password` field of routes 15 and 18 (D16); confirmAdminPassword compares it. */
export function validateAdminConfirm(b: object): Check<string> {
  const pw = get(b, 'admin_password');
  if (typeof pw !== 'string' || pw.length < 1 || pw.length > 200) return fail('admin_password', S.adminPassword);
  return { ok: true, value: pw };
}
