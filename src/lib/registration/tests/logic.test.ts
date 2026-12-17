import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ageOn, ageRangeLabel, birthRange, birthRangeText, categoryLabel, categoryRoster, checkEligibility, computeStatement, countStudents,
  dateFromParts, dateParts, duplicateMessage, findDuplicate, findLookalike, fittingCategories, isIsoDate, normTeamName,
  paymentLookalikes, phoneSearchDigits, registrationWindow, sameStudent, searchMatches, sortCategories, sortStudents, studentKey,
  toAsciiDigits, todayIn, addDays, simFeeStopOn, simFeeLastDay, simFeeCentsOf, SIM_FEE_CENTS, SIM_FEE_START_FLOOR, SIM_FEE_FIRST_STOP,
  simFeeStopDay, simFeeReminderFrom, simFeeMayStop, simFeeStopped, simFeeCovered,
} from '@/lib/registration/logic';
import { SEED_CATEGORIES } from '@/lib/registration/seed';
import type { Account, Category, Payment, Student } from '@/lib/registration/types';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SEEDED: Category[] = SEED_CATEGORIES.map((c, i) => ({ id: uuid(100 + i), code: c.code, name: c.name, min_age: c.min_age,
  max_age: c.max_age, price_cents: null, active: true, sort_order: c.sort_order }));
const byCode = (code: string) => SEEDED.find((c) => c.code === code)!;
const CADET_4_5 = byCode('fire-cadet-4-5');
const DRONE = byCode('drone');
const REF = '2027-01-01';

function cat(id: number, name: string, min: number | null, max: number | null, sort = 0, price: number | null = null): Category {
  return { id: uuid(id), code: `c-${id}`, name, min_age: min, max_age: max, price_cents: price, active: true, sort_order: sort };
}
let seq = 0;
function student(p: Partial<Student> & Pick<Student, 'first_name' | 'last_name'>): Student {
  seq += 1;
  return { id: uuid(1000 + seq), account_id: uuid(1), category_id: CADET_4_5.id, date_of_birth: '2022-05-05', team_name: null,
    parent_phone: null, created_at: `2026-12-01T10:00:${String(seq % 60).padStart(2, '0')}.000Z`, updated_at: '2026-12-01T10:00:00.000Z', sim_code: 'TESTCD22', ...p };
}
function payment(p: Partial<Payment>): Payment {
  seq += 1;
  return { id: uuid(5000 + seq), account_id: uuid(1), method: 'omt', amount_cents: 10000, paid_on: '2026-12-01', reference: '',
    receipt_type: 'image/jpeg', status: 'pending', review_note: null, reviewed_at: null, created_at: '2026-12-01T10:00:00.000Z', ...p };
}

describe('ageOn', () => {
  test('the day before, on and after a birthday', () => {
    assert.equal(ageOn('2018-03-05', '2027-03-04'), 8);
    assert.equal(ageOn('2018-03-05', '2027-03-05'), 9);
    assert.equal(ageOn('2018-03-05', '2027-03-06'), 9);
    assert.equal(ageOn('2018-03-05', '2027-01-01'), 8);
  });
  test('29 February: 2016-02-29 is 10 on 2027-02-28 and 11 on 2027-03-01', () => {
    assert.equal(ageOn('2016-02-29', '2027-02-28'), 10);
    assert.equal(ageOn('2016-02-29', '2027-03-01'), 11);
    assert.equal(ageOn('2016-02-29', '2028-02-29'), 12);
  });
});

describe('checkEligibility on 2027-01-01 for Fire Cadet 4–5', () => {
  const ali = (dob: string) => ({ first_name: 'Ali', last_name: 'Haddad', date_of_birth: dob });
  test('2023-01-01 is 4: ok', () => assert.deepEqual(checkEligibility(ali('2023-01-01'), CADET_4_5, REF), { ok: true, age: 4 }));
  test('2023-01-02 is 3: refused with the exact sentence', () => {
    assert.deepEqual(checkEligibility(ali('2023-01-02'), CADET_4_5, REF), { ok: false, age: 3,
      error: 'Ali Haddad is 3 years old on 1 January 2027, so cannot be registered in Fire Cadet 4–5.' });
  });
  test('2021-01-02 is 5: ok', () => assert.deepEqual(checkEligibility(ali('2021-01-02'), CADET_4_5, REF), { ok: true, age: 5 }));
  test('2021-01-01 is 6: refused with the exact sentence', () => {
    const r = checkEligibility(ali('2021-01-01'), CADET_4_5, REF);
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.error, 'Ali Haddad is 6 years old on 1 January 2027, so cannot be registered in Fire Cadet 4–5.');
  });
  test('empty names give "This student"', () => {
    const r = checkEligibility({ first_name: ' ', last_name: '', date_of_birth: '2021-01-01' }, CADET_4_5, REF);
    assert.equal(!r.ok && r.error, 'This student is 6 years old on 1 January 2027, so cannot be registered in Fire Cadet 4–5.');
  });
  test('"1 year old" in the singular', () => {
    const r = checkEligibility(ali('2025-06-01'), CADET_4_5, REF);
    assert.equal(!r.ok && r.error, 'Ali Haddad is 1 year old on 1 January 2027, so cannot be registered in Fire Cadet 4–5.');
  });
  test('Drone accepts ages 0 and 60', () => {
    assert.deepEqual(checkEligibility(ali('2026-06-01'), DRONE, REF), { ok: true, age: 0 });
    assert.deepEqual(checkEligibility(ali('1966-06-01'), DRONE, REF), { ok: true, age: 60 });
  });
  test('min-only and max-only ranges', () => {
    const minOnly = cat(1, 'Fire Chief', 14, null);
    const maxOnly = cat(2, 'Juniors', null, 12);
    assert.equal(checkEligibility(ali('2013-01-01'), minOnly, REF).ok, true);
    const young = checkEligibility(ali('2013-01-02'), minOnly, REF);
    assert.equal(!young.ok && young.error, 'Ali Haddad is 13 years old on 1 January 2027, so cannot be registered in Fire Chief 14+.');
    assert.equal(checkEligibility(ali('2014-01-02'), maxOnly, REF).ok, true);
    const old = checkEligibility(ali('2014-01-01'), maxOnly, REF);
    assert.equal(!old.ok && old.error, 'Ali Haddad is 13 years old on 1 January 2027, so cannot be registered in Juniors up to 12.');
  });
});

