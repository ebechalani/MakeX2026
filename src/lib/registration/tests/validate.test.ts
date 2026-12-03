import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMON_PASSWORDS } from '@/lib/registration/common-passwords';
import {
  centsToInput, cleanLine, cleanMultiline, FORBIDDEN_CHARS_RE, normaliseUsername, parseAmountToCents, validateAccountStatus,
  validateAdminConfirm, validateCategory, validateLogin, validateNewPassword, validatePaymentFields, validateReview, validateSettings,
  validateSignup, validateStudent, type Check,
} from '@/lib/registration/validate';

function ok<T>(c: Check<T>): T {
  assert.equal(c.ok, true, `expected ok, got ${JSON.stringify(c)}`);
  return (c as { ok: true; value: T }).value;
}
function bad<T>(c: Check<T>, field: string, error: string): void {
  assert.deepEqual(c, { ok: false, field, error });
}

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
};

const GOOD_SIGNUP = { org_name: '  Demo   School ', org_type: 'school', contact_name: 'Sam Coach', phone: '+961 3 123 456',
  email: 'Coach@Example.org', username: 'Demo-School ', password: 'blue-river-42', consent: true };
const CTX = { today: '2027-01-20', referenceDate: '2027-01-01' };
const UUID = '0b7a2c1e-5d4f-4a3b-9c8d-7e6f5a4b3c2d';
const GOOD_STUDENT = { first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05', category_id: UUID, team_name: '',
  parent_phone: '' };
const GOOD_SETTINGS = { contact_details: 'WhatsApp +961 3 123 456', registration_open: true, closing_date: '', reference_date: '2027-01-01',
  currency: 'USD', allow_multi_category: true, bank_details: '', omt_details: '', whish_details: '' };
const GOOD_CATEGORY = { name: 'Fire Cadet', min_age: 4, max_age: 5, price: '', active: true, sort_order: 10 };
const GOOD_PAYMENT = { method: 'omt', amount: '120.50', paid_on: '2027-01-20', reference: 'OMT-1' };
const INVISIBLE = ['\u202E', '\u200B', '\u200E', '\u061C', '\uFEFF'];
/** Lead decision E5: a hidden character in a one-line field gets the C8 wording with the field's name. */
const hidden = (what: string) => `${what} contains a hidden character (often copied with the text). Type it again.`;
const H = {
  orgName: hidden('The name of the school or club'), contactName: hidden("The contact person's name"), phone: hidden('The phone number'),
  email: hidden('The e-mail address'), firstName: hidden('The first name'), lastName: hidden('The last name'), team: hidden('The team name'),
  parentPhone: hidden("The parent's phone number"), reference: hidden('The reference'), categoryName: hidden('The category name'),
};

describe('cleaning helpers', () => {
  test('cleanLine, cleanMultiline, normaliseUsername', () => {
    assert.equal(cleanLine('  Demo \u00A0  School '), 'Demo School');
    assert.equal(cleanLine(5), '');
    assert.equal(cleanLine('e\u0301cole'), 'école');
    assert.equal(cleanMultiline('  Bank: BLOM \r\n   IBAN: LB00 0001 \n\n'), 'Bank: BLOM\nIBAN: LB00 0001');
    assert.equal(normaliseUsername('Demo-School '), 'demo-school');
    assert.equal(normaliseUsername(' SCHOOL1 '), 'school1');
    assert.equal(normaliseUsername(5), '');
  });
  test('amount helpers', () => {
    const pay = { allowZero: false, maxCents: 100_000_000 };
    assert.equal(parseAmountToCents('120', pay), 12000);
    assert.equal(parseAmountToCents('120.5', pay), 12050);
    assert.equal(parseAmountToCents('120.50', pay), 12050);
    assert.equal(parseAmountToCents('120,50', pay), 12050);
    assert.equal(parseAmountToCents('120٫5', pay), 12050);
    assert.equal(parseAmountToCents('١٢٠', pay), 12000);
    assert.equal(parseAmountToCents(' 7 ', pay), 700);
    assert.equal(parseAmountToCents('1000000', pay), 100_000_000);
    for (const v of ['1,200', '1 200', '-5', '1e3', '1000000.01', '0', '0.00', '', '.5', '5.', '1.234', '+5']) {
      assert.equal(parseAmountToCents(v, pay), null, v);
    }
    assert.equal(parseAmountToCents('0', { allowZero: true, maxCents: 10_000_000 }), 0);
    assert.equal(centsToInput(5000), '50.00');
    assert.equal(centsToInput(5005), '50.05');
    assert.equal(centsToInput(null), '');
  });
});

