'use client';

// Every school's students (design 5.4, Students): search and filters, the Excel file of the rows shown (5.5), and add,
// edit and remove at any time (the organiser is not bound by the registration window). The date a student was added is
// in the Excel file only, so that the table fits a 1280 px laptop (UX review 11). Simulator sign-up (design 5.6): a column
// with each student's simulator code and Copy (the message for the family), for the codes the organiser hands out.
import { useMemo, useRef, useState } from 'react';
import { exportFileName, exportSheets, STUDENT_SHEET_WIDTHS } from '@/lib/registration/export';
import { formatDate, formatSimCode, simCodeMessage } from '@/lib/registration/format';
import { ageOn, categoryLabel, searchMatches, sortCategories, sortStudents } from '@/lib/registration/logic';
import type { Account, Student, StudentInput } from '@/lib/registration/types';
import CopyButton from '../CopyButton';
import { api, type ApiResult } from '../request';
import StudentForm from '../StudentForm';
import { Modal } from '../Modal';
import { Badge, Field, Notice, cls } from '../ui';
import { TableFrame } from '../TableFrame';
import type { AdminTabProps } from './page';

type FormTarget = { mode: 'add' } | { mode: 'edit'; student: Student };

const TD_NAME = 'px-3 py-2.5 text-white align-top min-w-[9rem]';
const TD_WIDE = 'px-3 py-2.5 text-white/80 align-top min-w-[10rem]';
const TD_NOWRAP = 'px-3 py-2.5 text-white/80 align-top whitespace-nowrap';
const ROW_BUTTONS = 'flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:justify-end';
// On a phone the student comes first, with the school and its account status under the name: the school columns took the
// whole frame and the name was 2% visible (final review, finding 6).
const TH_WIDE_ONLY = 'hidden text-left px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap sm:table-cell';
const TD_WIDE_ONLY = 'hidden px-3 py-2.5 text-white/80 align-top min-w-[10rem] sm:table-cell';
const TD_WIDE_ONLY_NARROW = 'hidden px-3 py-2.5 text-white/80 align-top sm:table-cell';
// The simulator code above its Copy, in small fixed-width letters, under a header that may wrap: the column stays narrow,
// and the age header may wrap too, so that the table keeps the width it had before the column.
const TH_WRAP = cls.th.replace('whitespace-nowrap', '');
const EXPORT_FAILED = 'The Excel file could not be made. Please try again.';

/**
 * The texts the search looks in: each name, the full name in both orders (a name pasted from WhatsApp; correctness review
 * of the pages, finding 4), the team and the school. The parent's phone is searched as digits.
 */
export function studentSearchTexts(s: Student, orgName: string | undefined): string[] {
  return [s.first_name, s.last_name, `${s.first_name} ${s.last_name}`, `${s.last_name} ${s.first_name}`, s.team_name ?? '', orgName ?? ''];
}

