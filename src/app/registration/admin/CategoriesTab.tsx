'use client';

// The categories and their prices (design 5.4, Categories & prices): a table, and an edit form in a modal that warns
// when a change touches students already registered.
import { useRef, useState, type FormEvent } from 'react';
import { priceText } from '@/lib/registration/format';
import { ageRangeLabel, categoryLabel, sortCategories } from '@/lib/registration/logic';
import type { AdminOverview, Category } from '@/lib/registration/types';
import { centsToInput, parseAmountToCents, validateCategory } from '@/lib/registration/validate';
import { api } from '../request';
import { Modal } from '../Modal';
import { Field, Notice, cls, describedBy } from '../ui';
import { TableFrame } from '../TableFrame';
import type { AdminTabProps } from './page';

type FieldName = 'name' | 'min_age' | 'max_age' | 'price' | 'sort_order' | 'active';
type Errors = Partial<Record<FieldName, string>>;

const FIELDS: readonly FieldName[] = ['name', 'min_age', 'max_age', 'price', 'sort_order', 'active'];
const isField = (f: string | undefined): f is FieldName => f !== undefined && (FIELDS as readonly string[]).includes(f);
/** Values that pass validateCategory. They stand in for a wrong field, so that one check finds every wrong field. */
const VALID: Record<FieldName, string | boolean> = { name: 'Category', min_age: '', max_age: '', price: '', sort_order: '0', active: true };
const PRICE_LIMIT = { allowZero: true, maxCents: 10_000_000 };
const TH_NUM = 'text-right px-3 py-3 text-xs font-semibold text-white/50 uppercase tracking-wider whitespace-nowrap';
const TD_NAME = 'px-3 py-2.5 text-white align-top min-w-[12rem]';
const TD_NOWRAP = 'px-3 py-2.5 text-white/80 align-top whitespace-nowrap';
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function fieldErrors(form: Record<FieldName, string | boolean>): Errors {
  const body: Record<string, string | boolean> = { ...form };
  const out: Errors = {};
  for (let i = 0; i < FIELDS.length; i++) {
    const c = validateCategory(body);
    if (c.ok || !isField(c.field) || out[c.field] !== undefined) break;
    out[c.field] = c.error;
    body[c.field] = VALID[c.field];
  }
  return out;
}

