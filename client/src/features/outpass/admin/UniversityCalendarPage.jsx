import { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, PencilLine, Plus, Trash2 } from 'lucide-react';
import { outpassAdminApi } from '@/api/outpass.api.js';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import Select from '@/components/ui/Select.jsx';
import Switch from '@/components/ui/Switch.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import EntityFormModal from '@/features/admin/components/EntityFormModal.jsx';
import { SwitchRow } from '@/features/reports/components/ReportUI.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import { formatDate } from '@/utils/format.js';
import { DAY_TYPE } from '../outpassMeta.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const CATEGORIES = { WEEKLY_HOLIDAY: 'Weekly holiday', UNIVERSITY_HOLIDAY: 'University holiday', SEMESTER_HOLIDAY: 'Semester holiday', SPECIAL_WORKING_DAY: 'Special working day', OTHER: 'Other' };
const opts = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));
const DAY_TYPE_OPTIONS = opts({ HOLIDAY: 'Holiday', WORKING_DAY: 'Working day' });
const RULE_OPTIONS = opts({ DATE_RANGE: 'Date or date range', WEEKLY: 'Every week' });
/** Today's month in India time, as YYYY-MM. */
const thisMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date());
const shiftMonth = (month, by) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
/** The fields the server accepts, from a saved rule or the form. */
const bodyOf = (v) => ({
  name: v.name.trim(), ruleType: v.ruleType, dayType: v.dayType, category: v.category, notes: v.notes?.trim() || null, isActive: v.isActive,
  weekday: v.ruleType === 'WEEKLY' ? Number(v.weekday) : null,
  startDate: v.ruleType === 'DATE_RANGE' ? v.startDate : null, endDate: v.ruleType === 'DATE_RANGE' ? (v.endDate || v.startDate) : null,
});
const when = (r) => (r.ruleType === 'WEEKLY' ? `Every ${WEEKDAYS[r.weekday]}` : r.startDate === r.endDate ? formatDate(r.startDate) : `${formatDate(r.startDate)} – ${formatDate(r.endDate)}`);

function RuleDialog({ rule, onClose, onSaved }) {
  const toast = useToast();
  return (
    <EntityFormModal open onClose={onClose} title={rule ? `Edit ${rule.name}` : 'Add calendar entry'}
      description="Dates are India time. Changes apply to requests submitted afterwards; requests already submitted keep their route."
      initialValues={{
        name: rule?.name ?? '', ruleType: rule?.ruleType ?? 'DATE_RANGE', weekday: String(rule?.weekday ?? 0), startDate: rule?.startDate ?? '', endDate: rule?.endDate ?? '',
        dayType: rule?.dayType ?? 'HOLIDAY', category: rule?.category ?? 'UNIVERSITY_HOLIDAY', notes: rule?.notes ?? '', isActive: rule?.isActive ?? true,
      }}
      validate={(v) => ({
        ...(v.name.trim().length < 2 && { name: 'Enter a name' }),
        ...(v.ruleType === 'DATE_RANGE' && !v.startDate && { startDate: 'Choose the first date' }),
        ...(v.ruleType === 'DATE_RANGE' && v.endDate && v.startDate && v.endDate < v.startDate && { endDate: 'The end must not be before the start' }),
      })}
      onSubmit={async (values) => {
        const body = bodyOf(values);
        const { message } = rule ? await outpassAdminApi.calendar.update(rule.id, body) : await outpassAdminApi.calendar.create(body);
        toast.success(message);
        onSaved();
      }}>
      {({ values, set, errors }) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField className="sm:col-span-2" label="Name" htmlFor="uc-name" required error={errors.name}><Input id="uc-name" value={values.name} onChange={set('name')} maxLength={120} placeholder="e.g. Diwali break" /></FormField>
          <FormField label="Applies to" htmlFor="uc-ruleType"><Select id="uc-ruleType" value={values.ruleType} onChange={set('ruleType')} options={RULE_OPTIONS} /></FormField>
          <FormField label="Day type" htmlFor="uc-dayType" required error={errors.dayType}><Select id="uc-dayType" value={values.dayType} onChange={set('dayType')} options={DAY_TYPE_OPTIONS} /></FormField>
          {values.ruleType === 'WEEKLY' ? (
            <FormField label="Weekday" htmlFor="uc-weekday" required error={errors.weekday}><Select id="uc-weekday" value={values.weekday} onChange={set('weekday')} options={WEEKDAYS.map((label, i) => ({ value: String(i), label }))} /></FormField>
          ) : (
            <>
              <FormField label="From" htmlFor="uc-startDate" required error={errors.startDate}><Input id="uc-startDate" type="date" value={values.startDate} onChange={set('startDate')} /></FormField>
              <FormField label="To" htmlFor="uc-endDate" error={errors.endDate} hint="Leave empty for a single day."><Input id="uc-endDate" type="date" value={values.endDate} min={values.startDate} onChange={set('endDate')} /></FormField>
            </>
          )}
          <FormField label="Category" htmlFor="uc-category" error={errors.category}><Select id="uc-category" value={values.category} onChange={set('category')} options={opts(CATEGORIES)} /></FormField>
          <FormField className="sm:col-span-2" label="Notes" htmlFor="uc-notes" error={errors.notes}><Textarea id="uc-notes" rows={2} value={values.notes} onChange={set('notes')} maxLength={500} /></FormField>
          <div className="sm:col-span-2"><SwitchRow label="Active" checked={values.isActive} onChange={set('isActive')} /></div>
        </div>
      )}
    </EntityFormModal>
  );
}

