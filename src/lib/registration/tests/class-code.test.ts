// The class code of a school or club (supabase/simulator-class-code.sql), end to end on the memory store: made at approval
// (and at reactivation, or when the club opens its dashboard, if missing), answered by the simulator check exactly like a
// student code, replaced by "New class code" (club and organiser), and a portal that keeps working when the SQL file was
// not run (memory store option classCodes: false). Every secret and password is made at run time.
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { POST as adminClassCodePOST } from '@/app/api/registration/admin/accounts/[id]/class-code/route';
import { GET as overviewGET } from '@/app/api/registration/admin/overview/route';
import { POST as classCodePOST } from '@/app/api/registration/class-code/route';
import { POST as loginPOST } from '@/app/api/registration/login/route';
import { GET as schoolGET } from '@/app/api/registration/school/route';
import { POST as simulatorCheckPOST } from '@/app/api/registration/simulator/check/route';
import { POST as studentsPOST } from '@/app/api/registration/students/route';
import { todayIn } from '@/lib/registration/logic';
import { DuplicateError } from '@/lib/registration/server/errors';
import { resetDemoStore } from '@/lib/registration/server/get-store';
import type { AdminOverview, SchoolDashboard, Student } from '@/lib/registration/types';
import { SIM_CODE_RE } from '@/lib/registration/validate';
import {
  adminCookie, approve, ctx, demo, freshIp, getReq, jsonReq, quietly, resetRouteEnv, runtimeSimulatorSecret, setStatus, signUp,
  simulatorReq, type SignedUp,
} from './helpers';

beforeEach(() => resetRouteEnv());

const getSchool = (cookie?: string) => schoolGET(getReq('/api/registration/school', { cookie }));
const getOverview = (cookie?: string) => overviewGET(getReq('/api/registration/admin/overview', { cookie }));
const newClassCode = (cookie: string, headers: Record<string, string | null> = {}) =>
  classCodePOST(jsonReq('/api/registration/class-code', {}, { cookie, headers }));
const adminNewClassCode = (admin: string, id: string, headers: Record<string, string | null> = {}) =>
  adminClassCodePOST(jsonReq(`/api/registration/admin/accounts/${id}/class-code`, {}, { cookie: admin, headers }), ctx(id));
const bodyOf = async (res: Response): Promise<unknown> => res.json();

async function dashboard(cookie: string): Promise<SchoolDashboard> {
  const res = await getSchool(cookie);
  assert.equal(res.status, 200);
  return (await res.json()) as SchoolDashboard;
}
async function overview(admin: string): Promise<AdminOverview> {
  const res = await getOverview(admin);
  assert.equal(res.status, 200);
  return (await res.json()) as AdminOverview;
}
async function approvedClub(admin?: string): Promise<SignedUp> {
  const s = await signUp({ org_type: 'club' });
  await approve(s.id, admin);
  return s;
}
async function addKid(cookie: string): Promise<Student> {
  const drone = (await demo().categories.list()).find((c) => c.code === 'drone');
  const res = await studentsPOST(jsonReq('/api/registration/students', { first_name: 'Kid', last_name: 'Echo', date_of_birth: '2015-03-05',
    category_id: drone?.id, team_name: '', parent_phone: '' }, { cookie }));
  assert.equal(res.status, 201, await res.clone().text());
  return ((await res.json()) as { student: Student }).student;
}
async function withSecret(): Promise<(code: string, game?: string) => Promise<Response>> {
  const secret = runtimeSimulatorSecret();
  process.env.SIMULATOR_CHECK_SECRET = secret;
  return (code, game = 'fire-chief') => simulatorCheckPOST(simulatorReq({ code, game }, `Bearer ${secret}`));
}
/** A code of the right form that nobody has. */
async function unusedCode(): Promise<string> {
  const used = new Set([...(await demo().students.list()).map((s) => s.sim_code), ...(await demo().classCodes.list()).map((c) => c.code)]);
  for (let i = 0; ; i += 1) {
    const code = `TESTU${'23456789'[i % 8]}${'23456789'[(i >> 3) % 8]}${'23456789'[(i >> 6) % 8]}`;
    if (!used.has(code)) return code;
  }
}

