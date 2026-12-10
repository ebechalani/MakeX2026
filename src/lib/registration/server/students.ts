import 'server-only';
import { checkEligibility, duplicateMessage, findDuplicate, registrationWindow, sameStudent, todayIn } from '../logic';
import type { Account, Category, Settings, Student, StudentFields } from '../types';
import { UUID_RE, validateStudent } from '../validate';
import { DuplicateError } from './errors';
import { HttpError, valid } from './http';
import { requireApproved } from './session';
import type { Store } from './store';

// Adding, changing and removing students for a school (routes 6–8) or the organiser (routes 19–21), design 4.11.
// The organiser is not bound by the registration window, the active-category rule or the 500 cap (D11).

export type Actor = { kind: 'school'; account: Account } | { kind: 'organiser' };

const MAX_REGISTRATIONS = 500;
const S = {
  closed: 'Registration is closed: students can no longer be added, changed or removed.',
  cap: 'A school or club can have at most 500 registrations. Please contact MakeX Lebanon.',
  // Data review, finding 9: refused after the insert because of adds sent at the same moment (the school was under 500).
  busy: 'Other registrations were being saved at the same moment. Please try again.',
  // Data review, finding 3: the same child registered in another category by a request sent at the same moment.
  sameChild: 'This child was being registered in another category at the same moment. Reload the list and try again.',
  notFound: 'This student was not found.',
  category: 'Choose a category.',
  inactive: 'This category is not open for registration.',
  account: 'Choose the school or club.',
} as const;

function isDuplicateError(e: unknown): boolean {
  return e instanceof DuplicateError || (e instanceof Error && e.name === 'DuplicateError');
}

/** The database drew a simulator code that another student has (about 1 in 852 billion per student): draw again. */
function isCodeClash(e: unknown): boolean {
  return isDuplicateError(e) && (e as Error).message.includes('reg_students_sim_code');
}
const CODE_RETRIES = 3;

/** A school can change its students only while the window is open (Beirut day). */
function assertWindowOpen(settings: Settings, now: Date): void {
  if (!registrationWindow(settings, todayIn(now)).open) throw new HttpError(403, S.closed);
}

/** The student, if it exists and the actor may see it: another school's student is "not found" too. */
async function ownedStudent(store: Store, actor: Actor, id: string): Promise<Student> {
  const student = UUID_RE.test(id) ? await store.students.byId(id) : null;
  if (!student || (actor.kind === 'school' && student.account_id !== actor.account.id)) throw new HttpError(404, S.notFound);
  return student;
}

/** The category of the form. `mustBeActive`: a school choosing it (an unchanged category may have been switched off since). */
function chosenCategory(categories: Category[], categoryId: string, mustBeActive: boolean): Category {
  const category = categories.find((c) => c.id === categoryId);
  if (!category) throw new HttpError(400, S.category, { field: 'category_id' });
  if (mustBeActive && !category.active) throw new HttpError(400, S.inactive, { field: 'category_id' });
  return category;
}

function assertEligible(value: StudentFields, category: Category, settings: Settings): void {
  const eligibility = checkEligibility(value, category, settings.reference_date);
  if (!eligibility.ok) throw new HttpError(400, eligibility.error, { field: 'date_of_birth' });
}

/** The answer when the unique index refuses a row that the duplicate check did not see (two requests at once). */
function sameCategoryConflict(accountId: string, value: StudentFields, categories: Category[]): HttpError {
  const existing: Student = {
    id: '', account_id: accountId, category_id: value.category_id, first_name: value.first_name, last_name: value.last_name,
    date_of_birth: value.date_of_birth, team_name: value.team_name, parent_phone: value.parent_phone, created_at: '', updated_at: '',
    sim_code: '',
  };
  return new HttpError(409, duplicateMessage({ kind: 'same_category', existing }, value, categories));
}

