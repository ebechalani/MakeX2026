import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SETTINGS, SEED_CATEGORIES } from '@/lib/registration/seed';

// npm test runs at the repository root.
const SQL = readFileSync(join(process.cwd(), 'supabase', 'registration-2027.sql'), 'utf8');

const ROWS = [
  { code: 'fire-cadet-4-5', name: 'Fire Cadet', min_age: 4, max_age: 5, sort_order: 10 },
  { code: 'fire-cadet-6-7', name: 'Fire Cadet', min_age: 6, max_age: 7, sort_order: 20 },
  { code: 'fire-fighter-8-9', name: 'Fire Fighter', min_age: 8, max_age: 9, sort_order: 30 },
  { code: 'fire-rescue-10-12', name: 'Fire Rescue', min_age: 10, max_age: 12, sort_order: 40 },
  { code: 'fire-rescue-13-15', name: 'Fire Rescue', min_age: 13, max_age: 15, sort_order: 50 },
  { code: 'fire-chief-14-17', name: 'Fire Chief', min_age: 14, max_age: 17, sort_order: 60 },
  { code: 'inspire-code-courier', name: 'MakeX Inspire — Code Courier', min_age: 8, max_age: 12, sort_order: 70 },
  { code: 'starter-signal-rise', name: 'MakeX Starter — Signal Rise', min_age: 11, max_age: 13, sort_order: 80 },
  { code: 'capelli-soccer', name: 'Capelli Soccer', min_age: null, max_age: null, sort_order: 90 },
  { code: 'drone', name: 'Drone', min_age: null, max_age: null, sort_order: 100 },
];

test('SEED_CATEGORIES are the ten rows of design 2.2', () => {
  assert.deepEqual(SEED_CATEGORIES, ROWS);
});

test('the seed in supabase/registration-2027.sql parses to the same rows', () => {
  const re = /^\s*\('([a-z0-9-]+)', '([^']+)', (NULL|\d+), (NULL|\d+), (\d+)\),?$/gm;
  const age = (v: string) => (v === 'NULL' ? null : Number(v));
  const parsed = [...SQL.matchAll(re)].map((m) => ({ code: m[1], name: m[2], min_age: age(m[3]), max_age: age(m[4]), sort_order: Number(m[5]) }));
  assert.deepEqual(parsed, ROWS);
  assert.deepEqual(parsed, [...SEED_CATEGORIES]);
});

test('DEFAULT_SETTINGS', () => {
  assert.deepEqual(DEFAULT_SETTINGS, { registration_open: true, closing_date: null, reference_date: '2027-01-01', currency: 'USD',
    allow_multi_category: true, bank_details: '', omt_details: '', whish_details: '', contact_details: '' });
});

test('the SQL file holds the same defaults and limits', () => {
  for (const s of ["'2027-01-01'", "'USD'", '4194304', 'contact_details']) assert.ok(SQL.includes(s), s);
});