describe('class code: made automatically, one per club', () => {
  test('approval gives the club a class code of the student-code form; the dashboard and the overview show it', async () => {
    const admin = await adminCookie();
    const s = await signUp({ org_type: 'club' });
    assert.equal((await dashboard(s.cookie)).class_code, null, 'pending: no class code');
    assert.equal(await demo().classCodes.get(s.id), null);
    await approve(s.id, admin);
    const code = await demo().classCodes.get(s.id);
    assert.ok(code !== null && SIM_CODE_RE.test(code), String(code));
    assert.equal((await dashboard(s.cookie)).class_code, code);
    assert.deepEqual((await overview(admin)).class_codes, { [s.id]: code });
    // approving again, suspending and reactivating keep the same code
    assert.equal((await setStatus(s.id, 'approved', admin)).status, 200);
    assert.equal((await setStatus(s.id, 'suspended', admin)).status, 200);
    assert.equal(await demo().classCodes.get(s.id), code);
    assert.equal((await setStatus(s.id, 'approved', admin)).status, 200);
    assert.equal(await demo().classCodes.get(s.id), code);
  });

  test('pending and rejected accounts have no class code, in the dashboard and in the overview', async () => {
    const admin = await adminCookie();
    const pending = await signUp();
    const rejected = await signUp();
    assert.equal((await setStatus(rejected.id, 'rejected', admin)).status, 200);
    const club = await approvedClub(admin);
    for (const s of [pending, rejected]) {
      assert.equal(await demo().classCodes.get(s.id), null);
      assert.equal((await dashboard(s.cookie)).class_code, null);
    }
    assert.deepEqual(Object.keys((await overview(admin)).class_codes ?? {}), [club.id]);
  });

  test('two clubs never share a class code, and a class code is never a student code', async () => {
    const admin = await adminCookie();
    const clubs = await Promise.all([1, 2, 3, 4, 5].map(() => approvedClub(admin)));
    const kids = await Promise.all(clubs.map((c) => addKid(c.cookie)));
    const classCodes = (await demo().classCodes.list()).map((c) => c.code);
    assert.equal(new Set(classCodes).size, 5);
    for (const k of kids) assert.equal(classCodes.includes(k.sim_code), false);
  });

  test('reactivating a suspended club without a class code makes one; so does opening the dashboard of an approved club without one', async () => {
    const admin = await adminCookie();
    const s = await signUp({ org_type: 'club' });
    // approved and suspended before the class code existed (written straight into the store)
    await demo().accounts.setStatus(s.id, 'suspended', new Date());
    assert.equal(await demo().classCodes.get(s.id), null);
    assert.equal((await setStatus(s.id, 'approved', admin)).status, 200);
    assert.ok(await demo().classCodes.get(s.id));
    const t = await signUp({ org_type: 'club' });
    await demo().accounts.setStatus(t.id, 'approved', new Date());
    assert.equal(await demo().classCodes.get(t.id), null);
    const code = (await dashboard(t.cookie)).class_code;
    assert.ok(code !== null && SIM_CODE_RE.test(code));
    assert.equal(await demo().classCodes.get(t.id), code);
    assert.equal((await dashboard(t.cookie)).class_code, code, 'the same code next time');
  });

  test('a class code that clashes is drawn again (3 more tries); four clashes leave the approval standing, with one log line', async () => {
    const admin = await adminCookie();
    const store = demo();
    const original = store.classCodes.setIfEmpty;
    let clashes = 2;
    let tries = 0;
    store.classCodes.setIfEmpty = async (...args) => {
      tries += 1;
      if (clashes > 0) {
        clashes -= 1;
        throw new DuplicateError('class code: duplicate key value violates unique constraint "reg_accounts_sim_class_code"');
      }
      return original.apply(store.classCodes, args);
    };
    try {
      const s = await approvedClub(admin);
      assert.equal(tries, 3);
      assert.ok(await demo().classCodes.get(s.id));
      clashes = 99;
      tries = 0;
      const t = await signUp();
      const { value: res, logged } = await quietly(() => setStatus(t.id, 'approved', admin));
      assert.equal(res.status, 200, 'the approval stands');
      assert.equal(tries, 4);
      assert.deepEqual(logged, ['[registration] class code not made: class code: no free code after 4 tries']);
    } finally {
      store.classCodes.setIfEmpty = original;
    }
  });
});

