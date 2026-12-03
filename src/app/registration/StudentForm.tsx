'use client';

// The student form of the school (Students tab) and of the organiser (design 5.2). It checks with the shared
// validator before sending, shows the age rule while the date and the category are chosen, warns about a look-alike
// student, and shows the server's sentences under their fields. The parent gives it a Modal and a fresh key.
// The categories come from the page: the form asks the page for them again when it opens, before it refuses an age,
// and after the server refused one, because the organiser may have changed an age range since (lead decision E4).
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { formatDate, formatMoney } from '@/lib/registration/format';
import {
  categoryLabel, checkEligibility, dateFromParts, dateParts, findLookalike, fittingCategories, sortCategories,
} from '@/lib/registration/logic';
import type { Account, Category, Settings, Student, StudentInput } from '@/lib/registration/types';
import { validateStudent } from '@/lib/registration/validate';
import type { ApiResult } from './request';
import { Field, Notice, cls, describedBy } from './ui';

export interface StudentFormProps {
  mode: 'add' | 'edit';
  categories: Category[]; settings: Settings; today: string;
  students: Student[];                    // school: its students; organiser: all students (the form uses those of the chosen school)
  initial?: Student;                      // edit mode
  prefill?: Partial<StudentInput>;        // add mode, from "Add to another category"
  accounts?: Account[];                   // organiser add mode: shows "School or club *" select first
  organiser?: boolean;                    // true: inactive categories selectable (labelled "(closed to schools)")
  showPrice?: boolean;                    // false: no price under Category (the school's form: its fees are on Fees & payments)
  onSubmit: (input: StudentInput & { account_id?: string }) => Promise<ApiResult<{ student: Student }>>;
  onSaved: (message: string) => void;     // parent shows the notice and reloads in the background; it does not close the modal
  onClose: () => void;                    // Cancel, Done, Close and Escape
  onRefresh?: () => Promise<Category[] | null>; // the page loads its data again: the categories as they are now, or null
}

type FieldName = 'account_id' | 'first_name' | 'last_name' | 'date_of_birth' | 'category_id' | 'team_name' | 'parent_phone';
type Errors = Partial<Record<FieldName, string>>;
type StudentField = Exclude<FieldName, 'account_id'>;

const FIELDS: readonly FieldName[] = ['account_id', 'first_name', 'last_name', 'date_of_birth', 'category_id', 'team_name', 'parent_phone'];
const isField = (f: string | undefined): f is FieldName => f !== undefined && (FIELDS as readonly string[]).includes(f);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November',
  'December'];
const CHOOSE_ACCOUNT = 'Choose the school or club.';
const HINT_GOOD = 'text-emerald-300 text-xs mt-1';
const HINT_BAD = 'text-red-400 text-xs mt-1';
const SMALL_LABEL = 'block text-white/60 text-xs mb-1';
const REQUIRED_NOTE = 'Fields marked * must be filled in.';
// cls.input with px-3: the day and the year are short, and the month needs the room on a phone (final review, finding 15).
const DOB_INPUT = 'w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white placeholder-white/50 focus:outline-none focus:border-blue-500 focus-visible:ring-2 focus-visible:ring-blue-400 text-base sm:text-sm transition-colors [color-scheme:dark]';

/** Values that pass validateStudent. They stand in for a wrong field, so that one check finds every wrong field. */
const VALID: Record<StudentField, string> = {
  first_name: 'A', last_name: 'B', date_of_birth: '2000-01-01', category_id: '00000000-0000-4000-8000-000000000000',
  team_name: '', parent_phone: '',
};

/** Every wrong student field with its sentence (validateStudent itself stops at the first one). */
function fieldErrors(input: Record<StudentField, string>, ctx: { today: string; referenceDate: string }): Errors {
  const body: Record<string, string> = { ...input };
  const out: Errors = {};
  for (let i = 0; i < FIELDS.length; i++) {
    const c = validateStudent(body, ctx);
    if (c.ok || !isField(c.field) || c.field === 'account_id' || out[c.field] !== undefined) break;
    out[c.field] = c.error;
    body[c.field] = VALID[c.field];
  }
  return out;
}

/** The control that a field's error belongs to (the date of birth is three inputs). */
function focusField(f: FieldName): void {
  document.getElementById(f === 'date_of_birth' ? 'dob_day' : f)?.focus();
}