describe('labels', () => {
  test('ageRangeLabel for the five shapes', () => {
    assert.equal(ageRangeLabel(4, 5), '4–5');
    assert.equal(ageRangeLabel(7, 7), '7');
    assert.equal(ageRangeLabel(14, null), '14 and over');
    assert.equal(ageRangeLabel(null, 12), 'up to 12');
    assert.equal(ageRangeLabel(null, null), 'all ages');
  });
  test('categoryLabel for the five shapes', () => {
    assert.equal(categoryLabel({ name: 'Fire Cadet', min_age: 4, max_age: 5 }), 'Fire Cadet 4–5');
    assert.equal(categoryLabel({ name: 'Fire Cadet', min_age: 7, max_age: 7 }), 'Fire Cadet 7');
    assert.equal(categoryLabel({ name: 'Fire Chief', min_age: 14, max_age: null }), 'Fire Chief 14+');
    assert.equal(categoryLabel({ name: 'Fire Cadet', min_age: null, max_age: 5 }), 'Fire Cadet up to 5');
    assert.equal(categoryLabel({ name: 'Drone', min_age: null, max_age: null }), 'Drone (all ages)');
  });
  test('the ten seeded categories', () => {
    assert.deepEqual(sortCategories(SEEDED).map(categoryLabel), [
      'Fire Cadet 4–5', 'Fire Cadet 6–7', 'Fire Fighter 8–9', 'Fire Rescue 10–12', 'Fire Rescue 13–15', 'Fire Chief 14–17',
      'MakeX Inspire — Code Courier 8–12', 'MakeX Starter — Signal Rise 11–13', 'Capelli Soccer (all ages)', 'Drone (all ages)',
    ]);
  });
  test('sortCategories: sort_order, then name; a new array', () => {
    const input = [cat(1, 'Beta', null, null, 5), cat(2, 'alpha', null, null, 5), cat(3, 'Zulu', null, null, 1)];
    const sorted = sortCategories(input);
    assert.deepEqual(sorted.map((c) => c.name), ['Zulu', 'alpha', 'Beta']);
    assert.notEqual(sorted, input);
    assert.deepEqual(input.map((c) => c.name), ['Beta', 'alpha', 'Zulu']);
  });
});

describe('birth dates for each category', () => {
  test('birthRange(4, 5, 2027-01-01)', () => {
    assert.deepEqual(birthRange(4, 5, '2027-01-01'), { from: '2021-01-02', to: '2023-01-01' });
    assert.deepEqual(birthRange(null, null, '2027-01-01'), { from: null, to: null });
  });
  test('29 February reference dates', () => {
    assert.deepEqual(birthRange(4, 5, '2028-02-29'), { from: '2022-03-01', to: '2024-02-29' });
    assert.deepEqual(birthRange(3, 3, '2028-02-29'), { from: '2024-03-01', to: '2025-02-28' });
  });
  test('birthRange agrees with checkEligibility on every day 1995–2025 (0 mismatches)', () => {
    const refs = ['2027-01-01', '2027-09-01', '2028-02-29', '2028-03-01'];
    const ranges: [number | null, number | null][] = [[4, 5], [14, null], [null, 12]];
    let mismatches = 0;
    let checked = 0;
    for (const ref of refs) {
      for (const [min, max] of ranges) {
        const c = cat(9, 'Range', min, max);
        const { from, to } = birthRange(min, max, ref);
        const day = new Date(Date.UTC(1995, 0, 1));
        const end = Date.UTC(2025, 11, 31);
        for (; day.getTime() <= end; day.setUTCDate(day.getUTCDate() + 1)) {
          const d = day.toISOString().slice(0, 10);
          const inRange = (from === null || d >= from) && (to === null || d <= to);
          const ok = checkEligibility({ first_name: 'A', last_name: 'B', date_of_birth: d }, c, ref).ok;
          if (inRange !== ok) mismatches += 1;
          checked += 1;
        }
      }
    }
    assert.equal(checked, 4 * 3 * 11323); // 31 years, 8 of them leap years
    assert.equal(mismatches, 0);
  });
  test('birthRangeText for the four shapes', () => {
    assert.equal(birthRangeText(4, 5, REF), 'born 2 January 2021 to 1 January 2023');
    assert.equal(birthRangeText(14, null, REF), 'born 1 January 2013 or before');
    assert.equal(birthRangeText(null, 12, REF), 'born 2 January 2014 or after');
    assert.equal(birthRangeText(null, null, REF), 'any age');
  });
  test('fittingCategories for 2018-03-05 on 2027-01-01', () => {
    const shuffled = [...SEEDED].reverse();
    assert.deepEqual(fittingCategories('2018-03-05', shuffled, REF).map(categoryLabel),
      ['Fire Fighter 8–9', 'MakeX Inspire — Code Courier 8–12', 'Capelli Soccer (all ages)', 'Drone (all ages)']);
  });
});