describe('class code: the simulator check answers it like a student code', () => {
  test('ok while the club is approved; paused when suspended; ok again when reactivated; the answer is the same text as for a student', async () => {
    const check = await withSecret();
    const admin = await adminCookie();
    const s = await approvedClub(admin);
    const kid = await addKid(s.cookie);
    const code = (await dashboard(s.cookie)).class_code ?? '';
    const asClass = await check(code);
    const asStudent = await check(kid.sim_code);
    assert.equal(asClass.status, 200);
    assert.equal(await asClass.text(), '{"verdict":"ok"}');
    assert.equal(await asStudent.text(), '{"verdict":"ok"}');
    assert.deepEqual([...asClass.headers.entries()].sort(), [...asStudent.headers.entries()].sort(), 'the same headers');
    assert.equal((await setStatus(s.id, 'suspended', admin)).status, 200);
    assert.deepEqual(await bodyOf(await check(code)), { verdict: 'paused' });
    assert.deepEqual(await bodyOf(await check(kid.sim_code)), { verdict: 'paused' });
    assert.equal((await setStatus(s.id, 'approved', admin)).status, 200);
    assert.deepEqual(await bodyOf(await check(code)), { verdict: 'ok' });
    assert.deepEqual(await bodyOf(await check(await unusedCode())), { verdict: 'unknown' });
  });

  test('class use: one row per club, game and Beirut day, with no student; none without the agreement', async () => {
    const check = await withSecret();
    const s = await approvedClub();
    const code = (await dashboard(s.cookie)).class_code ?? '';
    for (const game of ['fire-chief', 'fire-chief', 'drone']) assert.deepEqual(await bodyOf(await check(code, game)), { verdict: 'ok' });
    const rows = demo().simUseRows().filter((r) => r.account_id === s.id);
    assert.deepEqual(rows.map((r) => [r.student_id, r.game, r.used_on]).sort(),
      [[null, 'drone', todayIn(new Date())], [null, 'fire-chief', todayIn(new Date())]]);
    // an account without the agreement: ok, and no row
    const store = demo();
    const other = await approvedClub();
    const otherCode = (await dashboard(other.cookie)).class_code ?? '';
    const original = store.classCodes.owner;
    store.classCodes.owner = async (c) => {
      const owner = await original.call(store.classCodes, c);
      return owner && { ...owner, account: { ...owner.account, sim_consent_at: null } };
    };
    try {
      assert.deepEqual(await bodyOf(await check(otherCode)), { verdict: 'ok' });
    } finally {
      store.classCodes.owner = original;
    }
    assert.equal(demo().simUseRows().filter((r) => r.account_id === other.id).length, 0);
  });

  test('a refused call never looks up a class code; a failing class lookup does not hide a student code', async () => {
    const check = await withSecret();
    const store = demo();
    const s = await approvedClub();
    const kid = await addKid(s.cookie);
    const original = store.classCodes.owner;
    let lookups = 0;
    store.classCodes.owner = async () => { lookups += 1; throw new Error('class code lookup: timeout'); };
    try {
      assert.equal((await simulatorCheckPOST(simulatorReq({ code: kid.sim_code, game: 'fire-chief' }, 'Bearer wrong'))).status, 401);
      assert.equal((await check('FIRE-TEST-AB23')).status, 400);
      assert.equal(lookups, 0);
      assert.deepEqual(await bodyOf(await check(kid.sim_code)), { verdict: 'ok' }, 'a student code is still answered');
      const { value: res } = await quietly(() => check('TESTAB23'));
      assert.equal(res.status, 500, 'an unknown code with a failing class lookup: 500, the site then lets the class play');
    } finally {
      store.classCodes.owner = original;
    }
  });
});