describe('sign-up (validateSignup and validateNewPassword)', () => {
  test('a good sign-up is cleaned and has exactly its seven keys', () => {
    const input = { ...GOOD_SIGNUP, status: 'approved', id: 'x', created_at: 'y', website: '', consent_at: '2000-01-01T00:00:00Z' };
    const v = ok(validateSignup(input));
    assert.deepEqual(v, { org_name: 'Demo School', org_type: 'school', contact_name: 'Sam Coach', phone: '+9613123456',
      email: 'coach@example.org', username: 'demo-school', password: 'blue-river-42' });
    assert.deepEqual(Object.keys(v).sort(), ['contact_name', 'email', 'org_name', 'org_type', 'password', 'phone', 'username']);
    assert.notEqual(v, input as unknown);
  });
  test('org_name', () => {
    ok(validateSignup({ ...GOOD_SIGNUP, org_name: 'AB' }));
    ok(validateSignup({ ...GOOD_SIGNUP, org_name: 'x'.repeat(120) }));
    for (const v of ['', 'A', ' A ', 'x'.repeat(121), 5]) bad(validateSignup({ ...GOOD_SIGNUP, org_name: v }), 'org_name', S.orgName);
    bad(validateSignup({ ...GOOD_SIGNUP, org_name: 'Demo\u202ESchool' }), 'org_name', H.orgName);
  });
  test('org_type', () => {
    assert.equal(ok(validateSignup({ ...GOOD_SIGNUP, org_type: 'club' })).org_type, 'club');
    for (const v of ['university', 'School', '', undefined]) bad(validateSignup({ ...GOOD_SIGNUP, org_type: v }), 'org_type', S.orgType);
  });
  test('contact_name', () => {
    assert.equal(ok(validateSignup({ ...GOOD_SIGNUP, contact_name: ' Jean-Paul  O’Brien ' })).contact_name, 'Jean-Paul O’Brien');
    for (const v of ['S', 'Sam2', '-Sam', 'x'.repeat(81)]) {
      bad(validateSignup({ ...GOOD_SIGNUP, contact_name: v }), 'contact_name', S.contactName);
    }
    bad(validateSignup({ ...GOOD_SIGNUP, contact_name: 'Sam\u200BCoach' }), 'contact_name', H.contactName);
  });
  test('phone', () => {
    const phone = (v: string) => ok(validateSignup({ ...GOOD_SIGNUP, phone: v })).phone;
    assert.equal(phone('03 123 456'), '03123456');
    assert.equal(phone('+961 3-123 456'), '+9613123456');
    assert.equal(phone('00961 3 123456'), '+9613123456');
    assert.equal(phone('٠٣ ١٢٣ ٤٥٦'), '03123456');
    assert.equal(phone('(03) 123.456'), '03123456');
    // Phones review, finding 2: direction marks (a number copied from a phone's contacts) are removed first.
    assert.equal(phone('03\u202A123456'), '03123456');
    for (const v of ['123', '+961abc', '', '+9613123456789012']) bad(validateSignup({ ...GOOD_SIGNUP, phone: v }), 'phone', S.phone);
  });
  test('email', () => {
    assert.equal(ok(validateSignup({ ...GOOD_SIGNUP, email: 'Name@Example.COM' })).email, 'name@example.com');
    const long = `${'a'.repeat(245)}@ex.com.lb`; // 255 characters
    for (const v of ['a@b.co?bcc=x@evil.example', 'a@b', 'a b@c.de', '', long]) {
      bad(validateSignup({ ...GOOD_SIGNUP, email: v }), 'email', S.email);
    }
    bad(validateSignup({ ...GOOD_SIGNUP, email: 'name@example.com\uFEFF' }), 'email', H.email);
  });
  test('username', () => {
    assert.equal(ok(validateSignup({ ...GOOD_SIGNUP, username: 'Demo-School ' })).username, 'demo-school');
    for (const v of ['ab', 'demo school', 'x'.repeat(33), 'école', '', 7]) bad(validateSignup({ ...GOOD_SIGNUP, username: v }), 'username', S.username);
  });
  test('password rules, in order', () => {
    bad(validateSignup({ ...GOOD_SIGNUP, password: 'abc1234' }), 'password', S.pwShort);
    bad(validateSignup({ ...GOOD_SIGNUP, password: undefined }), 'password', S.pwShort);
    bad(validateSignup({ ...GOOD_SIGNUP, password: 'x'.repeat(201) }), 'password', S.pwLong);
    ok(validateSignup({ ...GOOD_SIGNUP, password: 'xY7!'.repeat(50) }));
    bad(validateSignup({ ...GOOD_SIGNUP, username: 'school1', password: 'school1' }), 'password', S.pwShort);
    bad(validateSignup({ ...GOOD_SIGNUP, username: 'school1', password: 'school1!' }), 'password', S.pwUsername);
    bad(validateSignup({ ...GOOD_SIGNUP, username: 'school1', password: 'xxSCHOOL1xx' }), 'password', S.pwUsername);
    for (const v of ['12345678', 'password1', 'MakeX2027!', 'PASSWORD', 'my-makex-pass']) {
      bad(validateSignup({ ...GOOD_SIGNUP, password: v }), 'password', S.pwEasy);
    }
  });
  test('validateNewPassword never changes the password and skips the username rule for an empty username', () => {
    assert.equal(ok(validateNewPassword('  spaced pass  ', 'school1')), '  spaced pass  ');
    assert.equal(ok(validateNewPassword('school1-and-more', '')), 'school1-and-more');
    bad(validateNewPassword('school1-and-more', 'school1', 'new_password'), 'new_password', S.pwUsername);
    bad(validateNewPassword('short', 'school1', 'new_password'), 'new_password', S.pwShort);
  });
  test('consent must be true', () => {
    for (const v of [false, 'true', 1, undefined]) bad(validateSignup({ ...GOOD_SIGNUP, consent: v }), 'consent', S.consent);
  });
  test('COMMON_PASSWORDS: 150 to 300 entries, lower case, at least 8 characters', () => {
    assert.ok(COMMON_PASSWORDS.size >= 150 && COMMON_PASSWORDS.size <= 300, String(COMMON_PASSWORDS.size));
    for (const p of COMMON_PASSWORDS) {
      assert.equal(p, p.toLowerCase());
      assert.ok(p.length >= 8, p);
    }
    for (const p of ['password', '12345678', '123456789', 'qwertyuiop', 'iloveyou', 'password1', 'lebanon1', 'beirut123', 'robotics']) {
      assert.ok(COMMON_PASSWORDS.has(p), p);
    }
  });
});

