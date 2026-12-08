import { useEffect, useState } from 'react';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import Input from '@/components/ui/Input.jsx';
import Modal from '@/components/ui/Modal.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import Switch from '@/components/ui/Switch.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useToast } from '@/hooks/useToast.js';
import { cn } from '@/utils/cn.js';
import { getErrorMessage } from '@/utils/errors.js';
import { ROW_STATUS } from './studentMeta.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;
const TABS = [
  { key: '', label: 'All rows', count: 'total' },
  { key: 'attention', label: 'Needs attention' },
  { key: 'ready', label: 'Ready', count: 'ready' },
  { key: 'warning', label: 'Warnings', count: 'warning' },
  { key: 'invalid', label: 'Invalid', count: 'invalid' },
  { key: 'duplicate', label: 'Duplicates', count: 'duplicate' },
  { key: 'conflict', label: 'Conflicts', count: 'conflict' },
  { key: 'existing', label: 'Already exist', count: 'existing' },
  { key: 'update', label: 'Updates', count: 'update' },
  { key: 'excluded', label: 'Excluded', count: 'excluded' },
  { key: 'imported,updated', label: 'Imported' },
  { key: 'failed,skipped', label: 'Not imported' },
];
const SENSITIVE_LABEL = { full_name: 'Name', email: 'Email', room: 'Room', mentor: 'Mentor' };