export default function StudentsTab({ data, reload, notify }: AdminTabProps) {
  const [query, setQuery] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [approvedOnly, setApprovedOnly] = useState(false);
  const [form, setForm] = useState<(FormTarget & { key: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const formKey = useRef(0);
  const ref = data.settings.reference_date;

  const accountById = useMemo(() => new Map(data.accounts.map((a) => [a.id, a] as const)), [data.accounts]);
  const categoryById = useMemo(() => new Map(data.categories.map((c) => [c.id, c] as const)), [data.categories]);
  const accountsByName = useMemo(
    () => [...data.accounts].sort((a, b) => a.org_name.localeCompare(b.org_name, 'en', { sensitivity: 'base' })
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    [data.accounts],
  );
  // Two accounts with the same name are told apart by their username in the filter.
  const schoolOption = (a: Account) => (
    data.accounts.some((o) => o.id !== a.id && o.org_name.toLowerCase() === a.org_name.toLowerCase())
      ? `${a.org_name} (${a.username})` : a.org_name
  );
  const categories = useMemo(() => sortCategories(data.categories), [data.categories]);
  const sorted = useMemo(() => sortStudents(data.students, data.categories, data.accounts), [data]);
  const rows = useMemo(() => sorted.filter((s) => {
    const a = accountById.get(s.account_id);
    if (schoolId !== '' && s.account_id !== schoolId) return false;
    if (categoryId !== '' && s.category_id !== categoryId) return false;
    if (approvedOnly && a?.status !== 'approved') return false;
    return searchMatches(query, studentSearchTexts(s, a?.org_name), [s.parent_phone ?? '']);
  }), [sorted, accountById, schoolId, categoryId, approvedOnly, query]);

  function openForm(target: FormTarget) {
    formKey.current += 1;
    setError(null);
    setForm({ ...target, key: formKey.current });
  }

  async function submit(target: FormTarget, input: StudentInput & { account_id?: string }): Promise<ApiResult<{ student: Student }>> {
    notify(null);
    const r = target.mode === 'edit'
      ? await api<{ student: Student }>(`/api/registration/admin/students/${target.student.id}`, { method: 'PATCH', json: input })
      : await api<{ student: Student }>('/api/registration/admin/students', { method: 'POST', json: input });
    if (!r.ok && r.status === 401) {
      setForm(null);
      void reload();
    } else if (!r.ok && r.status === 404) {
      void reload(); // removed elsewhere
    }
    return r;
  }

  async function remove(s: Student) {
    const a = accountById.get(s.account_id);
    const c = categoryById.get(s.category_id);
    const label = c ? categoryLabel(c) : 'its category';
    if (!window.confirm(`Remove ${s.first_name} ${s.last_name} (${a?.org_name ?? 'unknown school'}) from ${label}?`)) return;
    setError(null);
    notify(null);
    setBusyId(s.id);
    const r = await api<{ ok: true }>(`/api/registration/admin/students/${s.id}`, { method: 'DELETE' });
    setBusyId(null);
    if (!r.ok) {
      if (r.status === 401) {
        void reload();
        return;
      }
      setError(r.error);
      if (r.status === 404) void reload();
      return;
    }
    notify({ text: 'Student removed.' });
    void reload();
  }

  // The rows shown, as an Excel file (5.5). xlsx loads only now, so it stays out of the first page load.
  async function download() {
    if (exporting || rows.length === 0) return;
    setError(null);
    setExporting(true);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      for (const sheet of exportSheets(rows, data.accounts, data.categories, data.settings, categoryId === '' ? null : categoryId)) {
        const ws = XLSX.utils.aoa_to_sheet(sheet.rows);
        ws['!cols'] = STUDENT_SHEET_WIDTHS.map((wch) => ({ wch }));
        XLSX.utils.book_append_sheet(wb, ws, sheet.name);
      }
      const code = categoryById.get(categoryId)?.code;
      const school = accountById.get(schoolId);
      XLSX.writeFile(wb, exportFileName(data.window.today, code, school?.org_name, query.trim() !== '' || approvedOnly, school?.username));
    } catch {
      setError(EXPORT_FAILED);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Search" htmlFor="student_search">
          <input id="student_search" type="search" placeholder="Search: student or school" value={query} autoComplete="off"
            autoCorrect="off" spellCheck={false} onChange={(e) => setQuery(e.target.value)} className={cls.input} />
        </Field>
        <Field label="School or club" htmlFor="student_school">
          <select id="student_school" value={schoolId} onChange={(e) => setSchoolId(e.target.value)} className={cls.select}>
            <option value="">All schools</option>
            {accountsByName.map((a) => <option key={a.id} value={a.id}>{schoolOption(a)}</option>)}
          </select>
        </Field>
        <Field label="Category" htmlFor="student_category">
          <select id="student_category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={cls.select}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{categoryLabel(c)}</option>)}
          </select>
        </Field>
        <Field label="Accounts" htmlFor="student_accounts">
          <select id="student_accounts" value={approvedOnly ? 'approved' : 'all'}
            onChange={(e) => setApprovedOnly(e.target.value === 'approved')} className={cls.select}>
            <option value="all">All accounts</option>
            <option value="approved">Approved accounts only</option>
          </select>
        </Field>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={exporting || rows.length === 0} onClick={() => void download()} className={cls.btnExport}>
          {`Download Excel (${rows.length})`}
        </button>
        <p className="order-last w-full text-xs text-white/50 sm:order-none sm:w-auto sm:min-w-0 sm:flex-1">{"Contains children's personal data. Do not forward it."}</p>
        <button type="button" onClick={() => openForm({ mode: 'add' })} className={cls.btnPrimary}>Add a student</button>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {rows.length === 0 ? (
        <div className={cls.card}>
          <p className="text-sm text-white/60">{data.students.length === 0 ? 'No students yet.' : 'No students match these filters.'}</p>
        </div>
      ) : (
        <TableFrame label="Students">
          <table className={cls.table}>
            <thead className={cls.thead}>
              <tr>
                <th className={TH_WIDE_ONLY}>School or club</th>
                <th className={TH_WIDE_ONLY}>Account</th>
                <th className={cls.th}>Student</th>
                <th className={cls.th}>Date of birth</th>
                <th className={TH_WRAP}>{`Age on ${formatDate(ref)}`}</th>
                <th className={cls.th}>Category</th>
                <th className={cls.th}>Team</th>
                <th className={cls.th}>Parent phone</th>
                <th className={TH_WRAP}>Simulator code</th>
                <th className={cls.thAction}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className={cls.tbody}>
              {rows.map((s) => {
                const a = accountById.get(s.account_id);
                const c = categoryById.get(s.category_id);
                return (
                  <tr key={s.id} className={cls.tr}>
                    <td className={TD_WIDE_ONLY}>{a?.org_name ?? '—'}</td>
                    <td className={TD_WIDE_ONLY_NARROW}>{a ? <Badge status={a.status} /> : '—'}</td>
                    <td className={TD_NAME}>
                      {`${s.first_name} ${s.last_name}`}
                      <div className="mt-0.5 space-y-1 text-xs text-white/60 sm:hidden">
                        <div className="break-words">{a?.org_name ?? '—'}</div>
                        {a && <Badge status={a.status} />}
                      </div>
                    </td>
                    <td className={TD_NOWRAP}>{formatDate(s.date_of_birth)}</td>
                    <td className={TD_NOWRAP}>{ageOn(s.date_of_birth, ref)}</td>
                    <td className={TD_WIDE}>{c ? categoryLabel(c) : '—'}</td>
                    <td className={cls.td}>{s.team_name ?? '—'}</td>
                    <td className={TD_NOWRAP}>{s.parent_phone ?? '—'}</td>
                    <td className="px-2 py-2.5 align-top whitespace-nowrap">
                      <span className="flex flex-col items-start gap-1">
                        <span className="font-mono text-xs text-white">{formatSimCode(s.sim_code)}</span>
                        <CopyButton text={simCodeMessage(s.sim_code)} ariaLabel={`Copy the simulator code of ${s.first_name} ${s.last_name}`} />
                      </span>
                    </td>
                    <td className={cls.tdAction}>
                      <div className={ROW_BUTTONS}>
                        <button type="button" onClick={() => openForm({ mode: 'edit', student: s })} className={cls.btnRow}
                          aria-label={`Edit ${s.first_name} ${s.last_name}`}>
                          Edit
                        </button>
                        <button type="button" disabled={busyId === s.id} onClick={() => void remove(s)} className={cls.btnRowDanger}
                          aria-label={`Remove ${s.first_name} ${s.last_name}`}>
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableFrame>
      )}

      {form && (
        <Modal title={form.mode === 'edit' ? 'Edit student' : 'Add a student'} onClose={() => setForm(null)}>
          <StudentForm
            key={form.key}
            mode={form.mode}
            categories={data.categories}
            settings={data.settings}
            today={data.window.today}
            students={data.students}
            initial={form.mode === 'edit' ? form.student : undefined}
            accounts={form.mode === 'add' ? data.accounts : undefined}
            organiser
            onSubmit={(input) => submit(form, input)}
            onSaved={(message) => {
              notify({ text: message });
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
