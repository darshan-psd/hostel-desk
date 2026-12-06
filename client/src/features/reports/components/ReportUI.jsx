import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, FileDown, Info, Minus, Table2 } from 'lucide-react';
import { reportsApi } from '@/api/reports.api.js';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import Modal from '@/components/ui/Modal.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import Switch from '@/components/ui/Switch.jsx';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';
import { usePagedRows } from '@/hooks/usePagedRows.js';
import { useToast } from '@/hooks/useToast.js';
import { cn } from '@/utils/cn.js';
import { getErrorMessage } from '@/utils/errors.js';
import { useReportsBase } from '../useReportFilters.js';
import { fmtNum } from '../reportUtils.js';

/** KPI with previous-period comparison. `better` says which direction is good ('up' | 'down' | null). */
export function KpiCard({ kpi, icon: Icon, to, loading }) {
  const { label, value, previous, change, unit, better, info } = kpi ?? {};
  const good = change === null || change === undefined || change === 0 || !better ? null : (change > 0) === (better === 'up');
  const Trend = !change ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight;
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-1 text-[13px] font-medium text-slate-500">
          {label}
          <span title={info} aria-label={info} className="text-slate-300 hover:text-slate-500"><Info className="size-3.5" /></span>
        </p>
        {Icon && <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600"><Icon className="size-4" aria-hidden="true" /></span>}
      </div>
      <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
        {loading ? <Skeleton className="h-8 w-16" /> : fmtNum(value, unit)}
      </div>
      {!loading && (
        <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
          {previous === null || previous === undefined ? (
            <span>No previous-period comparison</span>
          ) : change === null ? (
            <span>Previous {fmtNum(previous, unit)} · change n/a</span>
          ) : (
            <>
              <span className={cn('inline-flex items-center gap-0.5 font-semibold', good === null ? 'text-slate-600' : good ? 'text-emerald-700' : 'text-red-700')}>
                <Trend className="size-3.5" aria-hidden="true" />
                {change > 0 ? '+' : ''}{change}%
              </span>
              <span>vs {fmtNum(previous, unit)}</span>
            </>
          )}
        </p>
      )}
    </>
  );
  const cls = 'block rounded-2xl border border-slate-200 bg-white p-4 shadow-soft';
  return to ? (
    <Link to={to} className={cn(cls, 'transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/25')}>{body}</Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/**
 * Chart container: title, info, loading skeleton, error and empty states, and a
 * table view of the same data (accessibility + exact values).
 */
export function ChartCard({ title, info, loading, error, onRetry, empty, emptyText = 'No data for the selected filters.', table, className, action, children }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <Card className={cn('flex min-w-0 flex-col p-5', className)}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          {info && <p className="mt-0.5 text-xs text-slate-500">{info}</p>}
        </div>
        <div className="flex items-center gap-1">
          {action}
          {table && !loading && !error && !empty && (
            <button type="button" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable} title={showTable ? 'Show chart' : 'Show table'}
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              <Table2 className="size-4" aria-hidden="true" /><span className="sr-only">{showTable ? 'Show chart' : 'Show table'}</span>
            </button>
          )}
        </div>
      </div>
      {loading ? (
        <Skeleton className="h-56 w-full" />
      ) : error ? (
        <ErrorState compact message={getErrorMessage(error)} onRetry={onRetry} />
      ) : empty ? (
        <EmptyState compact title={emptyText} />
      ) : showTable && table ? (
        <SimpleTable {...table} />
      ) : (
        children
      )}
    </Card>
  );
}

/** Plain accessible table. columns: [{ key, label, align, render(row) }] */
export function SimpleTable({ columns, rows, rowKey = (r, i) => r.id ?? i, empty = 'No records.', onRowClick, rowClass, pageSize = DEFAULT_PAGE_SIZE }) {
  const paged = usePagedRows(rows, pageSize);
  if (!rows?.length) return <p className="py-6 text-center text-sm text-slate-500">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            {columns.map((c) => <th key={c.key} scope="col" className={cn('whitespace-nowrap px-3 py-2', c.align === 'right' && 'text-right')}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {paged.visible.map((row, i) => (
            <tr key={rowKey(row, i + (paged.page - 1) * paged.pageSize)} onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cn('border-b border-slate-100 last:border-0', onRowClick && 'cursor-pointer hover:bg-slate-50', rowClass?.(row))}>
              {columns.map((c) => (
                <td key={c.key} className={cn('px-3 py-2 text-slate-700', c.align === 'right' && 'text-right tabular-nums')}>
                  {c.render ? c.render(row) : (row[c.key] ?? '—')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {paged.active && <Pagination className="mt-3" page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} />}
    </div>
  );
}

const OPTION_LABELS = { includeCharts: 'Graphical analytics', includeDetails: 'Detailed complaint records', includeStaff: 'Staff performance', includeFeedback: 'Student feedback' };

/**
 * "Export PDF": queues server-side generation, waits for it (polling the
 * report row), then downloads. The report also lands in Report History.
 */
export function ExportPdfButton({ reportType, filters, label = 'Export PDF' }) {
  const toast = useToast();
  const { base } = useReportsBase();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState(reportType);
  const [options, setOptions] = useState({ includeCharts: true, includeDetails: true, includeStaff: true, includeFeedback: true });
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const run = async () => {
    setBusy(true);
    try {
      const { id } = await reportsApi.generate({ reportType: type, filters, options });
      toast.info('Report generation started.');
      for (let i = 0; i < 45 && alive.current; i += 1) {
        await new Promise((r) => setTimeout(r, 2000));
        const report = await reportsApi.get(id);
        if (report.fileName) {
          await reportsApi.download(id);
          toast.success('Report generated successfully. Download started.');
          setOpen(false);
          return;
        }
        if (report.status === 'failed') throw new Error(report.error || 'Report generation failed.');
      }
      toast.success('The report is still being generated. It will be available in Report History.');
      setOpen(false);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Report generation failed.'));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return (
    <>
      <Button variant="secondary" leftIcon={FileDown} onClick={() => { setType(reportType); setOpen(true); }}>{label}</Button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} title="Export PDF report" description="Generated on the server with the filters currently applied."
        footer={(
          <div className="flex w-full items-center justify-between gap-2">
            <Link to={`${base}/history`} className="text-sm text-brand-700 hover:underline">Report History</Link>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
              <Button onClick={run} loading={busy}>Generate &amp; download</Button>
            </div>
          </div>
        )}>
        <div className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium text-slate-700">Report</legend>
            {[[reportType, 'This report'], ['management', 'Complete management report']].filter(([v], i, a) => a.findIndex(([x]) => x === v) === i).map(([value, text]) => (
              <label key={value} className="flex items-center gap-2 text-sm text-slate-700">
                <input type="radio" name="reportType" value={value} checked={type === value} onChange={() => setType(value)} className="accent-brand-600" />
                {text}
              </label>
            ))}
          </fieldset>
          {type === 'management' && (
            <div className="space-y-2">
              {Object.entries(OPTION_LABELS).map(([key, text]) => (
                <SwitchRow key={key} checked={options[key]} onChange={(checked) => setOptions((o) => ({ ...o, [key]: checked }))} label={text} />
              ))}
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}

/** Switch with a visible label on the left. */
export function SwitchRow({ label, checked, onChange, disabled }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-slate-700">
      <span>{label}</span>
      <Switch checked={checked} onChange={onChange} label={label} disabled={disabled} />
    </div>
  );
}
