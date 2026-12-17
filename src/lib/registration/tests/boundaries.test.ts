// What the files of the new section may contain and import (design 6.2, boundaries.test.ts). "The new section" is
// src/app/registration/**, src/app/api/registration/** and src/lib/registration/**, without src/lib/registration/tests/**.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd(); // npm test runs in the repository folder
const PAGES = 'src/app/registration';
const API = 'src/app/api/registration';
const LIB = 'src/lib/registration';
const SERVER = 'src/lib/registration/server';
const TESTS = 'src/lib/registration/tests';

const posix = (p: string) => p.split(sep).join('/');

/** Every .ts/.tsx/.js/.mjs file under a folder of the repository (none when the folder does not exist yet). */
function filesUnder(dir: string): string[] {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return [];
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name)) out.push(posix(relative(ROOT, p)));
    }
  };
  walk(abs);
  return out.sort();
}
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
const inside = (file: string, dir: string) => file === dir || file.startsWith(`${dir}/`);

const SECTION = [...filesUnder(PAGES), ...filesUnder(API), ...filesUnder(LIB)].filter((f) => !inside(f, TESTS));
const SECTION_AND_TESTS = [...SECTION, ...filesUnder(TESTS)];

/** The module specifiers a file imports, re-exports or requires. */
function specifiers(source: string): string[] {
  const out: string[] = [];
  const re = /(?:^|[^\w.$])(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|(?:^|[^\w.$])import\s*['"]([^'"]+)['"]|(?:^|[^\w.$])import\s*\(\s*['"]([^'"]+)['"]\s*\)|(?:^|[^\w.$])require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const m of source.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
  return out;
}

// The patterns of 6.2, each checked below against a sample it must catch and one it must not.
const NO_STORAGE = /\b(sessionStorage|localStorage|createBrowserClient)\b/;
const NO_HTML = /dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML|document\.write/;
const QUERY_RULES: [string, RegExp][] = [
  ['.or(', /\.or\(/], ['.ilike(', /\.ilike\(/], ['.like(', /\.like\(/], ['.textSearch(', /\.textSearch\(/], ['.rpc(', /\.rpc\(/],
  ['string form of .filter', /\.filter\(\s*['"\x60]/], ['error.details', /error\.details/], ['error.hint', /error\.hint/],
  ['Object.assign(', /Object\.assign\(/], ['spread of body, row or fields', /\.\.\.(body|row|fields)\b/],
];
const ADMIN_LITERAL = /REGISTRATION_ADMIN_PASSWORD\s*[:=]\s*(['"\x60])[^'"\x60]{16,}\1/;
// Simulator sign-up (design 13.1): no file sets the check secret to a real-looking literal of 32 or more characters.
const SIM_SECRET_LITERAL = /SIMULATOR_CHECK_SECRET\s*[:=]\s*(['"\x60])[^'"\x60]{32,}\1/;

/** The 22 route files of 1.2 and their handlers, route 25, the simulator check (simulator sign-up, design 3.5), the two
 *  "New class code" routes 26 (club) and 27 (organiser), and route 28, a payment the organiser records (paid outside the
 *  portal): 26 files. Route 29, the removal of such a payment, is the DELETE of the file of route 22. */
const ROUTES: [string, string[]][] = [
  ['signup', ['POST']], ['login', ['POST']], ['logout', ['POST']], ['school', ['GET']], ['password', ['POST']], ['students', ['POST']],
  ['students/[id]', ['DELETE', 'PATCH']], ['payments', ['POST']], ['payments/[id]/receipt', ['GET']], ['demo-receipt', ['GET']],
  ['info', ['GET']], ['admin/login', ['POST']], ['admin/logout', ['POST']], ['admin/overview', ['GET']], ['admin/accounts/[id]', ['PATCH']],
  ['admin/accounts/[id]/password', ['POST']], ['admin/categories/[id]', ['PATCH']], ['admin/settings', ['PATCH']], ['admin/students', ['POST']],
  ['admin/students/[id]', ['DELETE', 'PATCH']], ['admin/payments/[id]', ['DELETE', 'PATCH']], ['admin/payments/[id]/receipt', ['GET']],
  ['simulator/check', ['POST']], ['class-code', ['POST']], ['admin/accounts/[id]/class-code', ['POST']], ['admin/payments', ['POST']],
];

describe('the scanner itself', () => {
  test('it runs in the repository and finds the files', () => {
    assert.ok(existsSync(join(ROOT, 'package.json')) && existsSync(join(ROOT, LIB)), `run from the repository folder, not ${ROOT}`);
    assert.ok(SECTION.includes(`${LIB}/types.ts`) && SECTION.includes(`${SERVER}/session.ts`) && SECTION.includes(`${API}/signup/route.ts`));
    assert.ok(!SECTION.some((f) => inside(f, TESTS)));
  });

  test('the patterns catch what they must and nothing else', () => {
    assert.deepEqual(specifiers(`import 'server-only';\nimport { a } from './x';\nimport type { B } from "../y";\nexport { c } from '@/z';\nconst d = require('node:fs');\nawait import('./w');`),
      ['server-only', './x', '../y', '@/z', 'node:fs', './w']);
    assert.match('window.sessionStorage.getItem(k)', NO_STORAGE);
    assert.doesNotMatch('a session store', NO_STORAGE);
    assert.match('el.innerHTML = x', NO_HTML);
    const bad = ["q.or('a.eq.1')", "q.ilike('n', x)", "q.like('n', x)", "q.textSearch('n', x)", "db.rpc('f')", "q.filter('id', 'eq', x)",
      'log(error.details)', 'log(error.hint)', 'Object.assign(row, body)', '{ ...body }', '[...rows, ...fields]'];
    for (const sample of bad) assert.ok(QUERY_RULES.some(([, re]) => re.test(sample)), sample);
    const fine = ["q.order('created_at')", 'list.filter((x) => x.ok)', '{ ...BASE_HEADERS }', '[...h, ...t]', 'const rows = 1;', 'errors.details'];
    for (const sample of fine) assert.ok(!QUERY_RULES.some(([, re]) => re.test(sample)), sample);
    assert.match(`process.env.REGISTRATION_ADMIN_PASSWORD = '${'x'.repeat(16)}'`, ADMIN_LITERAL);
    assert.doesNotMatch("process.env.REGISTRATION_ADMIN_PASSWORD = 'short-pass'", ADMIN_LITERAL);
    assert.doesNotMatch("process.env.REGISTRATION_ADMIN_PASSWORD = 'MakeX' + 'a'.repeat(11)", ADMIN_LITERAL);
    assert.match(`process.env.SIMULATOR_CHECK_SECRET = '${'x'.repeat(32)}'`, SIM_SECRET_LITERAL);
    assert.match(`{ SIMULATOR_CHECK_SECRET: "${'x'.repeat(40)}" }`, SIM_SECRET_LITERAL);
    assert.doesNotMatch(`process.env.SIMULATOR_CHECK_SECRET = '${'x'.repeat(31)}'`, SIM_SECRET_LITERAL);
    assert.doesNotMatch("process.env.SIMULATOR_CHECK_SECRET = 'test-' + 'a'.repeat(40)", SIM_SECRET_LITERAL);
  });
});

describe('imports', () => {
  test('no file under src/app/registration/** imports lib/registration/server', () => {
    for (const file of filesUnder(PAGES)) {
      const bad = specifiers(read(file)).filter((s) => /(^|\/)server(\/|$)/.test(s) && /registration|^\.{1,2}\//.test(s));
      assert.deepEqual(bad, [], file);
      assert.equal(read(file).includes('registration/server'), false, file);
    }
  });

  test('types, seed, format, logic, validate, common-passwords and export import nothing from node: or ./server', () => {
    const builtins = new Set(builtinModules);
    for (const name of ['types', 'seed', 'format', 'logic', 'validate', 'common-passwords', 'export']) {
      const file = `${LIB}/${name}.ts`;
      for (const s of specifiers(read(file))) {
        assert.equal(s.startsWith('node:') || builtins.has(s) || builtins.has(s.split('/')[0]), false, `${file} imports ${s}`);
        assert.equal(/(^|\/)server(\/|$)/.test(s) || s === 'server-only', false, `${file} imports ${s}`);
      }
    }
  });

  test("every file in src/lib/registration/server/ starts with import 'server-only';", () => {
    const files = filesUnder(SERVER);
    assert.ok(files.length >= 14, `${files.length} files`);
    for (const file of files) assert.equal(read(file).split('\n')[0], "import 'server-only';", file);
  });
});

describe('route files', () => {
  // Simulator sign-up: 22 -> 23 on purpose, the check route that www.makexlebanon.com calls (design 3.5, R3).
  // Class code: 23 -> 25 on purpose, "New class code" for the club (26) and for the organiser (27).
  // Payments received outside the portal: 25 -> 26 on purpose, the organiser records one (28); 22 gets a DELETE (29).
  test('exactly the 26 route files (22 of 1.2, the simulator check, the two class code routes and the recorded payment), each starting with the Node runtime and exporting only its handlers', () => {
    const found = filesUnder(API).filter((f) => f.endsWith('/route.ts'));
    assert.deepEqual(found, ROUTES.map(([p]) => `${API}/${p}/route.ts`).sort());
    for (const [path, methods] of ROUTES) {
      const file = `${API}/${path}/route.ts`;
      const source = read(file);
      assert.equal(source.split('\n')[0], "export const runtime = 'nodejs';", file);
      const handlers = [...source.matchAll(/^export\s+async\s+function\s+(\w+)/gm)].map((m) => m[1]).sort();
      assert.deepEqual(handlers, methods, file);
      const exported = [...source.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class|type|interface)\s+(\w+)/gm)].map((m) => m[1]);
      assert.deepEqual(exported.filter((n) => n !== 'runtime' && !methods.includes(n)), [], `${file} exports only runtime and handlers`);
      assert.equal(/^export\s*\{|^export\s+default/m.test(source), false, file);
    }
    assert.deepEqual(filesUnder(API).filter((f) => !f.endsWith('/route.ts')), [], 'nothing but route files under the API folder');
  });
});

describe('the SQL file', () => {
  const sql = readFileSync(join(ROOT, 'supabase', 'registration-2027.sql'), 'utf8');
  test('no function, view, SECURITY DEFINER or public bucket; one policy, the restrictive guard', () => {
    for (const word of [/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/i, /CREATE\s+(OR\s+REPLACE\s+)?VIEW/i, /SECURITY\s+DEFINER/i, /public\s*=\s*true/i]) {
      assert.doesNotMatch(sql, word);
    }
    assert.equal(sql.match(/CREATE\s+POLICY/gi)?.length, 1);
    assert.match(sql, /CREATE POLICY reg_receipts_server_only ON storage\.objects AS RESTRICTIVE/);
  });
  test('ENABLE ROW LEVEL SECURITY seven times, and the line SET public = false', () => {
    assert.equal(sql.match(/ENABLE ROW LEVEL SECURITY/g)?.length, 7);
    assert.ok(sql.split('\n').some((line) => line.trim().startsWith('SET public = false')));
  });
});

describe('the simulator SQL file (simulator sign-up, design 6.1)', () => {
  const sql = readFileSync(join(ROOT, 'supabase', 'simulator-signup.sql'), 'utf8');
  test('no function, view, trigger, policy or SECURITY DEFINER', () => {
    for (const word of [/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/i, /CREATE\s+(OR\s+REPLACE\s+)?VIEW/i, /CREATE\s+(OR\s+REPLACE\s+)?(CONSTRAINT\s+)?TRIGGER/i,
      /CREATE\s+POLICY/i, /SECURITY\s+DEFINER/i, /public\s*=\s*true/i]) {
      assert.doesNotMatch(sql, word);
    }
  });
  test('ENABLE ROW LEVEL SECURITY once, on the use table, and the REVOKE from anon and authenticated', () => {
    assert.equal(sql.match(/ENABLE ROW LEVEL SECURITY/g)?.length, 1);
    assert.match(sql, /ALTER TABLE public\.reg_sim_use ENABLE ROW LEVEL SECURITY;/);
    assert.match(sql, /REVOKE ALL ON TABLE public\.reg_sim_use FROM anon, authenticated;/);
  });
  test('the use table keeps no created_at (no time of day): student, account, game and day only', () => {
    const table = /CREATE TABLE IF NOT EXISTS public\.reg_sim_use \(([\s\S]*?)\n\);/.exec(sql);
    assert.ok(table, 'the CREATE TABLE of reg_sim_use');
    assert.doesNotMatch(table[1], /created_at|timestamp/i);
    const columns = table[1].split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('PRIMARY KEY')).map((l) => l.split(/\s+/)[0]);
    assert.deepEqual(columns, ['student_id', 'account_id', 'game', 'used_on']);
  });
});

describe('the recorded payments SQL file (payments received outside the portal)', () => {
  const sql = readFileSync(join(ROOT, 'supabase', 'payments-recorded.sql'), 'utf8');
  const code = sql.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
  // The lock of the table of removed payments, checked on its own below.
  const LOCK = /^(?:ALTER TABLE public\.reg_removed_payments ENABLE ROW LEVEL SECURITY|REVOKE [^;]*|GRANT [^;]*);$/gm;
  test('no function, view, trigger, policy, SECURITY DEFINER or publication; no other grant or RLS change; no row is written', () => {
    const rest = code.replace(LOCK, '');
    for (const word of [/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/i, /CREATE\s+(OR\s+REPLACE\s+)?VIEW/i, /CREATE\s+(OR\s+REPLACE\s+)?(CONSTRAINT\s+)?TRIGGER/i,
      /CREATE\s+POLICY/i, /SECURITY\s+DEFINER/i, /\bGRANT\b/i, /\bREVOKE\b/i, /ROW LEVEL SECURITY/i, /\bINSERT\b/i, /\bUPDATE\b/i, /\bDELETE\b/i,
      /\bDROP\s+TABLE\b/i, /\bDROP\s+COLUMN\b/i, /PUBLICATION/i]) {
      assert.doesNotMatch(rest, word);
    }
  });
  test('the table of removed payments keeps an id and a time only, locked like the others: the server only adds and reads (W8-1)', () => {
    const table = /CREATE TABLE IF NOT EXISTS public\.reg_removed_payments \(([\s\S]*?)\n\);/.exec(code);
    assert.ok(table, 'the CREATE TABLE of reg_removed_payments');
    assert.deepEqual(table[1].split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split(/\s+/)[0]), ['id', 'removed_at']);
    assert.match(table[1], /^\s*id\s+uuid\s+PRIMARY KEY,$/m, 'one row per id: kept twice is refused (23505), never a second row');
    assert.deepEqual(code.match(LOCK), [
      'ALTER TABLE public.reg_removed_payments ENABLE ROW LEVEL SECURITY;',
      'REVOKE ALL ON TABLE public.reg_removed_payments FROM anon, authenticated, service_role;',
      'GRANT SELECT, INSERT ON TABLE public.reg_removed_payments TO service_role;',
    ]);
    // the ready row reads the lock of both tables
    assert.match(code, /bool_and\(relrowsecurity\) FROM pg_class\s+WHERE oid IN \('public\.reg_payments'::regclass, 'public\.reg_removed_payments'::regclass\)\) AS payments_locked/);
    assert.match(code, /tablename IN \('reg_payments', 'reg_removed_payments'\)\) AS payments_policies/);
  });
  test('only the two receipt columns become optional, with the guard that a payment without a receipt is verified', () => {
    assert.deepEqual(code.match(/DROP NOT NULL/g)?.length, 2);
    assert.match(code, /ALTER TABLE public\.reg_payments ALTER COLUMN receipt_path DROP NOT NULL;/);
    assert.match(code, /ALTER TABLE public\.reg_payments ALTER COLUMN receipt_type DROP NOT NULL;/);
    assert.match(code, /CHECK \(\(receipt_path IS NULL\) = \(receipt_type IS NULL\) AND \(receipt_path IS NOT NULL OR status = 'verified'\)\)/);
    assert.match(code, /DROP CONSTRAINT IF EXISTS reg_payments_recorded;/, 'safe to run again');
    assert.match(code, /^BEGIN;$/m);
    assert.match(code, /^COMMIT;$/m);
    assert.match(code, /SELECT 'Recorded payments are ready' AS result/);
  });
  test('nothing else is dropped, the changes sit inside BEGIN … COMMIT, and the ready row is the last statement', () => {
    // no other constraint or column goes away: the earlier checks of reg_payments stay as they are
    assert.deepEqual(code.match(/\bDROP\b[^;]*/gi), [
      'DROP NOT NULL', 'DROP NOT NULL', 'DROP CONSTRAINT IF EXISTS reg_payments_recorded',
    ]);
    const begin = code.indexOf('BEGIN;');
    const commit = code.indexOf('COMMIT;');
    for (const change of [/ALTER COLUMN receipt_path/, /ALTER COLUMN receipt_type/, /DROP CONSTRAINT/, /ADD CONSTRAINT/,
      /CREATE TABLE IF NOT EXISTS public\.reg_removed_payments/, /ENABLE ROW LEVEL SECURITY/, /^REVOKE /m, /^GRANT /m]) {
      const at = code.search(change);
      assert.ok(at > begin && at < commit, String(change));
    }
    // the Supabase SQL editor shows the result of the last statement only: the ready row must come last
    assert.match(code.trimEnd(), /AS recorded_payments;$/);
  });
});

describe('what the files of the new section contain', () => {
  test('no sessionStorage, localStorage or createBrowserClient; only server/env.ts names NEXT_PUBLIC_SUPABASE_ANON_KEY', () => {
    for (const file of SECTION) {
      const source = read(file);
      assert.doesNotMatch(source, NO_STORAGE, file);
      if (file !== `${SERVER}/env.ts`) assert.equal(source.includes('NEXT_PUBLIC_SUPABASE_ANON_KEY'), false, file);
    }
    assert.ok(read(`${SERVER}/env.ts`).includes('NEXT_PUBLIC_SUPABASE_ANON_KEY'), 'env.ts checks it');
  });

  test('no dangerouslySetInnerHTML, innerHTML, insertAdjacentHTML or document.write', () => {
    for (const file of SECTION) assert.doesNotMatch(read(file), NO_HTML, file);
  });

  test('server and API files: no free-text filters, no error details or hints, no Object.assign, no spread of body, row or fields', () => {
    const files = SECTION.filter((f) => inside(f, SERVER) || inside(f, API));
    assert.ok(files.length >= 36);
    for (const file of files) {
      const source = read(file);
      for (const [name, re] of QUERY_RULES) assert.doesNotMatch(source, re, `${file}: ${name}`);
    }
  });

  test('no file, tests included, assigns a literal of 16 or more characters to REGISTRATION_ADMIN_PASSWORD', () => {
    for (const file of SECTION_AND_TESTS) assert.doesNotMatch(read(file), ADMIN_LITERAL, file);
  });

  test('only server/env.ts names SIMULATOR_CHECK_SECRET; no file, tests included, assigns it a literal of 32 or more characters', () => {
    for (const file of SECTION) {
      if (file !== `${SERVER}/env.ts`) assert.equal(read(file).includes('SIMULATOR_CHECK_SECRET'), false, file);
    }
    assert.ok(read(`${SERVER}/env.ts`).includes('SIMULATOR_CHECK_SECRET'), 'env.ts reads it');
    for (const file of SECTION_AND_TESTS) assert.doesNotMatch(read(file), SIM_SECRET_LITERAL, file);
  });

  test('the new simulator files never name a kind of code: no "advanced", "full mission", "intermediate" or "level"', () => {
    for (const file of [`${SERVER}/simulator.ts`, `${API}/simulator/check/route.ts`]) {
      assert.doesNotMatch(read(file), /advanced|full mission|intermediate|level/i, file);
    }
  });

  test('no file of the new section reads the legacy ADMIN_PASSWORD', () => {
    for (const file of SECTION) assert.doesNotMatch(read(file), /process\.env\.ADMIN_PASSWORD|\[['"]ADMIN_PASSWORD['"]\]/, file);
  });
});