describe('class code: "New class code"', () => {
  test('club: a new code at once; the old one answers unknown; the dashboard shows the new one', async () => {
    const check = await withSecret();
    const s = await approvedClub();
    const old = (await dashboard(s.cookie)).class_code ?? '';
    const res = await newClassCode(s.cookie);
    assert.equal(res.status, 200);
    const { class_code: fresh } = (await res.json()) as { class_code: string };
    assert.ok(SIM_CODE_RE.test(fresh));
    assert.notEqual(fresh, old);
    assert.deepEqual(await bodyOf(await check(old)), { verdict: 'unknown' });
    assert.deepEqual(await bodyOf(await check(fresh)), { verdict: 'ok' });
    assert.equal((await dashboard(s.cookie)).class_code, fresh);
    // also when registration is closed: the codes keep working
    await demo().settings.update({ ...(await demo().settings.get()), registration_open: false }, new Date());
    assert.equal((await newClassCode(s.cookie)).status, 200);
  });

  test('club: refused without a session (401), for a pending or suspended account (403), from another site (403)', async () => {
    const admin = await adminCookie();
    assert.equal((await newClassCode('')).status, 401);
    const pending = await signUp();
    assert.equal((await newClassCode(pending.cookie)).status, 403);
    assert.equal(await demo().classCodes.get(pending.id), null);
    const s = await approvedClub(admin);
    const before = await demo().classCodes.get(s.id);
    for (const headers of [{ origin: 'https://evil.example' }, { origin: null }, { 'sec-fetch-site': 'cross-site' }] as Record<string, string | null>[]) {
      const res = await newClassCode(s.cookie, headers);
      assert.equal(res.status, 403);
      assert.deepEqual(await bodyOf(res), { error: 'This request was refused.' });
    }
    assert.equal(await demo().classCodes.get(s.id), before);
    assert.equal((await setStatus(s.id, 'suspended', admin)).status, 200);
    assert.equal((await newClassCode(s.cookie)).status, 403);
    assert.equal(await demo().classCodes.get(s.id), before);
  });

  test('organiser: a new code for an approved or suspended club; 404 for an unknown account, 400 for a pending one', async () => {
    const check = await withSecret();
    const admin = await adminCookie();
    const s = await approvedClub(admin);
    const old = await demo().classCodes.get(s.id);
    const res = await adminNewClassCode(admin, s.id);
    assert.equal(res.status, 200);
    const { class_code: fresh } = (await res.json()) as { class_code: string };
    assert.notEqual(fresh, old);
    assert.equal(await demo().classCodes.get(s.id), fresh);
    assert.deepEqual(await bodyOf(await check(old ?? '')), { verdict: 'unknown' });
    assert.equal((await setStatus(s.id, 'suspended', admin)).status, 200);
    assert.equal((await adminNewClassCode(admin, s.id)).status, 200);
    assert.deepEqual(await bodyOf(await check((await demo().classCodes.get(s.id)) ?? '')), { verdict: 'paused' });
    assert.equal((await adminNewClassCode(admin, randomUUID())).status, 404);
    assert.equal((await adminNewClassCode(admin, 'abc')).status, 404);
    const pending = await signUp();
    const refused = await adminNewClassCode(admin, pending.id);
    assert.equal(refused.status, 400);
    assert.deepEqual(await bodyOf(refused), { error: 'This school or club is not approved.' });
    assert.equal(await demo().classCodes.get(pending.id), null);
  });

  test('organiser: refused without the organiser session (401) and from another site (403)', async () => {
    const admin = await adminCookie();
    const s = await approvedClub(admin);
    const before = await demo().classCodes.get(s.id);
    assert.equal((await adminNewClassCode('', s.id)).status, 401);
    assert.equal((await adminNewClassCode(s.cookie, s.id)).status, 401, 'a club session is not the organiser');
    for (const headers of [{ origin: 'https://evil.example' }, { origin: null }, { 'sec-fetch-site': 'cross-site' }] as Record<string, string | null>[]) {
      assert.equal((await adminNewClassCode(admin, s.id, headers)).status, 403);
    }
    assert.equal(await demo().classCodes.get(s.id), before);
  });

  test('a clash is drawn again; four clashes → 500 and the old code stays', async () => {
    const s = await approvedClub();
    const before = await demo().classCodes.get(s.id);
    const store = demo();
    const original = store.classCodes.replace;
    let clashes = 1;
    store.classCodes.replace = async (...args) => {
      if (clashes > 0) {
        clashes -= 1;
        throw new DuplicateError('class code: duplicate key value violates unique constraint "reg_accounts_sim_class_code"');
      }
      return original.apply(store.classCodes, args);
    };
    try {
      assert.equal((await newClassCode(s.cookie)).status, 200);
      const after = await demo().classCodes.get(s.id);
      clashes = 99;
      const { value: res } = await quietly(() => newClassCode(s.cookie));
      assert.equal(res.status, 500);
      assert.equal(await demo().classCodes.get(s.id), after);
      assert.notEqual(after, before);
    } finally {
      store.classCodes.replace = original;
    }
  });
});

describe('class code: a portal whose database has no class code column yet keeps working as before', () => {
  test('sign-up, approval, log-in, both dashboards and the check: no 500 or 503, no class code, no log line', async () => {
    resetDemoStore({ classCodes: false });
    const check = await withSecret();
    const { value, logged } = await quietly(async () => {
      const admin = await adminCookie();
      const s = await signUp({ org_type: 'club' });
      const approved = await setStatus(s.id, 'approved', admin);
      const login = await loginPOST(jsonReq('/api/registration/login', { username: s.username, password: s.password },
        { headers: { 'x-real-ip': freshIp() } }));
      const school = await getSchool(s.cookie);
      const kid = await addKid(s.cookie);
      const over = await getOverview(admin);
      const ok = await check(kid.sim_code);
      const unknown = await check('TESTAB23');
      return { approved, login, school, over, ok, unknown, s };
    });
    assert.deepEqual([value.approved.status, value.login.status, value.school.status, value.over.status], [200, 200, 200, 200]);
    assert.equal(((await value.school.json()) as SchoolDashboard).class_code, null);
    assert.equal(((await value.over.json()) as AdminOverview).class_codes, null);
    assert.deepEqual(await bodyOf(value.ok), { verdict: 'ok' });
    assert.deepEqual(await bodyOf(value.unknown), { verdict: 'unknown' });
    assert.deepEqual(logged, []);
    // the new actions answer "not set up yet" (503): their buttons are not shown
    const admin = await adminCookie();
    const { value: club } = await quietly(() => newClassCode(value.s.cookie));
    const { value: org } = await quietly(() => adminNewClassCode(admin, value.s.id));
    assert.deepEqual([club.status, org.status], [503, 503]);
  });
});
