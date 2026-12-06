import { useNavigate } from 'react-router-dom';
import { FileSpreadsheet, Upload } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import DataTable from '@/components/ui/DataTable.jsx';
import { FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useConsole } from '@/hooks/useConsole.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { formatDateTime } from '@/utils/format.js';
import { IMPORT_STATUS, statusOptions } from '../students/studentMeta.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;

/** Every bulk import with who uploaded and confirmed it, its outcome and counts (the audit trail of imports). */
export default function StudentImportHistoryPage() {
  useDocumentTitle('Import history');
  const navigate = useNavigate();
  const { base } = useConsole();
  const { filters, page, update, setPage, clear, activeCount, queryKey } = useFilters(['status']);
  const { data, loading, error, reload } = useAsync((signal) => adminApi.imports.list({ ...filters, page, pageSize: PAGE_SIZE }, { signal }), [queryKey]);

  const columns = [
    {
      key: 'file',
      header: 'File',
      primary: true,
      render: (s) => (
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <div className="min-w-0"><p className="truncate font-medium text-slate-900">{s.fileName}</p><p className="text-xs text-slate-500">{s.sheetName ?? '—'}</p></div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (s) => (
        <span className="flex flex-wrap gap-1">
          <Badge tone={IMPORT_STATUS[s.status]?.tone}>{IMPORT_STATUS[s.status]?.label ?? s.status}</Badge>
          {s.summary?.rollback && <Badge tone="slate">Rolled back</Badge>}
        </span>
      ),
    },
    { key: 'rows', header: 'Rows', render: (s) => s.counts.total },
    { key: 'imported', header: 'Added', render: (s) => s.counts.imported },
    { key: 'updated', header: 'Updated', hideOnMobile: true, render: (s) => s.counts.updated },
    { key: 'failed', header: 'Failed / skipped', hideOnMobile: true, render: (s) => `${s.counts.failed} / ${s.counts.skipped}` },
    { key: 'by', header: 'Uploaded by', hideOnMobile: true, render: (s) => s.uploadedBy ?? '—' },
    { key: 'at', header: 'Uploaded', render: (s) => formatDateTime(s.createdAt) },
    { key: 'done', header: 'Finished', hideOnMobile: true, render: (s) => (s.finishedAt ? formatDateTime(s.finishedAt) : '—') },
  ];

  return (
    <>
      <PageHeader eyebrow="Students" title="Import history" description="Bulk student imports, newest first. Open one to see its rows, download reports, retry or roll back."
        actions={<Button leftIcon={Upload} to={`${base}/students/import`}>New import</Button>} />
      <FilterBar className="mb-4" onClear={clear} activeCount={activeCount}>
        <FilterSelect label="Status" allLabel="Any status" value={filters.status} onChange={(status) => update({ status })} options={statusOptions(IMPORT_STATUS).filter((o) => o.value !== 'rolled_back')} />
      </FilterBar>
      <Card className="overflow-x-auto">
        <DataTable columns={columns} data={data?.items} loading={loading} error={error} onRetry={reload}
          onRowClick={(s) => navigate(`${base}/students/imports/${s.id}`)} empty={{ icon: FileSpreadsheet, title: activeCount ? 'No imports match' : 'No imports yet' }} />
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