function IssueList({ issues }) {
  if (!issues?.length) return null;
  return (
    <ul className="space-y-0.5">
      {issues.map((i, n) => {
        const Icon = i.severity === 'error' ? CircleAlert : i.severity === 'warning' ? TriangleAlert : Info;
        return (
          <li key={n} className={cn('flex gap-1 text-xs', i.severity === 'error' ? 'text-red-700' : i.severity === 'warning' ? 'text-amber-800' : 'text-slate-600')}>
            <Icon className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
            <span>{i.message}{i.suggestion && <span className="text-slate-500"> — {i.suggestion}</span>}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Step 5: every row with its status and issues; open one to correct, exclude or approve it. */
export default function ImportPreview({ session, fields, editable, onSessionChange }) {
  const [tab, setTab] = useState(session.status === 'ready' ? 'attention' : '');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [openRow, setOpenRow] = useState(null);
  const { data, loading, error, reload } = useAsync(
    (signal) => adminApi.imports.rows(session.id, { status: tab, search, page, pageSize: PAGE_SIZE }, { signal }),
    [session.id, tab, search, page, session.validatedAt, session.status],
  );
  const summary = session.summary ?? {};
  const shown = fields.filter((f) => ['full_name', 'register_number', 'email', 'department', 'academic_year'].includes(f.key));

  const columns = [
    { key: 'rowNumber', header: 'Row', render: (r) => <span className="font-mono text-xs">{r.rowNumber}</span> },
    { key: 'status', header: 'Status', render: (r) => <Badge tone={ROW_STATUS[r.status]?.tone}>{ROW_STATUS[r.status]?.label ?? r.status}</Badge> },
    ...shown.map((f) => ({
      key: f.key,
      header: f.label,
      render: (r) => {
        const corrected = r.overrides?.[f.key] !== undefined;
        return <span className={cn('whitespace-nowrap', f.key === 'register_number' && 'font-mono', corrected && 'rounded bg-brand-50 px-1')}>{r.values?.[f.key] ?? <span className="text-slate-400">{r.original?.[f.key] || '—'}</span>}</span>;
      },
    })),
    {
      key: 'room',
      header: 'Room',
      hideOnMobile: true,
      render: (r) => r.resolved?.room ?? (r.values?.room_number ? `${r.values.hostel ?? ''} ${r.values.block ?? ''} ${r.values.room_number}` : <span className="text-slate-400">—</span>),
    },
    { key: 'issues', header: 'Issues', render: (r) => <div className="min-w-72 max-w-md">{r.error ? <p className="text-xs text-red-700">{r.error}</p> : <IssueList issues={r.issues?.slice(0, 3)} />}</div> },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Row status">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => { setTab(t.key); setPage(1); }}
            className={cn('rounded-full border px-3 py-1 text-xs font-medium', tab === t.key ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50')}>
            {t.label}{t.count && summary[t.count] !== undefined ? ` (${summary[t.count]})` : ''}
          </button>
        ))}
      </div>
      <SearchBar className="max-w-sm" value={search} onSearch={(v) => { setSearch(v); setPage(1); }} placeholder="Search name, register no. or email…" />
      <Card className="overflow-x-auto">
        <DataTable columns={columns} data={data?.items} loading={loading} error={error} onRetry={reload}
          onRowClick={(r) => setOpenRow(r)} empty={{ title: 'No rows in this view' }} />
      </Card>
      {data?.meta && <Pagination page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
      {openRow && (
        <RowEditor key={openRow.id} session={session} row={openRow} fields={fields} editable={editable && !['imported', 'updated'].includes(openRow.status)}
          onClose={() => setOpenRow(null)}
          onSaved={({ session: next, row }) => { setOpenRow(row); onSessionChange(next); reload(); }} />
      )}
    </div>
  );
}

function RowEditor({ session, row, fields, editable, onClose, onSaved }) {
  const toast = useToast();
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, row.overrides?.[f.key] ?? row.original?.[f.key] ?? ''])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setError(''), [row.id]);
  const changes = Object.entries(row.changes ?? {});
  const general = (row.issues ?? []).filter((i) => !fields.some((f) => f.key === i.field));

  async function run(action) {
    setBusy(true);
    setError('');
    try {
      const result = await action();
      onSaved(result.row ? result : { session: result, row: { ...row } });
      toast.success('Row updated and re-validated.');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const save = () => {
    const overrides = Object.fromEntries(fields
      .filter((f) => String(values[f.key] ?? '') !== String(row.overrides?.[f.key] ?? row.original?.[f.key] ?? ''))
      .map((f) => [f.key, values[f.key] === '' ? null : values[f.key]]));
    if (!Object.keys(overrides).length) return;
    run(() => adminApi.imports.updateRow(session.id, row.id, { overrides }));
  };

  return (
    <Modal open onClose={busy ? () => {} : onClose} size="xl" title={`Row ${row.rowNumber}`}
      description={<span className="flex items-center gap-2"><Badge tone={ROW_STATUS[row.status]?.tone}>{ROW_STATUS[row.status]?.label}</Badge>Corrections are kept separately; the original spreadsheet value is never changed.</span>}
      footer={editable && (
        <>
          <Button variant="ghost" onClick={() => run(() => adminApi.imports.resetRow(session.id, row.id))} disabled={busy}>Undo corrections</Button>
          <Button variant="secondary" onClick={() => run(() => adminApi.imports.updateRow(session.id, row.id, { excluded: !row.excluded }))} disabled={busy}>
            {row.excluded ? 'Include row' : 'Exclude row'}
          </Button>
          <Button onClick={save} loading={busy}>Save corrections</Button>
        </>
      )}>
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        {row.error && <Alert tone="error">{row.error}</Alert>}
        {general.length > 0 && <IssueList issues={general} />}
        {changes.length > 0 && (
          <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-3">
            <p className="mb-2 text-sm font-semibold text-violet-900">Changes to the existing student</p>
            <ul className="space-y-2 text-sm">
              {changes.map(([field, c]) => (
                <li key={field} className="flex flex-wrap items-center gap-2">
                  <span className="w-36 font-medium text-slate-700">{fields.find((f) => f.key === field)?.label ?? SENSITIVE_LABEL[field] ?? field}</span>
                  <span className="text-slate-500 line-through">{String(c.current ?? '—')}</span>→<span className="font-medium text-slate-900">{String(c.incoming ?? '—')}</span>
                  {c.sensitive && editable && (
                    <Switch checked={c.approved} disabled={busy} label="Approve"
                      onChange={(approved) => run(() => adminApi.imports.updateRow(session.id, row.id, { approve: { [field]: approved } }))} />
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-violet-800">Name, email and room changes are applied only when approved. Empty cells never clear existing values.</p>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-400"><th className="py-1 pr-3">Field</th><th className="py-1 pr-3">In spreadsheet</th><th className="py-1 pr-3">Will import as</th><th className="py-1">Correction</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {fields.map((f) => {
                const issues = (row.issues ?? []).filter((i) => i.field === f.key);
                return (
                  <tr key={f.key} className={issues.some((i) => i.severity === 'error') ? 'bg-red-50/50' : undefined}>
                    <td className="py-2 pr-3 align-top font-medium text-slate-700">{f.label}{f.required && <span className="text-red-600"> *</span>}</td>
                    <td className="py-2 pr-3 align-top text-slate-500">{row.original?.[f.key] || '—'}</td>
                    <td className="py-2 pr-3 align-top">{row.values?.[f.key] ?? '—'}<IssueList issues={issues} /></td>
                    <td className="py-2 align-top">
                      {editable ? <Input aria-label={`Correct ${f.label}`} className="h-8 min-w-40" value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} /> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