export default function StudentForm(props: StudentFormProps) {
  const {
    mode, categories, settings, today, students, initial, prefill, accounts, organiser = false, showPrice = true, onSubmit, onSaved,
    onClose, onRefresh,
  } = props;
  const pickAccount = mode === 'add' && accounts !== undefined;
  const start = initial ?? prefill;
  const startDob = dateParts(start?.date_of_birth ?? '');
  const ref = settings.reference_date;

  const [accountId, setAccountId] = useState('');
  const [firstName, setFirstName] = useState(start?.first_name ?? '');
  const [lastName, setLastName] = useState(start?.last_name ?? '');
  const [day, setDay] = useState(startDob.day);
  const [month, setMonth] = useState(startDob.month);
  const [year, setYear] = useState(startDob.year);
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? prefill?.category_id ?? '');
  const [team, setTeam] = useState(initial?.team_name ?? prefill?.team_name ?? '');
  const [parentPhone, setParentPhone] = useState(initial?.parent_phone ?? prefill?.parent_phone ?? '');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [lookalike, setLookalike] = useState<Student | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(0);
  // True after the server refused the age or the category while the categories could not be loaded again: the live
  // hint, made from the old ones, would contradict the server. A change of the date or the category clears it.
  const [ruleStale, setRuleStale] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const firstRef = useRef<HTMLInputElement>(null);

  // The categories as they are now, once, when the form opens (the page may have been open for hours).
  useEffect(() => {
    void onRefresh?.();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The look-alike question takes the focus: its "Add anyway" scrolls into view and reads the warning (finding 7).
  useEffect(() => {
    if (lookalike) document.getElementById('lookalike-add')?.focus();
  }, [lookalike]);

  // Active categories, plus the student's current one; all of them for the organiser.
  const offered = useMemo(
    () => sortCategories(categories.filter((c) => organiser || c.active || c.id === initial?.category_id)),
    [categories, organiser, initial?.category_id],
  );
  // Two accounts with the same name are told apart by their username (as in the organiser's school filter; WP4 report).
  const sortedAccounts = useMemo(() => {
    const list = [...(accounts ?? [])].sort((a, b) => a.org_name.localeCompare(b.org_name, 'en', { sensitivity: 'base' }));
    const twin = (a: Account) => list.some((o) => o.id !== a.id && o.org_name.toLowerCase() === a.org_name.toLowerCase());
    return list.map((a) => ({ id: a.id, label: twin(a) ? `${a.org_name} (${a.username})` : a.org_name }));
  }, [accounts]);
  // The students of the school this form is about (the organiser's list holds every school).
  const ownerId = pickAccount ? accountId : initial?.account_id;
  const own = useMemo(
    () => (ownerId ? students.filter((s) => s.account_id === ownerId) : pickAccount ? [] : students),
    [ownerId, pickAccount, students],
  );
  const teams = useMemo(() => {
    const names = new Set<string>();
    for (const s of own) if (s.category_id === categoryId && s.team_name) names.add(s.team_name);
    return [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  }, [own, categoryId]);

  const currency = settings.currency;
  // The price is under the select, not in the option: a phone cut the option off (final review, finding 15). The school's
  // form leaves it out (showPrice={false}): the organiser asked to keep the price on the school's Fees & payments tab.
  const optionText = (c: Category) => `${categoryLabel(c)}${organiser && !c.active ? ' (closed to schools)' : ''}`;
  const priceText = (c: Category) => (c.price_cents === null ? 'Price to be announced.' : `${formatMoney(c.price_cents, currency)} per student.`);

  // The age rule, live, once a valid date of birth and a category are chosen. Design 3.2: a change is checked again only
  // when the date of birth or the category changed, as the server does (correctness review 1: an edit of the team name
  // showed a refusal that the server does not apply, for example after the organiser narrowed an age range).
  const dob = dateFromParts(day, month, year);
  const maxDob = today < ref ? today : ref;
  const category = offered.find((c) => c.id === categoryId) ?? null;
  const ruleRuns = mode === 'add' || initial === undefined || dob !== initial.date_of_birth || categoryId !== initial.category_id;
  let live: { ok: boolean; text: string } | null = null;
  if (ruleRuns && dob !== null && dob >= '1920-01-01' && dob <= maxDob && category) {
    const e = checkEligibility({ first_name: firstName, last_name: lastName, date_of_birth: dob }, category, ref);
    if (e.ok) {
      live = { ok: true, text: `Born ${formatDate(dob)}: ${e.age} ${e.age === 1 ? 'year' : 'years'} old on ${formatDate(ref)}. Fits ${categoryLabel(category)}.` };
    } else {
      const labels = fittingCategories(dob, offered, ref).map(categoryLabel);
      live = { ok: false, text: `${e.error}${labels.length > 0 ? ` Categories for this age: ${labels.join(', ')}.` : ' No category fits this age.'}` };
    }
  }

  /** Whether the age rule refuses `d` in the category with this id, in a list loaded from the server (false: not in it). */
  const refusedIn = (list: Category[], id: string, d: string) => {
    const c = list.find((x) => x.id === id);
    return c !== undefined && !checkEligibility({ first_name: firstName, last_name: lastName, date_of_birth: d }, c, ref).ok;
  };

  /** A change of the given fields hides their errors and any look-alike warning (it was about the old values). */
  function edited(...names: FieldName[]) {
    setLookalike(null);
    if (names.includes('date_of_birth') || names.includes('category_id')) setRuleStale(false);
    if (names.some((n) => errors[n] !== undefined)) {
      setErrors((old) => {
        const next: Errors = { ...old };
        for (const n of names) delete next[n];
        return next;
      });
    }
  }

  async function submit(e?: FormEvent, confirmed = false) {
    e?.preventDefault();
    if (busy) return;
    setFormError(null);
    setSuccess(null);
    const ctx = { today, referenceDate: ref };
    const raw: Record<StudentField, string> = {
      first_name: firstName, last_name: lastName, date_of_birth: dob ?? '', category_id: categoryId, team_name: team,
      parent_phone: parentPhone,
    };
    const found = fieldErrors(raw, ctx);
    if (pickAccount && !sortedAccounts.some((a) => a.id === accountId)) found.account_id = CHOOSE_ACCOUNT;
    const firstWrong = FIELDS.find((f) => found[f] !== undefined);
    if (firstWrong) {
      setErrors(found);
      setLookalike(null);
      focusField(firstWrong);
      return;
    }
    // The live hint under Category already refuses this age and lists the categories that fit: it stays the one message,
    // with no request whose answer would repeat it under the date of birth (UX review 13). The organiser may have widened
    // the range since the categories were loaded (README, "Age exceptions"): load them again first, and refuse only if
    // the rule still refuses. A category that is gone is left to the server, which says so under Category (E4 point 4).
    let cats = categories;
    if (live && !live.ok) {
      let fresh: Category[] | null = null;
      if (onRefresh) {
        setBusy(true);
        fresh = await onRefresh();
        setBusy(false);
      }
      if (fresh === null || refusedIn(fresh, categoryId, dob ?? '')) {
        setErrors({});
        setLookalike(null);
        focusField('category_id');
        return;
      }
      cats = fresh;
    }
    const checked = validateStudent(raw, ctx);
    if (!checked.ok) return; // not reached: fieldErrors found nothing
    const v = checked.value;
    if (mode === 'add' && !confirmed) {
      const look = findLookalike(v, own);
      if (look) {
        setErrors({});
        setLookalike(look);
        return;
      }
    }
    setLookalike(null);
    setErrors({});
    setBusy(true);
    const input: StudentInput = {
      first_name: v.first_name, last_name: v.last_name, date_of_birth: v.date_of_birth, category_id: v.category_id,
      team_name: v.team_name ?? '', parent_phone: v.parent_phone ?? '',
    };
    const r = await onSubmit(pickAccount ? { ...input, account_id: accountId } : input);
    // The server applies the categories as they are now. After it refused the age or the category, load them again, so
    // that the list and the hint agree with its answer; until then the hint is hidden (lead decision E4, point 4).
    if (!r.ok && (r.field === 'date_of_birth' || r.field === 'category_id')) {
      setRuleStale(true);
      const fresh = onRefresh ? await onRefresh() : null;
      if (fresh !== null) {
        setRuleStale(false);
        if (r.field === 'date_of_birth' && refusedIn(fresh, v.category_id, v.date_of_birth)) {
          // The hint under Category now refuses this age and lists the categories that fit: the one message (UX review 13).
          setBusy(false);
          setErrors({});
          focusField('category_id');
          return;
        }
      }
    }
    setBusy(false);
    if (!r.ok) {
      if (isField(r.field)) {
        const next: Errors = {};
        next[r.field] = r.error;
        setErrors(next);
        focusField(r.field);
      } else {
        setFormError(r.error);
      }
      return;
    }
    if (mode === 'edit') {
      onSaved('Student updated.');
      onClose();
      return;
    }
    onSaved('Student added.');
    const c = cats.find((x) => x.id === v.category_id);
    setSuccess(`${v.first_name} ${v.last_name} added to ${c ? categoryLabel(c) : 'the category'}. Add the next student or press Done.`);
    setAdded((n) => n + 1);
    setFirstName('');
    setLastName('');
    setDay('');
    setMonth('');
    setYear('');
    setTeam('');
    setParentPhone('');
    // The success line sits at the top of the form: show it, and put the cursor in First name for the next student.
    formRef.current?.closest('dialog')?.scrollTo({ top: 0 });
    firstRef.current?.focus({ preventScroll: true });
  }

  const lookLabel = (s: Student) => {
    const c = categories.find((x) => x.id === s.category_id);
    return c ? categoryLabel(c) : 'another category';
  };

  const dobDescribedBy = errors.date_of_birth ? 'date_of_birth-error' : undefined;
  const shownLive = ruleStale ? null : live;

  return (
    <form ref={formRef} noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
      {/* Always in the form, so that a screen reader reads each new success line (finding 9); the box below has no role. */}
      <p role="status" className="sr-only">{success ?? ''}</p>
      {success && <Notice tone="success" live={false}>{success}</Notice>}
      <p className={cls.muted}>{REQUIRED_NOTE}</p>

      {pickAccount && (
        <Field label="School or club *" htmlFor="account_id" error={errors.account_id}>
          <select id="account_id" autoFocus value={accountId} aria-required="true" aria-invalid={errors.account_id !== undefined}
            aria-describedby={describedBy('account_id', false, errors.account_id)}
            onChange={(e) => { setAccountId(e.target.value); edited('account_id'); }} className={cls.select}>
            <option value="">Select…</option>
            {sortedAccounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </Field>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First name *" htmlFor="first_name" error={errors.first_name}>
          <input ref={firstRef} id="first_name" type="text" autoFocus={!pickAccount && !prefill} autoComplete="off"
            autoCapitalize="words" autoCorrect="off" spellCheck={false} value={firstName} aria-required="true"
            aria-invalid={errors.first_name !== undefined}
            aria-describedby={describedBy('first_name', false, errors.first_name)}
            onChange={(e) => { setFirstName(e.target.value); edited('first_name'); }} className={cls.input} />
        </Field>
        <Field label="Last name *" htmlFor="last_name" error={errors.last_name}>
          <input id="last_name" type="text" autoComplete="off" autoCapitalize="words" autoCorrect="off" spellCheck={false}
            value={lastName} aria-required="true" aria-invalid={errors.last_name !== undefined} aria-describedby={describedBy('last_name', false, errors.last_name)}
            onChange={(e) => { setLastName(e.target.value); edited('last_name'); }} className={cls.input} />
        </Field>
      </div>

      <fieldset className="min-w-0">
        <legend className={cls.label}>Date of birth *</legend>
        <div className="grid grid-cols-[3.5rem_minmax(0,1fr)_4.5rem] gap-2">
          <div>
            <label htmlFor="dob_day" className={SMALL_LABEL}>Day</label>
            <input id="dob_day" type="text" inputMode="numeric" maxLength={2} placeholder="DD" autoComplete="off" value={day}
              aria-required="true" aria-invalid={errors.date_of_birth !== undefined} aria-describedby={dobDescribedBy}
              onChange={(e) => { setDay(e.target.value); edited('date_of_birth'); }} className={DOB_INPUT} />
          </div>
          <div>
            <label htmlFor="dob_month" className={SMALL_LABEL}>Month</label>
            <select id="dob_month" value={month} aria-required="true" aria-invalid={errors.date_of_birth !== undefined}
              aria-describedby={dobDescribedBy}
              onChange={(e) => { setMonth(e.target.value); edited('date_of_birth'); }} className={cls.select}>
              <option value="">Month…</option>
              {MONTHS.map((name, i) => <option key={name} value={String(i + 1)}>{name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="dob_year" className={SMALL_LABEL}>Year</label>
            <input id="dob_year" type="text" inputMode="numeric" maxLength={4} placeholder="YYYY" autoComplete="off" value={year}
              aria-required="true" aria-invalid={errors.date_of_birth !== undefined} aria-describedby={dobDescribedBy}
              onChange={(e) => { setYear(e.target.value); edited('date_of_birth'); }} className={DOB_INPUT} />
          </div>
        </div>
        {errors.date_of_birth && <p id="date_of_birth-error" role="alert" className={cls.fieldError}>{errors.date_of_birth}</p>}
      </fieldset>

      <Field label="Category *" htmlFor="category_id" error={errors.category_id}
        hint={settings.allow_multi_category ? undefined : 'A student can be registered in one category only.'}>
        <select id="category_id" autoFocus={!pickAccount && prefill !== undefined} value={categoryId} aria-required="true"
          aria-invalid={errors.category_id !== undefined || (shownLive !== null && !shownLive.ok)}
          aria-describedby={[
            showPrice && category ? 'category_id-price' : '', describedBy('category_id', !settings.allow_multi_category, errors.category_id),
            shownLive ? 'category_id-live' : '',
          ].filter((x) => x).join(' ') || undefined}
          onChange={(e) => { setCategoryId(e.target.value); edited('category_id', 'date_of_birth'); }} className={cls.select}>
          <option value="">Select…</option>
          {offered.map((c) => <option key={c.id} value={c.id}>{optionText(c)}</option>)}
        </select>
        {showPrice && category && <p id="category_id-price" className={cls.hint}>{priceText(category)}</p>}
        {shownLive && <p id="category_id-live" role="status" className={shownLive.ok ? HINT_GOOD : HINT_BAD}>{shownLive.text}</p>}
      </Field>

      <Field label="Team name" htmlFor="team_name" hint="Optional. Students with the same team name are grouped in one team."
        error={errors.team_name}>
        <input id="team_name" type="text" list="team-names" autoComplete="off" value={team} aria-invalid={errors.team_name !== undefined}
          aria-describedby={describedBy('team_name', true, errors.team_name)}
          onChange={(e) => { setTeam(e.target.value); edited('team_name'); }} className={cls.input} />
        <datalist id="team-names">
          {teams.map((t) => <option key={t} value={t} />)}
        </datalist>
      </Field>

      <Field label="Parent or guardian phone" htmlFor="parent_phone" hint="Optional. Example: +961 3 123 456."
        error={errors.parent_phone}>
        <input id="parent_phone" type="tel" autoComplete="off" value={parentPhone} aria-invalid={errors.parent_phone !== undefined}
          aria-describedby={describedBy('parent_phone', true, errors.parent_phone)}
          onChange={(e) => { setParentPhone(e.target.value); edited('parent_phone'); }} className={cls.input} />
      </Field>

      {formError && <Notice tone="error">{formError}</Notice>}

      {lookalike && (
        <Notice tone="warning">
          <p id="lookalike-text">{`Already registered with the same date of birth: ${lookalike.first_name} ${lookalike.last_name} (${lookLabel(lookalike)}). Add anyway?`}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button id="lookalike-add" type="button" aria-describedby="lookalike-text" disabled={busy}
              onClick={() => void submit(undefined, true)} className={cls.btnApprove}>
              Add anyway
            </button>
            {/* Not "Cancel": the dialog's own Cancel closes it (final review, finding 7). */}
            <button type="button" onClick={() => { setLookalike(null); firstRef.current?.focus(); }} className={cls.btnRow}>
              Do not add
            </button>
          </div>
        </Notice>
      )}

      <div className="flex flex-wrap justify-end gap-2 pt-1">
        <button type="button" onClick={onClose} className={cls.btnSecondary}>{mode === 'add' && added > 0 ? 'Done' : 'Cancel'}</button>
        <button type="submit" disabled={busy} className={cls.btnPrimary}>
          {busy ? 'Saving…' : mode === 'edit' ? 'Save changes' : 'Add student'}
        </button>
      </div>
    </form>
  );
}
