'use client';

// The school's students, one table per category, with add, edit, "add to another category" and remove while
// registration is open (design 5.3.6). On a phone the date of birth, the age and the team sit under the name, so that the
// table fits the screen with its buttons (UX review 6). No price on this tab: the organiser asked to keep it in its own
// tab (Fees & payments), so each category says how many registrations and teams it has, and the guide and the student
// form leave the price out. Simulator sign-up (design 5.3): each student has a personal simulator code, shown in its
// row with Copy (one message for one family; under the name below 1280 px), and "Copy all codes" copies the list in the
// order of the tables. The codes are shown and copied also when registration is closed: they keep working. Class code
// per club: above them, the club's class code for its students who are not registered for the competition, with Copy and
// "New class code" (only for an approved club whose database has class codes: data.class_code is null otherwise).
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { classCodeMessage, formatDate, formatSimCode, simCodeList, simCodeMessage } from '@/lib/registration/format';
import { ageOn, categoryLabel, categoryRoster, countStudents, sortCategories, sortStudents } from '@/lib/registration/logic';
import type { SchoolDashboard, Student, StudentInput } from '@/lib/registration/types';
import CopyButton from '../CopyButton';
import { api, type ApiResult } from '../request';
import StudentForm from '../StudentForm';
import { Modal } from '../Modal';
import { CategoryGuide, Notice, cls } from '../ui';
import { TableFrame } from '../TableFrame';

type FormTarget = { mode: 'add'; prefill?: Partial<StudentInput> } | { mode: 'edit'; student: Student };

const TD_NAME = 'px-3 py-2.5 text-white align-top min-w-[8rem]';
const TH_WIDE_ONLY = `${cls.th} hidden sm:table-cell`;
const TD_WIDE_ONLY = 'hidden px-3 py-2.5 text-white/80 align-top sm:table-cell';
const TD_WIDE_ONLY_NOWRAP = `${TD_WIDE_ONLY} whitespace-nowrap`;
// The code column must not push the table past its frame (it fitted a 1024 px laptop before the column): the column is
// there from xl (1280 px) up, with the code above its Copy in small fixed-width letters; below xl the code sits under the
// name, as on a phone. The age header may wrap.
const TH_WIDE_WRAP = `${cls.th.replace('whitespace-nowrap', '')} hidden sm:table-cell`;
const TH_CODE = `${cls.th.replace('whitespace-nowrap', '')} hidden xl:table-cell`;
const TD_CODE = 'hidden px-2 py-2.5 align-top whitespace-nowrap xl:table-cell';
const CODE = 'font-mono text-xs text-white';
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The class code card: the code, Copy, "New class code" (after a confirm) and what the code is for. */
function ClassCodeCard({ code, reload, notify, onError, sessionEnded }: {
  code: string; reload: () => Promise<SchoolDashboard | null>; notify: (text: string | null) => void;
  onError: (text: string | null) => void; sessionEnded: () => void;
}) {
  const [busy, setBusy] = useState(false);
  async function renew() {
    if (!window.confirm('Make a new class code? The old code stops working at once.')) return;
    onError(null);
    notify(null);
    setBusy(true);
    const r = await api<{ class_code: string }>('/api/registration/class-code', { method: 'POST', json: {} });
    setBusy(false);
    if (!r.ok) {
      if (r.status === 401) {
        sessionEnded();
        return;
      }
      onError(r.error);
      if (r.status === 403) void reload();
      return;
    }
    notify(`New class code: ${formatSimCode(r.data.class_code)}. The old code no longer works.`);
    void reload();
  }
  return (
    <section aria-labelledby="class-code-title" className={`${cls.card} space-y-2 text-sm text-white/80`}>
      <h3 id="class-code-title" className="text-base font-semibold text-white">Class code</h3>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-mono text-lg text-white select-all">{formatSimCode(code)}</span>
        <CopyButton text={classCodeMessage(code)} ariaLabel="Copy the class code" />
        <button type="button" onClick={() => void renew()} disabled={busy} className={cls.btnRow}>New class code</button>
      </div>
      <p>
        Give this code in class to your students who are not registered for the competition. It registers nobody. It opens the
        starter and intermediate examples of the simulators.
      </p>
      <p>
        Anyone with this code can use the simulators, so do not post it in public. If it leaks, make a new class code: the old
        one then stops working.
      </p>
    </section>
  );
}

