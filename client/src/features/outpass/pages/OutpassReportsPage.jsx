import { useState } from 'react';
import { CalendarClock, FileSpreadsheet, FileText, Sheet } from 'lucide-react';
import Alert from '@/components/ui/Alert.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import FormField from '@/components/ui/FormField.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Select from '@/components/ui/Select.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import { Bars } from '@/features/reports/components/charts.jsx';
import { SimpleTable } from '@/features/reports/components/ReportUI.jsx';
import { SERIES } from '@/features/reports/reportUtils.js';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useFilters } from '@/hooks/useFilters.js';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage } from '@/utils/errors.js';
import OutpassFilters from '../components/OutpassFilters.jsx';
import { RECORD_FILTERS, useOutpassPortal } from '../outpassMeta.js';

const KEYS = ['type', ...RECORD_FILTERS];
const asTable = ({ headers, rows }) => ({ columns: headers.map((label, i) => ({ key: i, label })), rows, rowKey: (_row, i) => i });
const FORMATS = [['pdf', 'PDF', FileText], ['xlsx', 'Excel', FileSpreadsheet], ['csv', 'CSV', Sheet]];

/** Preview any outpass report the role may have, and export it with the same filters. */
export default function OutpassReportsPage({ title = 'Reports', initial }) {
  useDocumentTitle(title);
  const { api, role } = useOutpassPortal();
  const toast = useToast();
  const state = useFilters(KEYS);
  const { type: chosen, ...filters } = state.filters;
  const types = useAsync((signal) => api.reports({ signal }), [api]);
  const type = types.data?.find((report) => report.type === chosen)?.type ?? types.data?.find((report) => report.type === initial)?.type ?? types.data?.[0]?.type;
  const { data: report, loading, error, reload } = useAsync((signal) => (type ? api.report(type, filters, { signal }) : Promise.resolve(null)), [api, type, state.queryKey]);
  const [busy, setBusy] = useState(null);

  const download = async (format) => {
    setBusy(format);
    try {
      await api.exportReport(type, format, filters);
      toast.success('Report downloaded.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader title={title} description="Choose a report, narrow it with the filters, then export exactly what you see."
        actions={
          <>
            {role === 'admin' && <Button variant="ghost" leftIcon={CalendarClock} to="/admin/outpass-schedules">Scheduled emails</Button>}
            {FORMATS.map(([format, label, icon]) => <Button key={format} variant="secondary" leftIcon={icon} disabled={!report || Boolean(busy)} loading={busy === format} onClick={() => download(format)}>{label}</Button>)}
          </>
        } />
      {types.error ? <Card><ErrorState onRetry={types.reload} /></Card> : (
        <>
          <FormField label="Report" htmlFor="report-type" className="mb-4 max-w-md">
            <Select id="report-type" value={type ?? ''} onChange={(event) => state.update({ type: event.target.value })} options={(types.data ?? []).map((item) => ({ value: item.type, label: item.title }))} />
          </FormField>
          <OutpassFilters state={state} listOnly={false} />
          {error ? <Card><ErrorState message={getErrorMessage(error)} onRetry={reload} /></Card> : !report ? <Skeleton className="h-96 w-full" /> : (
            <div className={loading ? 'space-y-6 opacity-60' : 'space-y-6'} aria-busy={loading}>
              <Card>
                <CardHeader title={report.title} description={`${report.scope} · Submitted: ${report.period} · Filters: ${report.filterText}`} />
                <CardBody>
                  <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    {report.summary.map((item) => (
                      <div key={item.key}><dt className="text-xs text-slate-500">{item.label}</dt><dd className="mt-0.5 text-xl font-bold tabular-nums text-slate-900">{item.value ?? '—'}</dd></div>
                    ))}
                  </dl>
                </CardBody>
              </Card>
              {report.chart.items.length > 0 && (
                <Card>
                  <CardHeader title={report.chart.title} />
                  <CardBody><Bars horizontal data={report.chart.items.slice(0, 15)} nameKey="label" series={[{ key: 'value', name: report.chart.title, color: SERIES[0] }]} /></CardBody>
                </Card>
              )}
              {report.breakdown?.rows.length > 0 && <Card><CardHeader title="Breakdown" /><CardBody><SimpleTable {...asTable(report.breakdown)} /></CardBody></Card>}
              <Card>
                <CardHeader title="Records" description={`${report.total} record(s)`} />
                <CardBody>
                  {report.total > report.rows.length && <Alert className="mb-4">The first {report.rows.length} are shown here. Export the report for all of them.</Alert>}
                  <SimpleTable {...asTable(report)} empty="No records match." />
                </CardBody>
              </Card>
            </div>
          )}
        </>
      )}
    </>
  );
}