describe('digits and date parts', () => {
  test('toAsciiDigits', () => {
    assert.equal(toAsciiDigits('٠٣ ١٢٣ ۴۵۶'), '03 123 456');
    assert.equal(toAsciiDigits('abc 12'), 'abc 12');
  });
  test('dateFromParts', () => {
    assert.equal(dateFromParts('5', '3', '2018'), '2018-03-05');
    assert.equal(dateFromParts('٥', '3', '٢٠١٨'), '2018-03-05');
    assert.equal(dateFromParts(' 05 ', '03', '2018'), '2018-03-05');
    assert.equal(dateFromParts('31', '2', '2018'), null);
    assert.equal(dateFromParts('5', '13', '2018'), null);
    assert.equal(dateFromParts('5', '3', '18'), null);
    assert.equal(dateFromParts('0', '3', '2018'), null);
    assert.equal(dateFromParts('', '', ''), null);
  });
  test('dateParts', () => {
    assert.deepEqual(dateParts('2018-03-05'), { day: '5', month: '3', year: '2018' });
    assert.deepEqual(dateParts('2018-12-25'), { day: '25', month: '12', year: '2018' });
  });
});

describe('order of students', () => {
  const cadet = cat(1, 'Fire Cadet', 4, 5, 10);
  const fighter = cat(2, 'Fire Fighter', 8, 9, 30);
  const schoolA: Account = { id: uuid(11), username: 'zeta', org_name: 'Zeta School', org_type: 'school', contact_name: 'A B',
    phone: '03123456', email: 'a@example.org', consent_at: '2026-12-01T00:00:00Z', status: 'approved', status_changed_at: null,
    created_at: '2026-12-01T00:00:00Z', sim_fee_stop_on: null, sim_fee_waived: false, sim_consent_at: null };
  const schoolB: Account = { ...schoolA, id: uuid(12), username: 'alpha', org_name: 'Alpha Club' };
  test('teams together, students without a team last, within a category; category order first', () => {
    const list = [
      student({ first_name: 'Nour', last_name: 'Zein', category_id: fighter.id }),
      student({ first_name: 'Rami', last_name: 'Aoun', category_id: cadet.id }),
      student({ first_name: 'Lea', last_name: 'Saad', category_id: cadet.id, team_name: 'Blue' }),
      student({ first_name: 'Karim', last_name: 'Abi', category_id: cadet.id, team_name: 'red' }),
      student({ first_name: 'Maya', last_name: 'Haddad', category_id: cadet.id, team_name: 'Blue' }),
    ];
    assert.deepEqual(sortStudents(list, [fighter, cadet]).map((s) => s.first_name), ['Maya', 'Lea', 'Karim', 'Rami', 'Nour']);
  });
  test('the school first when accounts are given', () => {
    const list = [
      student({ first_name: 'Ziad', last_name: 'A', account_id: schoolA.id, category_id: cadet.id }),
      student({ first_name: 'Omar', last_name: 'B', account_id: schoolB.id, category_id: fighter.id }),
      student({ first_name: 'Adam', last_name: 'C', account_id: schoolA.id, category_id: cadet.id }),
    ];
    assert.deepEqual(sortStudents(list, [cadet, fighter], [schoolA, schoolB]).map((s) => s.first_name), ['Omar', 'Ziad', 'Adam']);
    assert.deepEqual(sortStudents(list, [cadet, fighter]).map((s) => s.first_name), ['Ziad', 'Adam', 'Omar']);
  });
  test('case and accents are ignored (localeCompare base); ties keep the input order', () => {
    const list = [
      student({ first_name: 'b', last_name: 'éclair' }),
      student({ first_name: 'a', last_name: 'Eclair' }),
      student({ first_name: 'c', last_name: 'eclair' }),
      student({ first_name: 'z', last_name: 'Dupont' }),
    ];
    assert.deepEqual(sortStudents(list, [CADET_4_5]).map((s) => s.first_name), ['z', 'a', 'b', 'c']);
    const tie = [student({ first_name: 'Ali', last_name: 'Haddad' }), student({ first_name: 'ALI', last_name: 'haddad' })];
    assert.deepEqual(sortStudents(tie, [CADET_4_5]).map((s) => s.id), tie.map((s) => s.id));
  });
});

