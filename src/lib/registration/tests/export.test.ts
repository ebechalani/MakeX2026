import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { exportFileName, exportSheets, fileSlug, sheetName, STUDENT_SHEET_WIDTHS, studentSheet } from '@/lib/registration/export';
import { formatDateTime } from '@/lib/registration/format';
import { SEED_CATEGORIES } from '@/lib/registration/seed';
import type { Account, Category, Settings, Student } from '@/lib/registration/types';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CATS: Category[] = SEED_CATEGORIES.map((c, i) => ({ id: uuid(100 + i), code: c.code, name: c.name, min_age: c.min_age,
  max_age: c.max_age, price_cents: i === 0 ? 5000 : null, active: true, sort_order: c.sort_order }));
const cat = (code: string) => CATS.find((c) => c.code === code)!;
const SETTINGS: Settings = { registration_open: true, closing_date: null, reference_date: '2027-01-01', currency: 'USD',
  allow_multi_category: true, bank_details: '', omt_details: '', whish_details: '', contact_details: '', updated_at: '2026-12-01T00:00:00Z' };
const ZETA: Account = { id: uuid(1), username: 'zeta', org_name: 'Zeta School', org_type: 'school', contact_name: 'Sam Coach',
  phone: '+9613123456', email: 'zeta@example.org', consent_at: '2026-12-01T00:00:00Z', status: 'approved', status_changed_at: null,
  created_at: '2026-12-01T00:00:00Z', sim_fee_stop_on: null, sim_fee_waived: false, sim_consent_at: null };
const ALPHA: Account = { ...ZETA, id: uuid(2), username: 'alpha', org_name: 'Alpha Club', org_type: 'club', contact_name: 'Lee Trainer',
  phone: '03123456', status: 'pending' };
let n = 0;
function student(p: Partial<Student> & Pick<Student, 'first_name' | 'last_name' | 'account_id' | 'category_id'>): Student {
  n += 1;
  return { id: uuid(1000 + n), date_of_birth: '2022-05-05', team_name: null, parent_phone: null,
    created_at: `2026-12-01T10:${String(n).padStart(2, '0')}:00.000Z`, updated_at: '2026-12-01T10:00:00.000Z', sim_code: 'TESTCD22', ...p };
}
const CADET = cat('fire-cadet-4-5').id;
const FIGHTER = cat('fire-fighter-8-9').id;
const STUDENTS = [
  student({ first_name: 'Nour', last_name: 'Zein', account_id: ZETA.id, category_id: FIGHTER, date_of_birth: '2018-03-05', team_name: '=1+1' }),
  student({ first_name: 'Rami', last_name: 'Aoun', account_id: ZETA.id, category_id: CADET }),
  student({ first_name: 'Lea', last_name: 'Saad', account_id: ZETA.id, category_id: CADET, team_name: 'Blue', parent_phone: '+9613000000' }),
  student({ first_name: 'Maya', last_name: 'Haddad', account_id: ZETA.id, category_id: CADET, team_name: 'Blue' }),
  student({ first_name: 'Omar', last_name: 'Khalil', account_id: ALPHA.id, category_id: FIGHTER, date_of_birth: '2018-01-01' }),
];
const HEADER = ['School or club', 'Type', 'Account status', 'Contact person', 'Contact phone', 'Category', 'Team name', 'Last name',
  'First name', 'Date of birth', 'Age on 1 January 2027', 'Parent or guardian phone', 'Added on'];

describe('studentSheet', () => {
  const rows = studentSheet(STUDENTS, [ZETA, ALPHA], CATS, SETTINGS);
  test('the header row is exact: the date in the age header, no price column', () => {
    assert.deepEqual(rows[0], HEADER);
    assert.equal(rows[0].some((h) => /price|amount/i.test(String(h))), false);
    assert.equal(STUDENT_SHEET_WIDTHS.length, HEADER.length);
  });
  test('rows: school, category, team (no team last), last name, first name', () => {
    assert.deepEqual(rows.slice(1).map((r) => `${r[0]}|${r[5]}|${r[6]}|${r[7]}`), [
      'Alpha Club|Fire Fighter 8–9||Khalil',
      'Zeta School|Fire Cadet 4–5|Blue|Haddad',
      'Zeta School|Fire Cadet 4–5|Blue|Saad',
      'Zeta School|Fire Cadet 4–5||Aoun',
      'Zeta School|Fire Fighter 8–9|=1+1|Zein',
    ]);
  });
  test('a full row: labels, the age as a number, the Beirut time', () => {
    const lea = rows.find((r) => r[8] === 'Lea')!;
    assert.deepEqual(lea, ['Zeta School', 'School', 'Approved', 'Sam Coach', '+9613123456', 'Fire Cadet 4–5', 'Blue', 'Saad', 'Lea',
      '2022-05-05', 4, '+9613000000', formatDateTime(STUDENTS[2].created_at)]);
    const omar = rows.find((r) => r[8] === 'Omar')!;
    assert.equal(omar[1], 'Club');
    assert.equal(omar[2], 'Pending');
    assert.equal(typeof omar[10], 'number');
    assert.equal(omar[10], 9);
  });
});