export default function StudentsTab({ data, reload, notify, startAdding }: {
  data: SchoolDashboard; reload: () => Promise<SchoolDashboard | null>; notify: (text: string | null) => void; startAdding: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState<(FormTarget & { key: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const formKey = useRef(0);
  const open = data.window.open;
  const multi = data.settings.allow_multi_category;
  const ref = data.settings.reference_date;
  const currency = data.settings.currency;

  function openForm(target: FormTarget) {
    formKey.current += 1;
    setForm({ ...target, key: formKey.current });
  }

  // "Add your first student" on the Overview opens the form once.
  useEffect(() => {
    if (startAdding && open) openForm({ mode: 'add' });
  }, [startAdding]); // eslint-disable-line react-hooks/exhaustive-deps

  const sessionEnded = () => router.replace('/registration/login?expired=1');

  async function submit(target: FormTarget, input: StudentInput): Promise<ApiResult<{ student: Student }>> {
    notify(null);
    const r = target.mode === 'edit'
      ? await api<{ student: Student }>(`/api/registration/students/${target.student.id}`, { method: 'PATCH', json: input })
      : await api<{ student: Student }>('/api/registration/students', { method: 'POST', json: input });
    if (!r.ok && r.status === 401) sessionEnded();
    else if (!r.ok && (r.status === 403 || r.status === 404)) void reload(); // registration closed, status changed, or removed elsewhere
    return r;
  }

  async function remove(s: Student, label: string) {
    if (!window.confirm(`Remove ${s.first_name} ${s.last_name} from ${label}?`)) return;
    setError(null);
    notify(null);
    setBusyId(s.id);
    const r = await api<{ ok: true }>(`/api/registration/students/${s.id}`, { method: 'DELETE' });
    setBusyId(null);
    if (!r.ok) {
      if (r.status === 401) {
        sessionEnded();
        return;
      }
      setError(r.error);
      if (r.status === 403 || r.status === 404) void reload();
      return;
    }
    notify('Student removed.');
    void reload();
  }

  const groups = sortCategories(data.categories)
    .map((c) => ({ c, rows: sortStudents(data.students.filter((s) => s.category_id === c.id), data.categories) }))
    .filter((g) => g.rows.length > 0);
  // The teams of each category, counted as on the Overview (a team name in one category, without case or extra spaces).
  const teamsIn = new Map(categoryRoster(data.students, data.categories).rows.map((r) => [r.category_id, r.teams.length]));
  const n = data.students.length;
  const children = countStudents(data.students);
  const codesText = simCodeList(data.account.org_name, groups.flatMap(({ c, rows }) => rows.map((s) => ({
    first_name: s.first_name, last_name: s.last_name, category: categoryLabel(c), sim_code: s.sim_code,
  }))));
  const countText = children === n
    ? plural(n, 'student', 'students')
    : `${plural(children, 'student', 'students')} · ${plural(n, 'registration', 'registrations')}`;

  return (
    <div className="space-y-6">
      <CategoryGuide categories={data.categories} referenceDate={ref} currency={currency} prices={false} />

      {(open || n > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {open && <button type="button" onClick={() => openForm({ mode: 'add' })} className={cls.btnPrimary}>Add a student</button>}
          {n > 0 && <p className={cls.muted}>{countText}</p>}
        </div>
      )}

      {data.class_code !== null && (
        <ClassCodeCard code={data.class_code} reload={reload} notify={notify} onError={setError} sessionEnded={sessionEnded} />
      )}

      <div className={`${cls.card} space-y-2 text-sm text-white/80`}>
        <p>
          <strong className="text-white">Simulator codes.</strong>
          {' Each student you add here is registered for the MakeX 2027 competition in that category and gets a personal code for '
            + 'the simulators of www.makexlebanon.com. '
            + (data.class_code !== null ? 'For your other students, use the class code. ' : '')
            + 'Give each student only their own code. A student types the code once on their device. For young children, type it '
            + 'for them once: it stays saved. On a shared tablet, press “Forget this code on this device” in the simulator at the '
            + 'end of the lesson.'}
        </p>
        {data.account.sim_consent_at !== null && (
          <p>We record on which days each code is used, and in which simulator. No time, no score, no device.</p>
        )}
        {n > 0 && (
          <div className="space-y-1 pt-1">
            <CopyButton text={codesText} label="Copy all codes" />
            <p className="text-xs text-white/60">Do not post the list in a class group: each student should see only their own code.</p>
          </div>
        )}
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {groups.length === 0 ? (
        <div className={cls.card}>
          <p className="text-sm text-white/70">
            {open
              ? 'No students yet. Use the “Add a student” button to register your first student.'
              : 'No students were registered before registration closed.'}
          </p>
        </div>
      ) : groups.map(({ c, rows }) => {
        const label = categoryLabel(c);
        return (
          <section key={c.id} className="space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className={cls.h2}>{label}</h2>
              <p className={cls.muted}>{`${plural(rows.length, 'student', 'students')} · ${plural(teamsIn.get(c.id) ?? 0, 'team', 'teams')}`}</p>
            </div>
            <TableFrame label={`Students in ${label}`}>
              <table className={cls.table}>
                <thead className={cls.thead}>
                  <tr>
                    <th className={cls.th}>Name</th>
                    <th className={TH_WIDE_ONLY}>Date of birth</th>
                    <th className={TH_WIDE_WRAP}>{`Age on ${formatDate(ref)}`}</th>
                    <th className={TH_WIDE_ONLY}>Team</th>
                    <th className={TH_WIDE_ONLY}>Parent phone</th>
                    <th className={TH_CODE}>Simulator code</th>
                    {open && <th className={cls.thAction}><span className="sr-only">Actions</span></th>}
                  </tr>
                </thead>
                <tbody className={cls.tbody}>
                  {rows.map((s) => (
                    <tr key={s.id} className={cls.tr}>
                      <td className={TD_NAME}>
                        {`${s.first_name} ${s.last_name}`}
                        <div className="mt-0.5 text-xs text-white/60 sm:hidden">
                          {[formatDate(s.date_of_birth), plural(ageOn(s.date_of_birth, ref), 'year', 'years'), s.team_name ? `Team ${s.team_name}` : '']
                            .filter((x) => x !== '').join(' · ')}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 xl:hidden">
                          <span className={CODE}>{formatSimCode(s.sim_code)}</span>
                          <CopyButton text={simCodeMessage(s.sim_code)} ariaLabel={`Copy the simulator code of ${s.first_name} ${s.last_name}`} />
                        </div>
                      </td>
                      <td className={TD_WIDE_ONLY_NOWRAP}>{formatDate(s.date_of_birth)}</td>
                      <td className={TD_WIDE_ONLY_NOWRAP}>{ageOn(s.date_of_birth, ref)}</td>
                      <td className={TD_WIDE_ONLY}>{s.team_name ?? '—'}</td>
                      <td className={TD_WIDE_ONLY_NOWRAP}>{s.parent_phone ?? '—'}</td>
                      <td className={TD_CODE}>
                        <span className="flex flex-col items-start gap-1">
                          <span className={CODE}>{formatSimCode(s.sim_code)}</span>
                          <CopyButton text={simCodeMessage(s.sim_code)} ariaLabel={`Copy the simulator code of ${s.first_name} ${s.last_name}`} />
                        </span>
                      </td>
                      {open && (
                        <td className={cls.tdAction}>
                          <div className="flex flex-col items-end gap-2 sm:flex-row sm:items-center sm:justify-end sm:gap-1">
                            <button type="button" onClick={() => openForm({ mode: 'edit', student: s })} className={cls.btnRow}
                              aria-label={`Edit ${s.first_name} ${s.last_name}`}>
                              Edit
                            </button>
                            {multi && (
                              <button type="button" className={cls.btnRow} aria-label={`Add ${s.first_name} ${s.last_name} to another category`}
                                onClick={() => openForm({
                                mode: 'add',
                                prefill: { first_name: s.first_name, last_name: s.last_name, date_of_birth: s.date_of_birth, parent_phone: s.parent_phone ?? '' },
                              })}>
                                Add to another category
                              </button>
                            )}
                            <button type="button" disabled={busyId === s.id} onClick={() => void remove(s, label)} className={cls.btnRowDanger}
                              aria-label={`Remove ${s.first_name} ${s.last_name} from ${label}`}>
                              Remove
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableFrame>
          </section>
        );
      })}

      {form && (
        <Modal title={form.mode === 'edit' ? 'Edit student' : 'Add a student'} onClose={() => setForm(null)}>
          <StudentForm
            key={form.key}
            mode={form.mode}
            categories={data.categories}
            settings={data.settings}
            today={data.window.today}
            students={data.students}
            showPrice={false}
            initial={form.mode === 'edit' ? form.student : undefined}
            prefill={form.mode === 'add' ? form.prefill : undefined}
            onSubmit={(input) => submit(form, input)}
            onSaved={(message) => {
              notify(message);
              void reload();
            }}
            onClose={() => setForm(null)}
            onRefresh={async () => (await reload())?.categories ?? null}
          />
        </Modal>
      )}
    </div>
  );
}