function CategoryModal({ category, usage, currency, reload, notify, onClose }: {
  category: Category; usage: { students: number; schools: number }; currency: string;
  reload: () => Promise<AdminOverview | null>; notify: AdminTabProps['notify']; onClose: () => void;
}) {
  const [name, setName] = useState(category.name);
  const [minAge, setMinAge] = useState(category.min_age === null ? '' : String(category.min_age));
  const [maxAge, setMaxAge] = useState(category.max_age === null ? '' : String(category.max_age));
  const [price, setPrice] = useState(centsToInput(category.price_cents));
  const [order, setOrder] = useState(String(category.sort_order));
  const [active, setActive] = useState(category.active);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const typed = price.trim() === '' ? null : parseAmountToCents(price, PRICE_LIMIT);
  const priceChanged = price.trim() === '' ? category.price_cents !== null : typed !== null && typed !== category.price_cents;
  const n = usage.students;

  const clear = (f: FieldName) => {
    if (errors[f] === undefined) return;
    setErrors((old) => {
      const next: Errors = { ...old };
      delete next[f];
      return next;
    });
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFormError(null);
    const form: Record<FieldName, string | boolean> = { name, min_age: minAge, max_age: maxAge, price, sort_order: order, active };
    const found = fieldErrors(form);
    const firstWrong = FIELDS.find((f) => found[f] !== undefined);
    if (firstWrong) {
      setErrors(found);
      formRef.current?.querySelector<HTMLElement>(`#cat_${firstWrong}`)?.focus();
      return;
    }
    const checked = validateCategory(form);
    if (!checked.ok) return; // not reached: fieldErrors found nothing
    const v = checked.value;
    setErrors({});
    setBusy(true);
    const r = await api<{ category: Category }>(`/api/registration/admin/categories/${category.id}`, {
      method: 'PATCH',
      json: { name: v.name, min_age: v.min_age, max_age: v.max_age, price: centsToInput(v.price_cents), active: v.active, sort_order: v.sort_order },
    });
    setBusy(false);
    if (!r.ok) {
      if (r.status === 401) {
        onClose();
        void reload();
        return;
      }
      if (isField(r.field)) {
        const next: Errors = {};
        next[r.field] = r.error;
        setErrors(next);
      } else {
        setFormError(r.error);
      }
      if (r.status === 404) void reload();
      return;
    }
    notify({ text: 'Category saved.' });
    onClose();
    void reload();
  }

  return (
    <Modal title={`Edit ${categoryLabel(category)}`} onClose={onClose}>
      <form ref={formRef} noValidate onSubmit={(e) => void submit(e)} className="space-y-4">
        <Field label="Name *" htmlFor="cat_name" error={errors.name}>
          <input id="cat_name" type="text" autoFocus autoComplete="off" value={name} aria-required="true"
            aria-invalid={errors.name !== undefined} aria-describedby={describedBy('cat_name', false, errors.name)}
            onChange={(e) => { setName(e.target.value); clear('name'); }} className={cls.input} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Youngest age" htmlFor="cat_min_age" hint="Empty: no minimum." error={errors.min_age}>
            <input id="cat_min_age" type="text" inputMode="numeric" maxLength={2} autoComplete="off" value={minAge}
              aria-invalid={errors.min_age !== undefined} aria-describedby={describedBy('cat_min_age', true, errors.min_age)}
              onChange={(e) => { setMinAge(e.target.value); clear('min_age'); }} className={cls.input} />
          </Field>
          <Field label="Oldest age" htmlFor="cat_max_age" hint="Empty: no maximum." error={errors.max_age}>
            <input id="cat_max_age" type="text" inputMode="numeric" maxLength={2} autoComplete="off" value={maxAge}
              aria-invalid={errors.max_age !== undefined} aria-describedby={describedBy('cat_max_age', true, errors.max_age)}
              onChange={(e) => { setMaxAge(e.target.value); clear('max_age'); }} className={cls.input} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Price per student (${currency})`} htmlFor="cat_price" hint="Empty: price not set yet." error={errors.price}>
            <input id="cat_price" type="text" inputMode="decimal" autoComplete="off" placeholder="50.00" value={price}
              aria-invalid={errors.price !== undefined} aria-describedby={describedBy('cat_price', true, errors.price)}
              onChange={(e) => { setPrice(e.target.value); clear('price'); }} className={cls.input} />
          </Field>
          <Field label="Display order" htmlFor="cat_sort_order" error={errors.sort_order}>
            <input id="cat_sort_order" type="text" inputMode="numeric" maxLength={3} autoComplete="off" value={order}
              aria-invalid={errors.sort_order !== undefined} aria-describedby={describedBy('cat_sort_order', false, errors.sort_order)}
              onChange={(e) => { setOrder(e.target.value); clear('sort_order'); }} className={cls.input} />
          </Field>
        </div>
        <div>
          <label className={cls.checkRow}>
            <input id="cat_active" type="checkbox" checked={active} aria-describedby={errors.active ? 'cat_active-error' : undefined}
              onChange={(e) => { setActive(e.target.checked); clear('active'); }}
              className={cls.checkbox} />
            <span>Schools can register students in this category</span>
          </label>
          {errors.active && <p id="cat_active-error" role="alert" className={cls.fieldError}>{errors.active}</p>}
        </div>

        {priceChanged && n > 0 && (
          <Notice tone="warning">
            {`${plural(n, 'registration', 'registrations')} of ${plural(usage.schools, 'school', 'schools')} ${n === 1 ? 'is' : 'are'
            } in this category. Their total changes now, also for schools that already paid.`}
          </Notice>
        )}
        {!active && n > 0 && (
          <Notice tone="warning">Students already registered stay in this category and are still charged.</Notice>
        )}
        {formError && <Notice tone="error">{formError}</Notice>}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={cls.btnSecondary}>Cancel</button>
          <button type="submit" disabled={busy} className={cls.btnPrimary}>{busy ? 'Saving…' : 'Save category'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function CategoriesTab({ data, reload, notify }: AdminTabProps) {
  const [editing, setEditing] = useState<Category | null>(null);
  const currency = data.settings.currency;
  const usage = (id: string) => {
    const row = data.byCategory.find((r) => r.category.id === id);
    return { students: row?.students ?? 0, schools: row?.schools ?? 0 };
  };

  return (
    <div className="space-y-4">
      <Notice tone="info">
        Prices are per student in each category: a student registered in two categories is charged twice. A category
        without a price shows “price to be announced” to schools and is not counted in totals. Changing an age range does
        not change students already registered.
      </Notice>

      <TableFrame label="Categories">
        <table className={cls.table}>
          <thead className={cls.thead}>
            <tr>
              <th className={TH_NUM}>Order</th>
              <th className={cls.th}>Category</th>
              <th className={cls.th}>Ages</th>
              <th className={TH_NUM}>Price per student</th>
              <th className={cls.th}>Active</th>
              <th className={TH_NUM}>Registrations</th>
              <th className={cls.thAction}><span className="sr-only">Edit</span></th>
            </tr>
          </thead>
          <tbody className={cls.tbody}>
            {sortCategories(data.categories).map((c) => (
              <tr key={c.id} className={cls.tr}>
                <td className={cls.tdNum}>{c.sort_order}</td>
                <td className={TD_NAME}>{categoryLabel(c)}</td>
                <td className={TD_NOWRAP}>{ageRangeLabel(c.min_age, c.max_age)}</td>
                <td className={cls.tdNum}>{priceText(c.price_cents, currency)}</td>
                <td className={TD_NOWRAP}>{c.active ? 'Yes' : 'No'}</td>
                <td className={cls.tdNum}>{usage(c.id).students}</td>
                <td className={cls.tdAction}>
                  <button type="button" onClick={() => { notify(null); setEditing(c); }} className={cls.btnRow}>Edit</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>

      {editing && (
        <CategoryModal key={editing.id} category={editing} usage={usage(editing.id)} currency={currency} reload={reload}
          notify={notify} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