describe('exportSheets', () => {
  test('no category filter: All, then one sheet per category with students, in category order', () => {
    const sheets = exportSheets(STUDENTS, [ZETA, ALPHA], CATS, SETTINGS, null);
    assert.deepEqual(sheets.map((s) => s.name), ['All', 'Fire Cadet 4-5', 'Fire Fighter 8-9']);
    assert.deepEqual(sheets.map((s) => s.rows.length - 1), [5, 3, 2]);
    assert.ok(sheets.every((s) => s.rows[0].join() === HEADER.join()));
  });
  test('a category filter: one sheet named after the category', () => {
    const sheets = exportSheets(STUDENTS, [ZETA, ALPHA], CATS, SETTINGS, FIGHTER);
    assert.deepEqual(sheets.map((s) => s.name), ['Fire Fighter 8-9']);
    assert.deepEqual(sheets[0].rows.slice(1).map((r) => r[8]), ['Omar', 'Nour']);
  });
  test('two categories with the same label get distinct sheet names', () => {
    const twin: Category = { ...cat('fire-cadet-4-5'), id: uuid(900), code: 'fire-cadet-4-5-b', sort_order: 11 };
    const list = [...STUDENTS, student({ first_name: 'Tia', last_name: 'Abi', account_id: ZETA.id, category_id: twin.id })];
    const names = exportSheets(list, [ZETA, ALPHA], [...CATS, twin], SETTINGS, null).map((s) => s.name);
    assert.deepEqual(names, ['All', 'Fire Cadet 4-5', 'Category 1', 'Fire Fighter 8-9']);
  });
});

describe('sheet and file names', () => {
  test('sheetName', () => {
    assert.equal(sheetName('MakeX Inspire — Code Courier 8–12', new Set()), 'Inspire - Code Courier 8-12');
    assert.equal(sheetName('A/B?C [D]: E*F\\G', new Set()), 'ABC D EFG');
    assert.equal(sheetName('Fire Cadet 4–5', new Set(['Fire Cadet 4-5'])), 'Category 1');
    assert.equal(sheetName('fire cadet 4–5', new Set(['Fire Cadet 4-5', 'Category 1'])), 'Category 2');
    assert.equal(sheetName('[]?', new Set()), 'Category 1');
    assert.equal(sheetName('All', new Set(['All'])), 'Category 1');
    const long = sheetName('A very long category name that does not fit in a sheet tab', new Set());
    assert.ok(long.length <= 31, long);
    assert.equal(long, 'A very long category name that');
    for (const c of CATS) assert.ok(sheetName(c.name.repeat(4), new Set()).length <= 31);
  });
  test('exportFileName and fileSlug', () => {
    assert.equal(exportFileName('2027-01-20'), 'MakeX_2027_all-categories_2027-01-20.xlsx');
    assert.equal(exportFileName('2027-01-20', 'fire-cadet-4-5', 'École Saint-Joseph'),
      'MakeX_2027_fire-cadet-4-5_ecole-saint-joseph_2027-01-20.xlsx');
    assert.equal(exportFileName('2027-01-20', undefined, 'Zeta School'), 'MakeX_2027_all-categories_zeta-school_2027-01-20.xlsx');
    // Correctness review of the pages, finding 5: a search or "Approved accounts only" gives the file another name.
    assert.equal(exportFileName('2027-01-20', undefined, undefined, true), 'MakeX_2027_all-categories_filtered_2027-01-20.xlsx');
    assert.equal(exportFileName('2027-01-20', 'fire-cadet-4-5', 'Zeta School', true), 'MakeX_2027_fire-cadet-4-5_zeta-school_filtered_2027-01-20.xlsx');
    assert.equal(exportFileName('2027-01-20', 'fire-cadet-4-5', undefined, false), 'MakeX_2027_fire-cadet-4-5_2027-01-20.xlsx');
    assert.equal(fileSlug('مدرسة'), 'school');
    // Final review, finding 22: an Arabic-only school name falls back to the account's username, not to "school".
    assert.equal(exportFileName('2027-01-20', undefined, 'مدرسة', false, 'kestrel.zero'), 'MakeX_2027_all-categories_kestrel-zero_2027-01-20.xlsx');
    assert.equal(exportFileName('2027-01-20', 'fire-cadet-4-5', 'Zeta School', false, 'zeta.club'), 'MakeX_2027_fire-cadet-4-5_zeta-school_2027-01-20.xlsx');
    assert.equal(exportFileName('2027-01-20', undefined, 'مدرسة'), 'MakeX_2027_all-categories_school_2027-01-20.xlsx');
    assert.equal(fileSlug('  --Al-Amal  Club!! '), 'al-amal-club');
    assert.ok(fileSlug('x'.repeat(30) + ' ' + 'y'.repeat(30)).length <= 40);
  });
});

test('xlsx keeps a team name "=1+1" as a text cell, never a formula', () => {
  const ws = XLSX.utils.aoa_to_sheet([['Team name'], ['=1+1']]);
  const cell = ws.A2 as XLSX.CellObject;
  assert.equal(cell.t, 's');
  assert.equal(cell.v, '=1+1');
  assert.equal('f' in cell, false);
  const wb = XLSX.utils.book_new();
  for (const s of exportSheets(STUDENTS, [ZETA, ALPHA], CATS, SETTINGS, null)) {
    const sheet = XLSX.utils.aoa_to_sheet(s.rows);
    sheet['!cols'] = STUDENT_SHEET_WIDTHS.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, sheet, s.name);
  }
  assert.deepEqual(wb.SheetNames, ['All', 'Fire Cadet 4-5', 'Fire Fighter 8-9']);
});