describe('counting, duplicates and look-alikes', () => {
  test('countStudents: a child in two categories counts once, the same names in two schools twice', () => {
    const a = student({ first_name: 'Ali', last_name: 'Haddad', category_id: uuid(101) });
    const b = student({ first_name: ' ali ', last_name: 'HADDAD', category_id: uuid(102) });
    const other = student({ first_name: 'Ali', last_name: 'Haddad', account_id: uuid(2) });
    assert.equal(countStudents([a, b]), 1);
    assert.equal(countStudents([a, b, other]), 2);
    assert.equal(studentKey(a), studentKey(b));
  });
  test('sameStudent ignores case and whitespace, and differs on the date of birth', () => {
    assert.equal(sameStudent({ first_name: 'Jean  Paul', last_name: 'Haddad', date_of_birth: '2018-03-05' },
      { first_name: 'jean paul ', last_name: 'HADDAD', date_of_birth: '2018-03-05' }), true);
    assert.equal(sameStudent({ first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05' },
      { first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-06' }), false);
  });
  test('findDuplicate: same category wins, other category only when multi is off, exceptId is ignored', () => {
    const inCadet = student({ first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05', category_id: uuid(101) });
    const inFighter = student({ first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05', category_id: uuid(102) });
    const candidate = { first_name: 'ALI', last_name: 'haddad', date_of_birth: '2018-03-05', category_id: uuid(101) };
    assert.deepEqual(findDuplicate(candidate, [inFighter, inCadet], false), { kind: 'same_category', existing: inCadet });
    assert.deepEqual(findDuplicate(candidate, [inFighter, inCadet], true), { kind: 'same_category', existing: inCadet });
    assert.equal(findDuplicate(candidate, [inFighter], true), null);
    assert.deepEqual(findDuplicate(candidate, [inFighter], false), { kind: 'other_category', existing: inFighter });
    assert.equal(findDuplicate(candidate, [inCadet], true, inCadet.id), null);
    assert.equal(findDuplicate({ ...candidate, date_of_birth: '2018-03-06' }, [inCadet], false), null);
  });
  test('duplicateMessage: the exact sentences', () => {
    const cats = [cat(101, 'Fire Fighter', 8, 9, 30), cat(102, 'MakeX Inspire — Code Courier', 8, 12, 70)];
    const existing = student({ first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05', category_id: uuid(102) });
    const candidate = { first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05' };
    assert.equal(duplicateMessage({ kind: 'same_category', existing }, candidate, cats),
      'Ali Haddad, born 5 March 2018, is already registered in MakeX Inspire — Code Courier 8–12.');
    assert.equal(duplicateMessage({ kind: 'other_category', existing }, candidate, cats),
      'Ali Haddad, born 5 March 2018, is already registered in MakeX Inspire — Code Courier 8–12. A student can be registered in one category only.');
  });
  test('findLookalike', () => {
    const mohamad = student({ first_name: 'Mohamad', last_name: 'Haddad', date_of_birth: '2018-03-05' });
    const candidate = { first_name: 'Mohammad', last_name: 'Haddad', date_of_birth: '2018-03-05' };
    assert.equal(findLookalike(candidate, [mohamad]), mohamad);
    assert.equal(findLookalike({ ...candidate, date_of_birth: '2018-03-06' }, [mohamad]), null);
    assert.equal(findLookalike({ first_name: 'mohamad', last_name: 'HADDAD', date_of_birth: '2018-03-05' }, [mohamad]), null);
    assert.equal(findLookalike(candidate, [mohamad], mohamad.id), null);
    assert.equal(findLookalike({ first_name: 'Rami', last_name: 'Saad', date_of_birth: '2018-03-05' }, [mohamad]), null);
  });
  test('paymentLookalikes', () => {
    const p = payment({ account_id: uuid(1), reference: ' OMT-123 ' });
    const otherSchool = payment({ account_id: uuid(2), reference: 'omt-123', amount_cents: 999 });
    assert.deepEqual(paymentLookalikes(p, [p, otherSchool]), [{ kind: 'same_reference', other: otherSchool }]);
    const q = payment({ account_id: uuid(1), reference: '', amount_cents: 5000, paid_on: '2026-12-03' });
    const sameDay = payment({ account_id: uuid(1), reference: 'TR-9', amount_cents: 5000, paid_on: '2026-12-03' });
    assert.deepEqual(paymentLookalikes(q, [q, sameDay]), [{ kind: 'same_amount_date', other: sameDay }]);
    const r1 = payment({ account_id: uuid(1), reference: 'A-1', amount_cents: 5000, paid_on: '2026-12-03' });
    const r2 = payment({ account_id: uuid(1), reference: 'B-2', amount_cents: 5000, paid_on: '2026-12-03' });
    assert.deepEqual(paymentLookalikes(r1, [r1, r2]), []);
    const elsewhere = payment({ account_id: uuid(3), reference: '', amount_cents: 5000, paid_on: '2026-12-03' });
    assert.deepEqual(paymentLookalikes(q, [elsewhere]), []);
  });
});

describe('students by category (the school\'s Overview)', () => {
  const cadet = cat(1, 'Fire Cadet', 4, 5, 10);
  const closed = { ...cat(2, 'Old Cup', null, null, 20), active: false };
  const fighter = cat(3, 'Fire Fighter', 8, 9, 30);
  const empty = cat(4, 'Empty', null, null, 5);
  const ali = { first_name: 'Ali', last_name: 'Haddad', date_of_birth: '2018-03-05' };

  test('normTeamName: trimmed, inner spaces collapsed, case ignored; no name or a blank one is ""', () => {
    assert.equal(normTeamName('  Blue   Team '), 'blue team');
    assert.equal(normTeamName('BLUE\tteam'), 'blue team');
    assert.equal(normTeamName('Blue Team'), normTeamName('blue  TEAM'));
    assert.equal(normTeamName('Équipe'), 'équipe', 'accents are kept');
    assert.equal(normTeamName(null), '');
    assert.equal(normTeamName(''), '');
    assert.equal(normTeamName('   '), '');
  });

  test('categories in category order, only those with students; an inactive one with students is kept', () => {
    const list = [
      student({ first_name: 'Nour', last_name: 'Zein', category_id: fighter.id, team_name: 'Comets' }),
      student({ first_name: 'Rami', last_name: 'Aoun', category_id: closed.id }),
      student({ first_name: 'Lea', last_name: 'Saad', category_id: cadet.id, team_name: 'Blue' }),
      student({ first_name: 'Omar', last_name: 'Kassab', category_id: uuid(999), team_name: 'Ghosts' }), // unknown category
    ];
    const r = categoryRoster(list, [fighter, empty, closed, cadet]);
    assert.deepEqual(r.rows.map((row) => row.label), ['Fire Cadet 4–5', 'Old Cup (all ages)', 'Fire Fighter 8–9']);
    assert.deepEqual(r.rows.map((row) => row.category_id), [cadet.id, closed.id, fighter.id]);
    assert.equal(r.registrations, 3, 'the student of an unknown category is left out, as in computeStatement');
  });

  test('teams: names compared without case and extra spaces, first-seen spelling, sorted; null and blank names are no team', () => {
    const list = [
      student({ first_name: 'A', last_name: 'One', category_id: cadet.id, team_name: 'Red' }),
      student({ first_name: 'B', last_name: 'Two', category_id: cadet.id, team_name: '  green   team ' }),
      student({ first_name: 'C', last_name: 'Three', category_id: cadet.id, team_name: 'RED' }),
      student({ first_name: 'D', last_name: 'Four', category_id: cadet.id, team_name: 'Green Team' }),
      student({ first_name: 'E', last_name: 'Five', category_id: cadet.id, team_name: null }),
      student({ first_name: 'F', last_name: 'Six', category_id: cadet.id, team_name: '' }),
      student({ first_name: 'G', last_name: 'Seven', category_id: cadet.id, team_name: '   ' }),
      student({ first_name: 'H', last_name: 'Eight', category_id: cadet.id, team_name: 'alpha' }),
    ];
    assert.deepEqual(categoryRoster(list, [cadet]).rows, [
      { category_id: cadet.id, label: 'Fire Cadet 4–5', students: 8, teams: ['alpha', 'green team', 'Red'], without_team: 3 },
    ]);
  });

  test('the same team name in two categories is two teams; totals add the rows up; a child in two categories counts once', () => {
    const list = [
      student({ ...ali, category_id: cadet.id, team_name: 'Blue' }),
      student({ ...ali, first_name: ' ali ', category_id: fighter.id, team_name: 'blue' }), // the same child
      student({ first_name: 'Maya', last_name: 'Haddad', category_id: fighter.id, team_name: 'Blue' }),
      student({ first_name: 'Karim', last_name: 'Abi', category_id: fighter.id }),
    ];
    const { rows, ...totals } = categoryRoster(list, [cadet, fighter]);
    assert.deepEqual(rows.map((row) => [row.students, row.teams, row.without_team]), [[1, ['Blue'], 0], [3, ['blue'], 1]]);
    assert.deepEqual(totals, { registrations: 4, students: 3, teams: 2, without_team: 1, in_several_categories: [2] });
  });

  test('in_several_categories: the number of categories of each child in more than one, ascending', () => {
    const three = [cadet, closed, fighter].map((c) => student({ ...ali, category_id: c.id }));
    const two = [cadet, fighter].map((c) => student({ first_name: 'Maya', last_name: 'Saad', category_id: c.id }));
    const r = categoryRoster([...three, ...two, student({ first_name: 'Rami', last_name: 'Aoun', category_id: cadet.id })], [cadet, closed, fighter]);
    assert.deepEqual(r.in_several_categories, [2, 3]);
    assert.equal(r.registrations, 6);
    assert.equal(r.students, 3);
  });

  test('no students: no rows and zero totals', () => {
    assert.deepEqual(categoryRoster([], [cadet, fighter]),
      { rows: [], registrations: 0, students: 0, teams: 0, without_team: 0, in_several_categories: [] });
  });
});

describe('search', () => {
  test('phone queries find +9613123456', () => {
    for (const q of ['+961 3 123 456', '03 123 456', '3123456', '00961 3 123 456', '٠٣ ١٢٣ ٤٥٦']) {
      assert.equal(searchMatches(q, [], ['+9613123456']), true, q);
    }
    assert.equal(phoneSearchDigits('+961 3 123 456'), '3123456');
    assert.equal(phoneSearchDigits('03 123 456'), '3123456');
  });
  test('a 2-digit query does not use the phone rule', () => {
    assert.equal(searchMatches('31', [], ['+9613123456']), false);
    assert.equal(searchMatches('312', [], ['+9613123456']), true);
  });
  test('the text search ignores case; an empty query matches everything', () => {
    assert.equal(searchMatches('saint', ['École Saint-Joseph'], []), true);
    assert.equal(searchMatches('JOSEPH', ['École Saint-Joseph'], []), true);
    assert.equal(searchMatches('beirut', ['École Saint-Joseph'], []), false);
    assert.equal(searchMatches('   ', [], []), true);
  });
});

describe('computeStatement', () => {
  const p50 = cat(1, 'Fifty', null, null, 10, 5000);
  const p80 = cat(2, 'Eighty', null, null, 20, 8000);
  const none = cat(3, 'Unpriced', null, null, 15, null);
  const cats = [p80, none, p50];
  const regs = [p50.id, p50.id, p80.id, none.id, none.id, none.id].map((category_id) => ({ category_id }));
  test('two priced categories and one unpriced: only priced ones count; lines in sort order', () => {
    const s = computeStatement(regs, cats, []);
    assert.equal(s.due_cents, 18000);
    assert.equal(s.unpriced_students, 3);
    assert.equal(s.unpriced_categories, 1);
    assert.equal(s.students, 6);
    assert.deepEqual(s.lines, [
      { category_id: p50.id, label: 'Fifty (all ages)', students: 2, price_cents: 5000, amount_cents: 10000 },
      { category_id: none.id, label: 'Unpriced (all ages)', students: 3, price_cents: null, amount_cents: null },
      { category_id: p80.id, label: 'Eighty (all ages)', students: 1, price_cents: 8000, amount_cents: 8000 },
    ]);
  });
  test('pending and rejected payments leave the balance unchanged', () => {
    const s = computeStatement(regs, cats, [
      { amount_cents: 10000, status: 'verified' }, { amount_cents: 5000, status: 'pending' }, { amount_cents: 7000, status: 'rejected' },
    ]);
    assert.equal(s.verified_cents, 10000);
    assert.equal(s.pending_cents, 5000);
    assert.equal(s.rejected_cents, 7000);
    assert.equal(s.balance_cents, 8000);
  });
  test('an overpaid school has a negative balance', () => {
    assert.equal(computeStatement(regs, cats, [{ amount_cents: 20000, status: 'verified' }]).balance_cents, -2000);
  });
  test('no students gives zero lines', () => {
    const s = computeStatement([], cats, []);
    assert.deepEqual(s, { lines: [], students: 0, due_cents: 0, access_cents: 0, unpriced_students: 0, unpriced_categories: 0,
      verified_cents: 0, pending_cents: 0, rejected_cents: 0, balance_cents: 0 });
  });
  // Decision C1: USD 20 per club in all cases, deducted from the registration fees if the club registers students,
  // otherwise the price of simulator access. So a club pays at least USD 20: the total is never under it.
  test('the simulator fee is the least a club pays: it is the price of access with no student, and deducted from the fees', () => {
    const none0 = computeStatement([], cats, [], SIM_FEE_CENTS);
    assert.deepEqual([none0.due_cents, none0.access_cents, none0.balance_cents, none0.lines.length], [2000, 2000, 2000, 0]);
    const paid = computeStatement([], cats, [{ amount_cents: 2000, status: 'verified' }], SIM_FEE_CENTS);
    assert.deepEqual([paid.due_cents, paid.balance_cents], [2000, 0], 'USD 20 paid: nothing left, not overpaid');
    const fees = computeStatement(regs, cats, [], SIM_FEE_CENTS);
    assert.deepEqual([fees.due_cents, fees.access_cents], [18000, 0], 'deducted: fees of USD 180 stay USD 180');
    const small = computeStatement([{ category_id: p50.id }], [{ ...p50, price_cents: 1500 }], [], SIM_FEE_CENTS);
    assert.deepEqual([small.due_cents, small.access_cents, small.balance_cents], [2000, 500, 2000], 'fees under USD 20: USD 20');
    const unpriced = computeStatement([{ category_id: none.id }], cats, [], SIM_FEE_CENTS);
    assert.deepEqual([unpriced.due_cents, unpriced.access_cents], [0, 0], 'registered students without a price: to be announced, as before');
    assert.equal(computeStatement([], cats, []).due_cents, 0, 'no fee (waived, or not approved): as before');
  });
  test('simFeeCentsOf: USD 20 for an approved or suspended account, never when waived', () => {
    const a = (over: Partial<Pick<Account, 'status' | 'sim_fee_stop_on' | 'sim_fee_waived'>>) =>
      ({ status: 'approved' as const, sim_fee_stop_on: null, sim_fee_waived: false, ...over });
    assert.equal(simFeeCentsOf(a({})), 2000);
    assert.equal(simFeeCentsOf(a({ sim_fee_stop_on: '2026-12-19' })), 2000);
    assert.equal(simFeeCentsOf(a({ sim_fee_waived: true })), 0);
    assert.equal(simFeeCentsOf(a({ status: 'pending' })), 0);
    assert.equal(simFeeCentsOf(a({ status: 'rejected' })), 0);
    assert.equal(simFeeCentsOf(a({ status: 'suspended', sim_fee_stop_on: '2026-12-19' })), 2000, 'suspended after approval: still owed');
  });
  test('students of an unknown category are ignored', () => {
    assert.equal(computeStatement([{ category_id: uuid(999) }], cats, []).students, 0);
  });
});

describe('registrationWindow', () => {
  const today = '2027-01-20';
  test('open with no date', () => {
    assert.deepEqual(registrationWindow({ registration_open: true, closing_date: null }, today),
      { open: true, reason: 'open', closing_date: null, today });
  });
  test('closing date in the future, today (still open) and yesterday', () => {
    assert.equal(registrationWindow({ registration_open: true, closing_date: '2027-02-01' }, today).open, true);
    assert.deepEqual(registrationWindow({ registration_open: true, closing_date: today }, today),
      { open: true, reason: 'open', closing_date: today, today });
    assert.deepEqual(registrationWindow({ registration_open: true, closing_date: '2027-01-19' }, today),
      { open: false, reason: 'past_closing_date', closing_date: '2027-01-19', today });
  });
  test('registration_open: false wins', () => {
    assert.deepEqual(registrationWindow({ registration_open: false, closing_date: '2027-01-19' }, today),
      { open: false, reason: 'closed', closing_date: '2027-01-19', today });
  });
});

describe('dates', () => {
  test('todayIn uses Beirut', () => {
    assert.equal(todayIn(new Date('2026-12-02T22:30:00Z')), '2026-12-03');
    assert.equal(todayIn(new Date('2026-07-02T20:59:00Z')), '2026-07-02');
    assert.equal(todayIn(new Date('2026-12-02T22:30:00Z'), 'UTC'), '2026-12-02');
  });
  test('isIsoDate', () => {
    assert.equal(isIsoDate('2027-02-28'), true);
    assert.equal(isIsoDate('2028-02-29'), true);
    assert.equal(isIsoDate('2027-02-29'), false);
    assert.equal(isIsoDate('2027-02-30'), false);
    assert.equal(isIsoDate('2027-2-3'), false);
    assert.equal(isIsoDate('2027-13-01'), false);
    assert.equal(isIsoDate(' 2027-01-01'), false);
    assert.equal(isIsoDate('0000-01-01'), false, 'Postgres has no year 0 (data review, finding 8)');
    assert.equal(isIsoDate('0001-01-01'), true);
  });
});

describe('simulator fee dates (simulator sign-up, step 1)', () => {
  test('addDays crosses months, years and 29 February', () => {
    assert.equal(addDays('2026-12-18', 1), '2026-12-19');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2027-01-01', -1), '2026-12-31');
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
    assert.equal(addDays('2028-03-01', -1), '2028-02-29');
    assert.equal(addDays('2026-12-12', 7), '2026-12-19');
    assert.equal(addDays('2026-12-12', 0), '2026-12-12');
  });
  test('the fee is 20.00 and the dates are fixed: no code stops before Monday 4 January 2027', () => {
    assert.equal(SIM_FEE_CENTS, 2000);
    assert.equal(SIM_FEE_START_FLOOR, '2026-12-12');
    assert.equal(SIM_FEE_FIRST_STOP, '2027-01-04');
    assert.equal(new Date(`${SIM_FEE_FIRST_STOP}T12:00:00Z`).getUTCDay(), 1, 'a Monday');
  });
  test('simFeeStopOn: 7 days after the approval day, never before 19 December 2026', () => {
    assert.equal(simFeeStopOn('2026-12-01'), '2026-12-19');
    assert.equal(simFeeStopOn('2026-12-11'), '2026-12-19');
    assert.equal(simFeeStopOn('2026-12-12'), '2026-12-19');
    assert.equal(simFeeStopOn('2026-12-13'), '2026-12-20');
    assert.equal(simFeeStopOn('2026-12-28'), '2027-01-04');
  });
  // Step 2A: the dates of the reminder and of the stop.
  const clock = (stop: string | null, changed: string | null = '2026-12-20T08:00:00Z', created = '2026-12-01T08:00:00Z') =>
    ({ sim_fee_stop_on: stop, status_changed_at: changed, created_at: created });
  test('simFeeStopDay: the date of the row, never before 4 January 2027', () => {
    assert.equal(simFeeStopDay(clock('2026-12-19')), '2027-01-04', 'approved by 12 December');
    assert.equal(simFeeStopDay(clock('2027-01-03')), '2027-01-04', 'approved on 27 December');
    assert.equal(simFeeStopDay(clock('2027-01-04')), '2027-01-04', 'approved on 28 December');
    assert.equal(simFeeStopDay(clock('2027-01-05')), '2027-01-05', 'approved on 29 December: its own 7 days');
    assert.equal(simFeeStopDay(clock('2027-02-10')), '2027-02-10');
  });
  test('simFeeStopDay without a date (the write failed at approval): 7 days after the Beirut day of the approval, else of the sign-up', () => {
    assert.equal(simFeeStopDay(clock(null, '2027-01-10T08:00:00Z')), '2027-01-17');
    assert.equal(simFeeStopDay(clock(null, '2027-01-10T22:30:00Z')), '2027-01-18', 'after 00:00 in Beirut: the next day');
    assert.equal(simFeeStopDay(clock(null, '2026-12-20T08:00:00Z')), '2027-01-04');
    assert.equal(simFeeStopDay(clock(null, null, '2027-01-20T08:00:00Z')), '2027-01-27', 'no status change: the sign-up');
    assert.equal(simFeeStopDay(clock(null, 'not a date')), '2027-01-04', 'a broken timestamp never throws');
  });
  test('simFeeLastDay: the day before the stop day, Sunday 3 January 2027 at the earliest', () => {
    assert.equal(simFeeLastDay(clock('2026-12-19')), '2027-01-03');
    assert.equal(simFeeLastDay(clock('2027-01-05')), '2027-01-04');
    assert.equal(simFeeLastDay(clock('2027-03-01')), '2027-02-28');
    assert.equal(simFeeLastDay(clock(null, '2027-01-10T08:00:00Z')), '2027-01-16');
  });
  test('simFeeReminderFrom: day 5 after the approval, from the date of the row (not moved to January)', () => {
    assert.equal(simFeeReminderFrom(clock('2026-12-19')), '2026-12-17', 'approved by 12 December: shown from the release');
    assert.equal(simFeeReminderFrom(clock('2027-01-04')), '2027-01-02');
    assert.equal(simFeeReminderFrom(clock('2027-01-20')), '2027-01-18');
    assert.equal(simFeeReminderFrom(clock(null, '2027-01-10T08:00:00Z')), '2027-01-15');
  });
  test('simFeeMayStop and simFeeStopped: from the stop day, while the fee is owed and less than USD 20 is verified', () => {
    const acc = (over: Partial<Pick<Account, 'status' | 'sim_fee_stop_on' | 'sim_fee_waived'>> = {}) =>
      ({ ...clock('2026-12-19'), status: 'approved' as const, sim_fee_waived: false, ...over });
    assert.equal(simFeeMayStop(acc(), '2027-01-03'), false, 'the last day');
    assert.equal(simFeeMayStop(acc(), '2027-01-04'), true, 'the stop day');
    assert.equal(simFeeMayStop(acc(), '2027-06-01'), true);
    assert.equal(simFeeMayStop(acc({ sim_fee_waived: true }), '2027-06-01'), false, "the organiser's account");
    assert.equal(simFeeMayStop(acc({ status: 'pending' }), '2027-06-01'), false);
    assert.equal(simFeeMayStop(acc({ status: 'suspended' }), '2027-06-01'), true, 'suspended: owed (its codes are paused anyway)');
    assert.equal(simFeeMayStop(acc({ sim_fee_stop_on: '2027-01-20' }), '2027-01-19'), false);
    assert.equal(simFeeMayStop(acc({ sim_fee_stop_on: '2027-01-20' }), '2027-01-20'), true);
    assert.equal(simFeeStopped(acc(), 0, '2027-01-04'), true);
    assert.equal(simFeeStopped(acc(), 1999, '2027-01-04'), true, 'one cent short');
    assert.equal(simFeeStopped(acc(), 2000, '2027-01-04'), false);
    assert.equal(simFeeStopped(acc(), 0, '2027-01-03'), false);
    assert.equal(simFeeStopped(acc({ sim_fee_waived: true }), 0, '2027-01-04'), false);
    assert.equal(simFeeCovered(acc(), 2000), true);
  });
});