/** Add: the target account comes from the actor for a school (body.account_id is never read), from the body for the organiser. */
export async function addStudent(store: Store, actor: Actor, body: Record<string, unknown>, now: Date): Promise<Student> {
  const settings = await store.settings.get();
  let accountId: string;
  if (actor.kind === 'school') {
    requireApproved(actor.account);
    accountId = actor.account.id;
    assertWindowOpen(settings, now);
  } else {
    const raw = body.account_id;
    const account = typeof raw === 'string' && UUID_RE.test(raw) ? await store.accounts.byId(raw) : null;
    if (!account) throw new HttpError(400, S.account, { field: 'account_id' });
    accountId = account.id;
  }
  const existing = await store.students.list({ accountId });
  if (actor.kind === 'school' && existing.length >= MAX_REGISTRATIONS) throw new HttpError(400, S.cap);
  const value = valid(validateStudent(body, { today: todayIn(now), referenceDate: settings.reference_date }));
  const categories = await store.categories.list();
  const category = chosenCategory(categories, value.category_id, actor.kind === 'school');
  assertEligible(value, category, settings);
  const duplicate = findDuplicate(value, existing, settings.allow_multi_category);
  if (duplicate) throw new HttpError(409, duplicateMessage(duplicate, value, categories));
  let student: Student | null = null;
  // A code clash is inserted again, at most 3 times (design 3.1); any other unique error keeps the "already registered" answer.
  for (let retry = 0; student === null; retry += 1) {
    try {
      student = await store.students.insert(accountId, value, now);
    } catch (e) {
      if (isCodeClash(e)) {
        if (retry < CODE_RETRIES) continue;
        throw new Error('student insert: no free simulator code after 4 tries');
      }
      if (isDuplicateError(e)) throw sameCategoryConflict(accountId, value, categories);
      throw e;
    }
  }
  // Insert, then check (as the rate limits record, then count): of two adds sent at once, neither can check without
  // seeing the other. Near the cap the registrations kept never pass 500; with one category per child, the same child is
  // never kept in two categories (data review, finding 3). Sent at the same instant, both may be refused.
  const checkCap = actor.kind === 'school';
  const checkChild = !settings.allow_multi_category;
  if (checkCap || checkChild) {
    const after = await store.students.list({ accountId });
    if (checkCap && after.length > MAX_REGISTRATIONS) {
      await store.students.remove(student.id);
      throw new HttpError(400, S.busy); // it was under the cap before the insert
    }
    if (checkChild && findDuplicate(value, after, false, student.id)) {
      await store.students.remove(student.id);
      throw new HttpError(409, S.sameChild);
    }
  }
  return student;
}

/** Change: all fields are sent; the account of the student never changes. */
export async function changeStudent(store: Store, actor: Actor, studentId: string, body: Record<string, unknown>, now: Date): Promise<Student> {
  if (actor.kind === 'school') requireApproved(actor.account);
  const student = await ownedStudent(store, actor, studentId); // ownership before the window
  const settings = await store.settings.get();
  if (actor.kind === 'school') assertWindowOpen(settings, now);
  const value = valid(validateStudent(body, { today: todayIn(now), referenceDate: settings.reference_date }));
  const categories = await store.categories.list();
  const categoryChanged = value.category_id !== student.category_id;
  const category = chosenCategory(categories, value.category_id, actor.kind === 'school' && categoryChanged);
  // Students already registered are not checked again when only their name, team or phone changes.
  if (categoryChanged || value.date_of_birth !== student.date_of_birth) assertEligible(value, category, settings);
  const others = await store.students.list({ accountId: student.account_id });
  // The one-category rule applies to a new child or a new category, not to a registration made while the setting allowed
  // it: when only the team or the phone changes, the child stays editable (D11), as the age is not checked again (3.2).
  const sameRegistration = sameStudent(value, student) && !categoryChanged;
  const duplicate = findDuplicate(value, others, settings.allow_multi_category || sameRegistration, student.id);
  if (duplicate) throw new HttpError(409, duplicateMessage(duplicate, value, categories));
  let updated: Student | null;
  try {
    updated = await store.students.update(student.id, value, now);
  } catch (e) {
    if (isDuplicateError(e)) throw sameCategoryConflict(student.account_id, value, categories);
    throw e;
  }
  if (!updated) throw new HttpError(404, S.notFound);
  // Update, then check, as for an add (data review, finding 3): a change sent at the same moment as another add or change
  // of the same child is put back.
  if (!settings.allow_multi_category && !sameRegistration
    && findDuplicate(value, await store.students.list({ accountId: student.account_id }), false, student.id)) {
    const back: StudentFields = {
      category_id: student.category_id, first_name: student.first_name, last_name: student.last_name,
      date_of_birth: student.date_of_birth, team_name: student.team_name, parent_phone: student.parent_phone,
    };
    await store.students.update(student.id, back, now).catch(() => null);
    throw new HttpError(409, S.sameChild);
  }
  return updated;
}

/** Remove: ownership first, then the window for a school. */
export async function removeStudent(store: Store, actor: Actor, studentId: string, now: Date): Promise<void> {
  if (actor.kind === 'school') requireApproved(actor.account);
  const student = await ownedStudent(store, actor, studentId);
  if (actor.kind === 'school') assertWindowOpen(await store.settings.get(), now);
  if (!(await store.students.remove(student.id))) throw new HttpError(404, S.notFound);
}
