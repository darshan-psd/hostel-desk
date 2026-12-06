import { useEffect, useState } from 'react';
import { Filter, RefreshCw, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { reportsApi } from '@/api/reports.api.js';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import Input from '@/components/ui/Input.jsx';
import Select from '@/components/ui/Select.jsx';
import { COMPLAINT_STATUS, PRIORITY } from '@/constants/complaints.js';
import { useAsync } from '@/hooks/useAsync.js';
import { cn } from '@/utils/cn.js';
import { PRESET_OPTIONS } from '../useReportFilters.js';

const toOptions = (rows = []) => rows.map((r) => ({ value: String(r.id), label: r.name }));

/**
 * Centralised filter toolbar. Changes are drafted locally and only applied on
 * "Apply filters", so the charts don't refetch on every keystroke.
 */
export default function ReportFilterBar({ filters, onApply, onClear, onRefresh, refreshing, actions, hide = [] }) {
  const [draft, setDraft] = useState(filters);
  const [more, setMore] = useState(Boolean(filters.blockId || filters.floorId || filters.roomId || filters.status?.length || filters.staffId));
  useEffect(() => setDraft(filters), [filters]);
  const { data: options } = useAsync((signal) => reportsApi.options({ signal }), []);
  const { data: rooms } = useAsync((signal) => (draft.floorId ? reportsApi.rooms(draft.floorId, { signal }) : Promise.resolve([])), [draft.floorId]);

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const blocks = (options?.blocks ?? []).filter((b) => !draft.hostelId || String(b.hostelId) === String(draft.hostelId));
  const floors = (options?.floors ?? []).filter((f) => !draft.blockId || String(f.blockId) === String(draft.blockId));
  const togglePriority = (p) => set({ priority: draft.priority?.includes(p) ? draft.priority.filter((x) => x !== p) : [...(draft.priority ?? []), p] });
  const invalidRange = draft.preset === 'custom' && (!draft.from || !draft.to || draft.from > draft.to);
  const show = (key) => !hide.includes(key);

  return (
    <Card className="p-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalidRange) onApply(draft);
        }}
        className="space-y-3"
        aria-label="Report filters"
      >
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Period" className="w-44">
            <Select value={draft.preset ?? 'last_30_days'} onChange={(e) => set({ preset: e.target.value })} options={PRESET_OPTIONS} aria-label="Period" />
          </Field>
          {draft.preset === 'custom' && (
            <>
              <Field label="From" className="w-40"><Input type="date" value={draft.from ?? ''} max={draft.to} onChange={(e) => set({ from: e.target.value })} aria-label="From date" /></Field>
              <Field label="To" className="w-40"><Input type="date" value={draft.to ?? ''} min={draft.from} onChange={(e) => set({ to: e.target.value })} aria-label="To date" /></Field>
            </>
          )}
          {show('hostel') && (
            <Field label="Hostel" className="w-48">
              <Select value={draft.hostelId ?? ''} placeholder="All hostels" options={toOptions(options?.hostels)} aria-label="Hostel"
                onChange={(e) => set({ hostelId: e.target.value, blockId: '', floorId: '', roomId: '' })} />
            </Field>
          )}
          {show('category') && (
            <Field label="Category" className="w-44">
              <Select value={draft.categoryId ?? ''} placeholder="All categories" options={toOptions(options?.categories)} aria-label="Category"
                onChange={(e) => set({ categoryId: e.target.value })} />
            </Field>
          )}
          {show('priority') && (
            <fieldset>
              <legend className="mb-1 text-xs font-medium text-slate-600">Priority</legend>
              <div className="flex gap-1">
                {Object.entries(PRIORITY).reverse().map(([key, meta]) => (
                  <button key={key} type="button" onClick={() => togglePriority(key)} aria-pressed={Boolean(draft.priority?.includes(key))}
                    className={cn('h-10 rounded-lg border px-2.5 text-xs font-medium transition',
                      draft.priority?.includes(key) ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50')}>
                    {meta.label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <Button type="button" variant="ghost" leftIcon={SlidersHorizontal} onClick={() => setMore((v) => !v)} aria-expanded={more}>
            {more ? 'Fewer filters' : 'More filters'}
          </Button>
        </div>

        {more && (
          <div className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3">
            {show('hostel') && (
              <>
                <Field label="Block" className="w-44">
                  <Select value={draft.blockId ?? ''} placeholder="All blocks" options={toOptions(blocks)} aria-label="Block"
                    onChange={(e) => set({ blockId: e.target.value, floorId: '', roomId: '' })} />
                </Field>
                <Field label="Floor" className="w-36">
                  <Select value={draft.floorId ?? ''} placeholder="All floors" options={toOptions(floors)} disabled={!draft.blockId} aria-label="Floor"
                    onChange={(e) => set({ floorId: e.target.value, roomId: '' })} />
                </Field>
                <Field label="Room" className="w-36">
                  <Select value={draft.roomId ?? ''} placeholder="All rooms" options={toOptions(rooms)} disabled={!draft.floorId} aria-label="Room"
                    onChange={(e) => set({ roomId: e.target.value })} />
                </Field>
              </>
            )}
            {show('status') && (
              <Field label="Status" className="w-48">
                <Select value={draft.status?.[0] ?? ''} placeholder="All statuses" aria-label="Status"
                  options={Object.entries(COMPLAINT_STATUS).map(([value, meta]) => ({ value, label: meta.label }))}
                  onChange={(e) => set({ status: e.target.value ? [e.target.value] : [] })} />
              </Field>
            )}
            {show('staff') && (
              <Field label="Maintenance staff" className="w-48">
                <Select value={draft.staffId ?? ''} placeholder="All staff" options={toOptions(options?.staff)} aria-label="Maintenance staff"
                  onChange={(e) => set({ staffId: e.target.value })} />
              </Field>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <Button type="submit" leftIcon={Filter} disabled={invalidRange}>Apply filters</Button>
          <Button type="button" variant="secondary" leftIcon={RotateCcw} onClick={onClear}>Clear filters</Button>
          {onRefresh && <Button type="button" variant="ghost" leftIcon={RefreshCw} onClick={onRefresh} loading={refreshing}>Refresh</Button>}
          {invalidRange && <span className="text-xs text-red-600">Choose a valid date range.</span>}
          <div className="ml-auto flex flex-wrap gap-2">{actions}</div>
        </div>
      </form>
    </Card>
  );
}

function Field({ label, className, children }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}