describe('log-in (validateLogin)', () => {
  test('normalised username and an untouched password', () => {
    assert.deepEqual(ok(validateLogin({ username: ' SCHOOL1 ', password: ' x ', extra: 1 })), { username: 'school1', password: ' x ' });
  });
  test('refusals', () => {
    bad(validateLogin({ username: 'ab', password: 'secret' }), 'username', S.loginUsername);
    bad(validateLogin({ password: 'secret' }), 'username', S.login);
    bad(validateLogin({ username: 'school1', password: '' }), 'password', S.login);
    bad(validateLogin({ username: 'school1', password: 'x'.repeat(201) }), 'password', S.login);
    bad(validateLogin({ username: 'school1', password: 12345678 }), 'password', S.login);
  });
});

describe('students (validateStudent)', () => {
  test('a good student has exactly the six StudentFields keys, also with extra keys', () => {
    const input = { ...GOOD_STUDENT, account_id: '11111111-1111-4111-8111-111111111111', id: 'x', created_at: 'y' };
    const v = ok(validateStudent(input, CTX));
    assert.deepEqual(v, { category_id: UUID, first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05', team_name: null,
      parent_phone: null });
    assert.deepEqual(Object.keys(v).sort(), ['category_id', 'date_of_birth', 'first_name', 'last_name', 'parent_phone', 'team_name']);
    assert.notEqual(v, input as unknown);
  });
  test('names of any script; digits, leading signs and invisible characters refused', () => {
    for (const name of ['محمد', 'Jean-Paul', 'O’Brien', "O'Brien", 'Anne-Marie St. John', 'Zoë', 'A', 'J.']) {
      assert.equal(ok(validateStudent({ ...GOOD_STUDENT, first_name: name }, CTX)).first_name, name);
    }
    for (const v of ['Ali2', '-Ali', "Ali'", '', ' ', 'x'.repeat(61)]) {
      bad(validateStudent({ ...GOOD_STUDENT, first_name: v }, CTX), 'first_name', S.firstName);
    }
    for (const c of INVISIBLE) bad(validateStudent({ ...GOOD_STUDENT, first_name: `Ali${c}Haddad` }, CTX), 'first_name', H.firstName);
    for (const c of INVISIBLE) bad(validateStudent({ ...GOOD_STUDENT, last_name: `Had${c}dad` }, CTX), 'last_name', H.lastName);
    bad(validateStudent({ ...GOOD_STUDENT, last_name: 'Haddad3' }, CTX), 'last_name', S.lastName);
  });
  test('date_of_birth: missing, invalid and out of range', () => {
    bad(validateStudent({ ...GOOD_STUDENT, date_of_birth: '' }, CTX), 'date_of_birth', S.dob);
    bad(validateStudent({ ...GOOD_STUDENT, date_of_birth: '2018-02-30' }, CTX), 'date_of_birth', S.dob);
    bad(validateStudent({ ...GOOD_STUDENT, date_of_birth: undefined }, CTX), 'date_of_birth', S.dob);
    const range = 'Check the date of birth: it must be between 1 January 1920 and 1 January 2027.';
    bad(validateStudent({ ...GOOD_STUDENT, date_of_birth: '1919-12-31' }, CTX), 'date_of_birth', range);
    bad(validateStudent({ ...GOOD_STUDENT, date_of_birth: '2027-01-02' }, CTX), 'date_of_birth', range);
    ok(validateStudent({ ...GOOD_STUDENT, date_of_birth: '1920-01-01' }, CTX));
    ok(validateStudent({ ...GOOD_STUDENT, date_of_birth: '2027-01-01' }, CTX));
    bad(validateStudent({ ...GOOD_STUDENT, date_of_birth: '2026-12-03' }, { today: '2026-12-02', referenceDate: '2027-01-01' }),
      'date_of_birth', 'Check the date of birth: it must be between 1 January 1920 and 2 December 2026.');
  });
  test('category_id must be a UUID', () => {
    for (const v of ['abc', UUID.toUpperCase(), '', undefined]) bad(validateStudent({ ...GOOD_STUDENT, category_id: v }, CTX), 'category_id', S.category);
  });
  test('team_name and parent_phone are optional', () => {
    const v = ok(validateStudent({ ...GOOD_STUDENT, team_name: '  Blue   Team ', parent_phone: '03 123 456' }, CTX));
    assert.equal(v.team_name, 'Blue Team');
    assert.equal(v.parent_phone, '03123456');
    const none = ok(validateStudent({ first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05', category_id: UUID }, CTX));
    assert.equal(none.team_name, null);
    assert.equal(none.parent_phone, null);
    assert.equal(ok(validateStudent({ ...GOOD_STUDENT, team_name: '   ', parent_phone: null }, CTX)).team_name, null);
    assert.equal(ok(validateStudent({ ...GOOD_STUDENT, team_name: 'x'.repeat(60) }, CTX)).team_name, 'x'.repeat(60));
    bad(validateStudent({ ...GOOD_STUDENT, team_name: 'x'.repeat(61) }, CTX), 'team_name', S.team);
    bad(validateStudent({ ...GOOD_STUDENT, team_name: 'Blue\u202ETeam' }, CTX), 'team_name', H.team);
    for (const v of ['123', '+961abc', '0312345678901234']) bad(validateStudent({ ...GOOD_STUDENT, parent_phone: v }, CTX), 'parent_phone', S.parentPhone);
  });
});

describe('payments (validatePaymentFields)', () => {
  const today = { today: '2027-01-20' };
  test('good fields', () => {
    assert.deepEqual(ok(validatePaymentFields(GOOD_PAYMENT, today)),
      { method: 'omt', amount_cents: 12050, paid_on: '2027-01-20', reference: 'OMT-1' });
    assert.equal(ok(validatePaymentFields({ ...GOOD_PAYMENT, reference: '' }, today)).reference, '');
    assert.equal(ok(validatePaymentFields({ ...GOOD_PAYMENT, reference: 'x'.repeat(100) }, today)).reference.length, 100);
    assert.equal(ok(validatePaymentFields({ ...GOOD_PAYMENT, amount: '120,5' }, today)).amount_cents, 12050);
  });
  test('refusals', () => {
    for (const v of ['bitcoin', '', undefined]) bad(validatePaymentFields({ ...GOOD_PAYMENT, method: v }, today), 'method', S.method);
    for (const v of ['0', '-5', '1000000.01', '1,200', 'abc', '']) bad(validatePaymentFields({ ...GOOD_PAYMENT, amount: v }, today), 'amount', S.amount);
    for (const v of ['2027-01-21', '2025-12-31', '2027-02-30', '']) bad(validatePaymentFields({ ...GOOD_PAYMENT, paid_on: v }, today), 'paid_on', S.paidOn);
    ok(validatePaymentFields({ ...GOOD_PAYMENT, paid_on: '2026-01-01' }, today));
    bad(validatePaymentFields({ ...GOOD_PAYMENT, reference: 'x'.repeat(101) }, today), 'reference', S.reference);
  });
});

describe('review and account status', () => {
  test('validateReview', () => {
    assert.deepEqual(ok(validateReview({ status: 'verified', note: '' })), { status: 'verified', note: null });
    assert.deepEqual(ok(validateReview({ status: 'rejected', note: '  Wrong   amount ' })), { status: 'rejected', note: 'Wrong amount' });
    bad(validateReview({ status: 'approved', note: 'x' }), 'status', S.reviewStatus);
    bad(validateReview({ status: 'rejected', note: '' }), 'note', S.noteRequired);
    bad(validateReview({ status: 'rejected' }), 'note', S.noteRequired);
    bad(validateReview({ status: 'verified', note: 'x'.repeat(501) }), 'note', S.noteLong);
    ok(validateReview({ status: 'verified', note: 'x'.repeat(500) }));
  });
  test('validateReview: a hidden character in the note gets its own sentence, for verify and reject (lead decision C8)', () => {
    for (const status of ['verified', 'rejected']) {
      for (const hidden of ['\u200B', '\u202E', '\uFEFF', '\u0007', '\n', '\t', '\uD800']) {
        bad(validateReview({ status, note: `Wrong${hidden} amount` }), 'note', S.noteHidden);
      }
    }
  });
  test('validateAccountStatus', () => {
    assert.equal(ok(validateAccountStatus({ status: 'suspended' })), 'suspended');
    for (const v of ['pending', 'Approved', undefined]) bad(validateAccountStatus({ status: v }), 'status', S.accountStatus);
  });
});

describe('categories (validateCategory)', () => {
  test('good category, exactly the CategoryPatch keys', () => {
    const v = ok(validateCategory({ ...GOOD_CATEGORY, code: 'x', id: 'y' }));
    assert.deepEqual(v, { name: 'Fire Cadet', min_age: 4, max_age: 5, price_cents: null, active: true, sort_order: 10 });
  });
  test('name', () => {
    for (const v of ['F', '', 'x'.repeat(81)]) bad(validateCategory({ ...GOOD_CATEGORY, name: v }), 'name', S.categoryName);
  });
  test('ages', () => {
    assert.equal(ok(validateCategory({ ...GOOD_CATEGORY, min_age: null, max_age: '' })).max_age, null);
    assert.equal(ok(validateCategory({ ...GOOD_CATEGORY, min_age: '7', max_age: 7 })).min_age, 7);
    for (const v of [100, -1, 4.5, 'abc', undefined]) bad(validateCategory({ ...GOOD_CATEGORY, min_age: v }), 'min_age', S.ages);
    bad(validateCategory({ ...GOOD_CATEGORY, max_age: 120 }), 'max_age', S.ages);
    bad(validateCategory({ ...GOOD_CATEGORY, min_age: 9, max_age: 8 }), 'min_age', S.ageOrder);
  });
  test('price', () => {
    const price = (v: unknown) => ok(validateCategory({ ...GOOD_CATEGORY, price: v })).price_cents;
    assert.equal(price(''), null);
    assert.equal(price('50'), 5000);
    assert.equal(price('50,5'), 5050);
    assert.equal(price('0'), 0);
    assert.equal(price('100000'), 10_000_000);
    for (const v of ['100000.01', '-5', 'abc', '1,000', undefined]) bad(validateCategory({ ...GOOD_CATEGORY, price: v }), 'price', S.price);
  });
  test('sort_order and active', () => {
    assert.equal(ok(validateCategory({ ...GOOD_CATEGORY, sort_order: 999 })).sort_order, 999);
    assert.equal(ok(validateCategory({ ...GOOD_CATEGORY, sort_order: 0 })).sort_order, 0);
    for (const v of [1000, -1, 1.5, 'x', undefined]) bad(validateCategory({ ...GOOD_CATEGORY, sort_order: v }), 'sort_order', S.sortOrder);
    for (const v of ['yes', 1, undefined]) bad(validateCategory({ ...GOOD_CATEGORY, active: v }), 'active', S.invalid);
  });
});

describe('settings (validateSettings)', () => {
  test('good settings, exactly the SettingsPatch keys, also with extra id and updated_at', () => {
    const input = { ...GOOD_SETTINGS, id: 7, updated_at: '2000-01-01T00:00:00Z', admin_password: 'secret' };
    const v = ok(validateSettings(input));
    assert.deepEqual(v, { registration_open: true, closing_date: null, reference_date: '2027-01-01', currency: 'USD',
      allow_multi_category: true, bank_details: '', omt_details: '', whish_details: '', contact_details: 'WhatsApp +961 3 123 456' });
    assert.notEqual(v, input as unknown);
  });
  test('booleans', () => {
    bad(validateSettings({ ...GOOD_SETTINGS, registration_open: 'true' }), 'registration_open', S.invalid);
    bad(validateSettings({ ...GOOD_SETTINGS, allow_multi_category: 1 }), 'allow_multi_category', S.invalid);
  });
  test('dates', () => {
    assert.equal(ok(validateSettings({ ...GOOD_SETTINGS, closing_date: '2027-03-01' })).closing_date, '2027-03-01');
    assert.equal(ok(validateSettings({ ...GOOD_SETTINGS, closing_date: null })).closing_date, null);
    for (const v of ['2027-02-30', 'soon', undefined]) bad(validateSettings({ ...GOOD_SETTINGS, closing_date: v }), 'closing_date', S.closingDate);
    // Data review, finding 8: the same years as the reference date; year 0 is not a date in Postgres.
    for (const v of ['0000-01-01', '0202-03-01', '2019-12-31', '2036-01-01']) {
      bad(validateSettings({ ...GOOD_SETTINGS, closing_date: v }), 'closing_date', S.closingDate);
    }
    ok(validateSettings({ ...GOOD_SETTINGS, closing_date: '2020-01-01' }));
    ok(validateSettings({ ...GOOD_SETTINGS, closing_date: '2035-12-31' }));
    for (const v of ['2019-12-31', '2036-01-01', 'x', '']) bad(validateSettings({ ...GOOD_SETTINGS, reference_date: v }), 'reference_date', S.referenceDate);
    ok(validateSettings({ ...GOOD_SETTINGS, reference_date: '2020-01-01' }));
    ok(validateSettings({ ...GOOD_SETTINGS, reference_date: '2035-12-31' }));
  });
  test('currency', () => {
    assert.equal(ok(validateSettings({ ...GOOD_SETTINGS, currency: 'usd' })).currency, 'USD');
    assert.equal(ok(validateSettings({ ...GOOD_SETTINGS, currency: ' eur ' })).currency, 'EUR');
    for (const v of ['LBP', '', undefined]) bad(validateSettings({ ...GOOD_SETTINGS, currency: v }), 'currency', S.currency);
  });
  test('payment details keep their newlines; at most 1000 characters and 20 lines', () => {
    const v = ok(validateSettings({ ...GOOD_SETTINGS, bank_details: ' Bank: BLOM \r\n IBAN: LB00 0001 \n', omt_details: 'OMT\nto 03 123 456' }));
    assert.equal(v.bank_details, 'Bank: BLOM\nIBAN: LB00 0001');
    assert.equal(v.omt_details, 'OMT\nto 03 123 456');
    ok(validateSettings({ ...GOOD_SETTINGS, whish_details: 'x'.repeat(1000) }));
    for (const field of ['bank_details', 'omt_details', 'whish_details']) {
      bad(validateSettings({ ...GOOD_SETTINGS, [field]: 'x'.repeat(1001) }), field, S.details);
      bad(validateSettings({ ...GOOD_SETTINGS, [field]: Array.from({ length: 21 }, (_, i) => `line ${i}`).join('\n') }), field, S.details);
      bad(validateSettings({ ...GOOD_SETTINGS, [field]: 'bell\u0007here' }), field, S.details);
    }
  });
  test('a tab pasted into the details (from a bank statement or a spreadsheet) becomes a space', () => {
    const v = ok(validateSettings({ ...GOOD_SETTINGS, bank_details: 'IBAN\tLB00 0000\n\tBIC:\tBLOMLBBX\t', contact_details: 'WhatsApp\t03 123 456' }));
    assert.equal(v.bank_details, 'IBAN LB00 0000\nBIC: BLOMLBBX');
    assert.equal(v.contact_details, 'WhatsApp 03 123 456');
    assert.equal(cleanMultiline('a\tb'), 'a b');
  });
  test('contact_details: 1 to 300 characters', () => {
    ok(validateSettings({ ...GOOD_SETTINGS, contact_details: 'x'.repeat(300) }));
    for (const v of ['', '   ', 'x'.repeat(301), undefined]) bad(validateSettings({ ...GOOD_SETTINGS, contact_details: v }), 'contact_details', S.contactDetails);
  });
});

describe('lone UTF-16 surrogates (Postgres refuses such text: the route would answer 500)', () => {
  const LONE = ['\uD800', '\uDFFF', 'a\uDC00b'];
  test('FORBIDDEN_CHARS_RE matches a lone surrogate, not an emoji (a surrogate pair)', () => {
    for (const s of LONE) assert.equal(FORBIDDEN_CHARS_RE.test(s), true, JSON.stringify(s));
    assert.equal(FORBIDDEN_CHARS_RE.test('Cedar \u{1F332} School'), false);
  });
  test('every free-text field refuses one with its sentence; an emoji is fine', () => {
    for (const lone of LONE) {
      bad(validateSignup({ ...GOOD_SIGNUP, org_name: `Demo ${lone} School` }), 'org_name', H.orgName);
      bad(validateStudent({ ...GOOD_STUDENT, team_name: `Team ${lone}` }, CTX), 'team_name', H.team);
      bad(validatePaymentFields({ ...GOOD_PAYMENT, reference: `OMT ${lone}` }, { today: '2027-01-20' }), 'reference', H.reference);
      bad(validateReview({ status: 'rejected', note: `Wrong ${lone} amount` }), 'note', S.noteHidden);
      bad(validateCategory({ ...GOOD_CATEGORY, name: `Fire ${lone} Cadet` }), 'name', H.categoryName);
      bad(validateSettings({ ...GOOD_SETTINGS, bank_details: `IBAN ${lone}` }), 'bank_details', S.details);
      bad(validateSettings({ ...GOOD_SETTINGS, contact_details: `WhatsApp ${lone}` }), 'contact_details', S.contactDetails);
    }
    assert.equal(ok(validateSignup({ ...GOOD_SIGNUP, org_name: 'Cedar \u{1F332} School' })).org_name, 'Cedar \u{1F332} School');
    assert.equal(ok(validateStudent({ ...GOOD_STUDENT, team_name: 'Robots \u{1F916}' }, CTX)).team_name, 'Robots \u{1F916}');
  });
});

describe('organiser password confirmation (validateAdminConfirm)', () => {
  test('a string of 1 to 200 characters', () => {
    assert.equal(ok(validateAdminConfirm({ admin_password: ' x ' })), ' x ');
    for (const v of ['', 'x'.repeat(201), undefined, 12345]) bad(validateAdminConfirm({ admin_password: v }), 'admin_password', S.adminPassword);
  });
});

describe('final review: hidden characters (E5), phones copied from contacts, log-in, names', () => {
  test('E5: a hidden character in a one-line field gets the C8 wording with the field name; length mistakes keep their sentence', () => {
    for (const c of [...INVISIBLE, '\t', '\u0007', '\u2066']) {
      bad(validateSignup({ ...GOOD_SIGNUP, org_name: `Demo${c} School` }), 'org_name', H.orgName);
      bad(validateSignup({ ...GOOD_SIGNUP, contact_name: `Sam${c} Coach` }), 'contact_name', H.contactName);
      bad(validateSignup({ ...GOOD_SIGNUP, email: `coach${c}@example.org` }), 'email', H.email);
      bad(validateStudent({ ...GOOD_STUDENT, first_name: `Ali${c}` }, CTX), 'first_name', H.firstName);
      bad(validateStudent({ ...GOOD_STUDENT, last_name: `Had${c}dad` }, CTX), 'last_name', H.lastName);
      bad(validateStudent({ ...GOOD_STUDENT, team_name: `Blue${c}Team` }, CTX), 'team_name', H.team);
      bad(validatePaymentFields({ ...GOOD_PAYMENT, reference: `OMT${c}-1` }, { today: '2027-01-20' }), 'reference', H.reference);
      bad(validateCategory({ ...GOOD_CATEGORY, name: `Fire${c} Cadet` }), 'name', H.categoryName);
    }
    bad(validateStudent({ ...GOOD_STUDENT, first_name: 'x'.repeat(61) }, CTX), 'first_name', S.firstName);
    bad(validateSignup({ ...GOOD_SIGNUP, org_name: 'x'.repeat(121) }), 'org_name', S.orgName);
    bad(validateStudent({ ...GOOD_STUDENT, team_name: 'x'.repeat(61) }, CTX), 'team_name', S.team);
    bad(validatePaymentFields({ ...GOOD_PAYMENT, reference: 'x'.repeat(101) }, { today: '2027-01-20' }), 'reference', S.reference);
  });
  test('E5: in a name, a zero-width non-joiner or joiner (allowed elsewhere, for Persian and emoji) gets the same wording', () => {
    for (const c of ['\u200C', '\u200D']) {
      bad(validateStudent({ ...GOOD_STUDENT, first_name: `Sa${c}ra` }, CTX), 'first_name', H.firstName);
      bad(validateStudent({ ...GOOD_STUDENT, last_name: `Had${c}` }, CTX), 'last_name', H.lastName);
      bad(validateSignup({ ...GOOD_SIGNUP, contact_name: `Sam${c} Coach` }), 'contact_name', H.contactName);
    }
    const team = 'Robots \u{1F468}\u200D\u{1F4BB}';
    assert.equal(ok(validateStudent({ ...GOOD_STUDENT, team_name: team }, CTX)).team_name, team);
  });
  test('blank filler letters and the other invisible format characters are hidden characters too (security review, nit 4)', () => {
    const FILLERS = ['\u00AD', '\u034F', '\u115F', '\u1160', '\u17B4', '\u17B5', '\u180B', '\u180E', '\u180F', '\u2065', '\u206A', '\u206F',
      '\u2800', '\u3164', '\uFFA0', '\uFFF9', '\uFFFB', '\u{1BCA0}', '\u{1D173}'];
    for (const c of FILLERS) {
      const code = `U+${c.codePointAt(0)?.toString(16).toUpperCase()}`;
      assert.equal(FORBIDDEN_CHARS_RE.test(c), true, code);
      bad(validateStudent({ ...GOOD_STUDENT, first_name: `${c}${c}` }, CTX), 'first_name', H.firstName);
      bad(validateSignup({ ...GOOD_SIGNUP, contact_name: `Sam ${c}` }), 'contact_name', H.contactName);
      bad(validateSignup({ ...GOOD_SIGNUP, org_name: `Demo School${c}` }), 'org_name', H.orgName);
      bad(validateStudent({ ...GOOD_STUDENT, team_name: `Blue${c}` }, CTX), 'team_name', H.team);
      bad(validatePaymentFields({ ...GOOD_PAYMENT, reference: `OMT${c}` }, { today: '2027-01-20' }), 'reference', H.reference);
    }
    // Still allowed: ZWNJ and ZWJ outside names, the emoji presentation selector, accents, Arabic with shadda and tatweel.
    for (const v of ['\u200C', '\u200D', '\uFE0F', '\u00E9', 'e\u0301', 'مُحَمَّـد']) assert.equal(FORBIDDEN_CHARS_RE.test(v), false, v);
  });
  test("phones copied from a phone's contacts: direction marks are removed; other hidden characters get the C8 wording", () => {
    for (const v of ['\u202D+961 3 555 199\u202C', '\u2066+961 3 555 199\u2069', '\u200F+961 3 555 199', '+961\u200E 3 555 199', '\u061C+961 3 555 199']) {
      assert.equal(ok(validateSignup({ ...GOOD_SIGNUP, phone: v })).phone, '+9613555199', JSON.stringify(v));
      assert.equal(ok(validateStudent({ ...GOOD_STUDENT, parent_phone: v }, CTX)).parent_phone, '+9613555199', JSON.stringify(v));
    }
    for (const c of ['\u200B', '\uFEFF', '\u0007', '\t', '\u3164']) {
      bad(validateSignup({ ...GOOD_SIGNUP, phone: `03${c}123456` }), 'phone', H.phone);
      bad(validateStudent({ ...GOOD_STUDENT, parent_phone: `03${c}123456` }, CTX), 'parent_phone', H.parentPhone);
    }
    bad(validateStudent({ ...GOOD_STUDENT, parent_phone: '\u202D\u202C' }, CTX), 'parent_phone', S.parentPhone);
  });
  test('log-in: a username that cannot exist (an e-mail, a space, too short) gets its own sentence; an empty one the old sentence', () => {
    for (const v of ['coach@example.org', 'Kestrel Zero', 'ab', 'x'.repeat(33), 'école']) {
      bad(validateLogin({ username: v, password: 'secret' }), 'username', S.loginUsername);
    }
    for (const v of ['', '   ', undefined, 5]) bad(validateLogin({ username: v, password: 'secret' }), 'username', S.login);
    bad(validateLogin({ username: 'coach@example.org', password: '' }), 'username', S.loginUsername);
  });
  test('a hyphen or an en dash pasted from a word processor becomes "-" in a name (phones review, finding 20)', () => {
    for (const dash of ['\u2010', '\u2011', '\u2013']) {
      assert.equal(ok(validateStudent({ ...GOOD_STUDENT, first_name: `Jean${dash}Paul` }, CTX)).first_name, 'Jean-Paul');
      assert.equal(ok(validateSignup({ ...GOOD_SIGNUP, contact_name: `Anne${dash}Marie Haddad` })).contact_name, 'Anne-Marie Haddad');
    }
  });
});
