import { useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import CategoryIcon from '@/components/complaints/CategoryIcon.jsx';
import { CATEGORY_ICONS } from '@/components/complaints/categoryIcons.js';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import Select from '@/components/ui/Select.jsx';
import Switch from '@/components/ui/Switch.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { cn } from '@/utils/cn.js';
import { getErrorMessage } from '@/utils/errors.js';
import EntityFormModal from '../components/EntityFormModal.jsx';

const move = (list, index, delta) => {
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(index + delta, 0, item);
  return next.map((entry) => entry.id);
};

function IconButton({ icon: Icon, label, onClick, disabled, tone }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        'rounded-lg p-1.5 transition disabled:pointer-events-none disabled:opacity-30',
        tone === 'danger' ? 'text-slate-400 hover:bg-red-50 hover:text-red-600' : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700',
      )}
    >
      <Icon className="size-4" />
    </button>
  );
}

export default function CategoriesPage() {
  useDocumentTitle('Categories & problems');
  const toast = useToast();
  const { data: loaded, loading, error, reload } = useAsync((signal) => adminApi.categories.list({ signal }), []);
  const departments = useAsync((signal) => adminApi.departments.list({ signal }), []);
  const [catalogue, setCatalogue] = useState(null);
  const [modal, setModal] = useState(null); // { type: 'category'|'problem', item?, categoryId? }
  const [confirm, setConfirm] = useState(null); // { type, item }
  const [busy, setBusy] = useState(false);
  const categories = catalogue ?? loaded;

  const apply = async (call, message) => {
    try {
      setCatalogue(await call());
      if (message) toast.success(message);
      return true;
    } catch (err) {
      toast.error(getErrorMessage(err));
      return false;
    }
  };

  if (loading && !categories) return <PageLoader />;
  if (error && !categories) return <ErrorState onRetry={reload} />;

  return (
    <>
      <PageHeader
        title="Categories & problems"
        description="What students can choose when raising a complaint. Inactive items are hidden from new complaints; existing complaints keep their original details."
        actions={
          <Button leftIcon={Plus} onClick={() => setModal({ type: 'category' })}>
            New category
          </Button>
        }
      />

      {categories.length === 0 ? (
        <Card>
          <EmptyState icon={Tags} title="No categories yet" action={<Button onClick={() => setModal({ type: 'category' })}>Create a category</Button>} />
        </Card>
      ) : (
        <div className="space-y-4">
          {categories.map((category, index) => (
            <Card key={category.id} className={cn(!category.isActive && 'opacity-75')}>
              <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
                <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', category.isActive ? 'bg-brand-50 text-brand-600' : 'bg-slate-100 text-slate-400')}>
                  <CategoryIcon icon={category.icon} className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                    {category.name}
                    {!category.isActive && <Badge size="sm">Inactive</Badge>}
                    <span className="text-xs font-normal text-slate-500">{category.complaintCount} complaint(s)</span>
                    {category.department ? (
                      <Badge size="sm" tone="indigo">
                        {category.department.name}
                      </Badge>
                    ) : (
                      <Badge size="sm" tone="amber">
                        No department
                      </Badge>
                    )}
                    {category.requiresStateClassification && (
                      <Badge size="sm" tone="teal">
                        Asks for state / menu section
                      </Badge>
                    )}
                  </p>
                  {category.description && <p className="truncate text-sm text-slate-500">{category.description}</p>}
                </div>
                <div className="flex items-center gap-1">
                  <IconButton icon={ArrowUp} label="Move up" disabled={index === 0} onClick={() => apply(() => adminApi.categories.reorder(move(categories, index, -1)))} />
                  <IconButton icon={ArrowDown} label="Move down" disabled={index === categories.length - 1} onClick={() => apply(() => adminApi.categories.reorder(move(categories, index, 1)))} />
                  <IconButton icon={Pencil} label="Edit category" onClick={() => setModal({ type: 'category', item: category })} />
                  <IconButton icon={Trash2} label="Delete category" tone="danger" onClick={() => setConfirm({ type: 'category', item: category })} />
                  <span className="ml-2">
                    <Switch
                      checked={category.isActive}
                      label={`${category.name} active`}
                      onChange={(isActive) => apply(() => adminApi.categories.update(category.id, { isActive }), isActive ? 'Category activated.' : 'Category deactivated.')}
                    />
                  </span>
                </div>
              </div>
              <ul className="divide-y divide-slate-50">
                {category.problems.map((problem, problemIndex) => (
                  <li key={problem.id} className={cn('flex items-center gap-3 px-5 py-2.5', !problem.isActive && 'opacity-60')}>
                    <span className="min-w-0 flex-1 text-sm text-slate-800">
                      {problem.title}
                      {problem.isOther && (
                        <Badge size="sm" tone="brand" className="ml-2">
                          Free text
                        </Badge>
                      )}
                      {!problem.isActive && (
                        <Badge size="sm" className="ml-2">
                          Inactive
                        </Badge>
                      )}
                      <span className="ml-2 text-xs text-slate-400">{problem.complaintCount} used</span>
                    </span>
                    <IconButton
                      icon={ArrowUp}
                      label="Move up"
                      disabled={problemIndex === 0}
                      onClick={() => apply(() => adminApi.categories.reorderProblems(category.id, move(category.problems, problemIndex, -1)))}
                    />
                    <IconButton
                      icon={ArrowDown}
                      label="Move down"
                      disabled={problemIndex === category.problems.length - 1}
                      onClick={() => apply(() => adminApi.categories.reorderProblems(category.id, move(category.problems, problemIndex, 1)))}
                    />
                    <IconButton icon={Pencil} label="Edit problem" onClick={() => setModal({ type: 'problem', item: problem, categoryId: category.id })} />
                    <IconButton icon={Trash2} label="Delete problem" tone="danger" onClick={() => setConfirm({ type: 'problem', item: problem })} />
                    <Switch
                      size="sm"
                      checked={problem.isActive}
                      label={`${problem.title} active`}
                      onChange={(isActive) => apply(() => adminApi.categories.updateProblem(problem.id, { isActive }), isActive ? 'Problem activated.' : 'Problem deactivated.')}
                    />
                  </li>
                ))}
              </ul>
              <div className="border-t border-slate-100 px-5 py-3">
                <Button size="sm" variant="ghost" leftIcon={Plus} onClick={() => setModal({ type: 'problem', categoryId: category.id })} className="-ml-2">
                  Add problem
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {modal?.type === 'category' && (
        <EntityFormModal
          open
          onClose={() => setModal(null)}
          title={modal.item ? 'Edit category' : 'New category'}
          description={modal.item ? undefined : 'An "Other Problem" option (free text) is added automatically.'}
          initialValues={{
            name: modal.item?.name ?? '',
            description: modal.item?.description ?? '',
            icon: modal.item?.icon ?? 'wrench',
            departmentId: modal.item?.department ? String(modal.item.department.id) : '',
            requiresStateClassification: modal.item?.requiresStateClassification ?? false,
          }}
          validate={(values) => (values.name.trim().length < 2 ? { name: 'Enter a category name' } : {})}
          onSubmit={async (values) => {
            const body = {
              name: values.name.trim(),
              description: values.description.trim() || null,
              icon: values.icon,
              departmentId: values.departmentId ? Number(values.departmentId) : null,
              requiresStateClassification: values.requiresStateClassification,
            };
            // Errors propagate so the form can show them next to the right field.
            setCatalogue(await (modal.item ? adminApi.categories.update(modal.item.id, body) : adminApi.categories.create(body)));
            toast.success(modal.item ? 'Category updated.' : 'Category created.');
            setModal(null);
          }}
        >
          {({ values, set, errors }) => (
            <>
              <FormField label="Name" htmlFor="category-name" error={errors.name} required>
                <Input id="category-name" maxLength={60} value={values.name} onChange={set('name')} error={errors.name} autoFocus />
              </FormField>
              <FormField label="Description" htmlFor="category-description" error={errors.description}>
                <Textarea id="category-description" rows={2} maxLength={300} value={values.description} onChange={set('description')} />
              </FormField>
              <FormField label="Handled by department" htmlFor="category-department" error={errors.departmentId} hint="New complaints go to this department's default supervisor.">
                <Select
                  id="category-department"
                  value={values.departmentId}
                  onChange={set('departmentId')}
                  placeholder="No department (admin routes manually)"
                  options={(departments.data ?? []).map((department) => ({ value: String(department.id), label: department.name }))}
                />
              </FormField>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <span>
                  Ask students for the state / menu section
                  <span className="block text-xs text-slate-500">For Food complaints (TN, AP, KL…).</span>
                </span>
                <Switch checked={values.requiresStateClassification} onChange={set('requiresStateClassification')} label="Ask for state / menu section" />
              </div>
              <FormField label="Icon">
                <div role="radiogroup" aria-label="Icon" className="grid grid-cols-10 gap-1.5">
                  {Object.keys(CATEGORY_ICONS).map((key) => (
                    <label
                      key={key}
                      title={key}
                      className={cn(
                        'grid aspect-square cursor-pointer place-items-center rounded-lg border transition has-focus-visible:ring-4 has-focus-visible:ring-brand-500/25',
                        values.icon === key ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 text-slate-500 hover:border-slate-300',
                      )}
                    >
                      <input type="radio" name="icon" className="sr-only" checked={values.icon === key} onChange={() => set('icon')(key)} aria-label={key} />
                      <CategoryIcon icon={key} className="size-4" />
                    </label>
                  ))}
                </div>
              </FormField>
            </>
          )}
        </EntityFormModal>
      )}

      {modal?.type === 'problem' && (
        <EntityFormModal
          open
          onClose={() => setModal(null)}
          title={modal.item ? 'Edit problem' : 'Add problem'}
          initialValues={{ title: modal.item?.title ?? '', description: modal.item?.description ?? '', isOther: modal.item?.isOther ?? false }}
          validate={(values) => (values.title.trim().length < 2 ? { title: 'Enter a problem title' } : {})}
          onSubmit={async (values) => {
            const body = { title: values.title.trim(), description: values.description.trim() || null, isOther: values.isOther };
            setCatalogue(await (modal.item ? adminApi.categories.updateProblem(modal.item.id, body) : adminApi.categories.createProblem(modal.categoryId, body)));
            toast.success(modal.item ? 'Problem updated.' : 'Problem added.');
            setModal(null);
          }}
        >
          {({ values, set, errors }) => (
            <>
              <FormField label="Title" htmlFor="problem-title" error={errors.title} required>
                <Input id="problem-title" maxLength={120} value={values.title} onChange={set('title')} error={errors.title} autoFocus />
              </FormField>
              <FormField label="Description" htmlFor="problem-description">
                <Textarea id="problem-description" rows={2} maxLength={300} value={values.description} onChange={set('description')} />
              </FormField>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" className="size-4 rounded border-slate-300 accent-brand-600" checked={values.isOther} onChange={set('isOther')} />
                Students must describe the problem in their own words (like “Other Problem”)
              </label>
            </>
          )}
        </EntityFormModal>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        loading={busy}
        title={confirm?.type === 'category' ? `Delete "${confirm?.item.name}"?` : `Delete "${confirm?.item.title}"?`}
        message={
          confirm?.item.complaintCount
            ? `It's used by ${confirm.item.complaintCount} complaint(s), so it can't be deleted. Deactivate it instead to hide it from new complaints.`
            : 'This removes it permanently from the catalogue.'
        }
        confirmLabel="Delete"
        onConfirm={async () => {
          setBusy(true);
          const ok = await apply(
            () => (confirm.type === 'category' ? adminApi.categories.remove(confirm.item.id) : adminApi.categories.removeProblem(confirm.item.id)),
            'Deleted.',
          );
          setBusy(false);
          if (ok) setConfirm(null);
        }}
      />
    </>
  );
}