/** The month as the workflow engine sees it: every date with its effective day type and the rule that decided it. */
function MonthGrid({ month, setMonth }) {
  const { data, loading, error, reload } = useAsync((signal) => outpassAdminApi.calendar.month(month, { signal }), [month]);
  const label = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const lead = data?.[0]?.weekday ?? 0;
  return (
    <Card>
      <CardHeader title={label} icon={CalendarDays} description="Date entries override weekly rules. Days without a rule are working days."
        action={<div className="flex gap-1">
          <Button size="sm" variant="ghost" leftIcon={ChevronLeft} aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))} />
          <Button size="sm" variant="ghost" onClick={() => setMonth(thisMonth())}>Today</Button>
          <Button size="sm" variant="ghost" leftIcon={ChevronRight} aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))} />
        </div>} />
      <CardBody>
        {error ? <p className="text-sm text-red-600">{getErrorMessage(error)} <button type="button" className="underline" onClick={reload}>Try again</button></p> : (
          <div className="grid grid-cols-7 gap-1 text-center text-xs" aria-busy={loading}>
            {WEEKDAYS.map((d) => <div key={d} className="py-1 font-medium text-slate-500">{d.slice(0, 3)}</div>)}
            {Array.from({ length: lead }, (_, i) => <div key={`pad${i}`} />)}
            {(data ?? []).map((day) => (
              <div key={day.date} title={`${DAY_TYPE[day.dayType]?.label} · ${day.rule?.name}`}
                className={`min-h-14 rounded-md border p-1 text-left ${day.dayType === 'HOLIDAY' ? 'border-amber-200 bg-amber-50' : 'border-slate-200'}`}>
                <span className="font-semibold text-slate-800">{Number(day.date.slice(8))}</span>
                {day.rule?.id && <span className="mt-0.5 block truncate text-[11px] text-slate-600">{day.rule.name}</span>}
              </div>
            ))}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/** Admin: weekly holidays, university and semester holidays, and special working days that decide each request's approval route. */
export default function UniversityCalendarPage() {
  useDocumentTitle('University calendar');
  const toast = useToast();
  const [month, setMonth] = useState(thisMonth);
  const [filters, setFilters] = useState({ search: '', ruleType: '', dayType: '', active: '' });
  const { data, loading, error, reload } = useAsync((signal) => outpassAdminApi.calendar.list(filters, { signal }), [filters.search, filters.ruleType, filters.dayType, filters.active]);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(null);
  const [gridKey, setGridKey] = useState(0);
  const refresh = () => { setDialog(null); reload(); setGridKey((k) => k + 1); };
  const run = async (key, action) => {
    setBusy(key);
    try {
      const { message } = await action();
      toast.success(message);
      refresh();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const filter = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));
  const columns = [
    { key: 'name', header: 'Entry', primary: true, render: (r) => <div><p className="font-semibold text-slate-900">{r.name}</p>{r.notes && <p className="text-xs text-slate-500">{r.notes}</p>}</div> },
    { key: 'when', header: 'When', render: when },
    { key: 'dayType', header: 'Day type', render: (r) => <Badge tone={DAY_TYPE[r.dayType]?.tone}>{DAY_TYPE[r.dayType]?.label}</Badge> },
    { key: 'category', header: 'Category', render: (r) => CATEGORIES[r.category] },
    { key: 'isActive', header: 'Active', render: (r) => <Switch checked={r.isActive} label={`${r.isActive ? 'Disable' : 'Enable'} ${r.name}`} disabled={busy === `t${r.id}`} onChange={() => run(`t${r.id}`, () => outpassAdminApi.calendar.update(r.id, bodyOf({ ...r, isActive: !r.isActive })))} /> },
    {
      key: 'actions', header: '', render: (r) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" leftIcon={PencilLine} aria-label={`Edit ${r.name}`} onClick={() => setDialog({ type: 'form', rule: r })} />
          <Button size="sm" variant="ghost" leftIcon={Trash2} aria-label={`Remove ${r.name}`} onClick={() => setDialog({ type: 'delete', rule: r })} />
        </div>
      ),
    },
  ];
  return (
    <>
      <PageHeader title="University Calendar" description="Decides whether a request follows the working-day route (Mentor → HOD → AD → Dean → Warden) or the holiday route (Mentor → HOD → AD → Warden). Times are India time."
        actions={<Button leftIcon={Plus} onClick={() => setDialog({ type: 'form' })}>Add entry</Button>} />
      <div className="space-y-6">
        <MonthGrid key={gridKey} month={month} setMonth={setMonth} />
        <Card className="overflow-hidden">
          <CardHeader title="Calendar entries" icon={CalendarDays} />
          <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-4">
            <SearchBar value={filters.search} onSearch={(search) => setFilters((f) => ({ ...f, search }))} placeholder="Search name or notes" />
            <Select aria-label="Rule type" value={filters.ruleType} onChange={filter('ruleType')} placeholder="All rule types" options={RULE_OPTIONS} />
            <Select aria-label="Day type" value={filters.dayType} onChange={filter('dayType')} placeholder="All day types" options={DAY_TYPE_OPTIONS} />
            <Select aria-label="Status" value={filters.active} onChange={filter('active')} placeholder="Active and disabled" options={[{ value: 'true', label: 'Active' }, { value: 'false', label: 'Disabled' }]} />
          </div>
          <DataTable columns={columns} data={data} loading={loading && !data} error={error} onRetry={reload} empty={{ icon: CalendarDays, title: 'No calendar entries match' }} />
        </Card>
      </div>
      {dialog?.type === 'form' && <RuleDialog rule={dialog.rule} onClose={() => setDialog(null)} onSaved={refresh} />}
      <ConfirmDialog open={dialog?.type === 'delete'} onClose={() => setDialog(null)} loading={busy === 'delete'} onConfirm={() => run('delete', () => outpassAdminApi.calendar.remove(dialog.rule.id))}
        title={`Remove ${dialog?.rule?.name}?`} message="It no longer affects new requests. Requests already routed by it keep their record." confirmLabel="Remove entry" />
    </>
  );
}
