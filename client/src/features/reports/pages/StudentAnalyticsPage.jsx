import { BedDouble, FileSpreadsheet, GraduationCap, MessageSquareWarning, QrCode, UserCheck, UserPlus, UserRoundX, Users } from 'lucide-react';
import { reportsApi } from '@/api/reports.api.js';
import { Bars, Donut, TimeLines } from '../components/charts.jsx';
import ReportPage from '../components/ReportPage.jsx';
import { ChartCard, KpiCard } from '../components/ReportUI.jsx';
import { SERIES, useReport } from '../reportUtils.js';

const ICONS = {
  total: Users, active: UserCheck, inactive: UserRoundX, awaiting: QrCode, with_room: BedDouble, without_room: BedDouble, new: UserPlus,
  excel: FileSpreadsheet, qr: QrCode, manual: UserPlus, restricted: MessageSquareWarning, graduated: GraduationCap, occupancy: BedDouble, complaints: MessageSquareWarning,
};
const MAX_SLICES = 7;

/** Colour follows the entity: each key keeps its slot in fixed order; past seven slices the rest fold into "Other". */
function slices(groups = []) {
  const sorted = [...groups].sort((a, b) => b.value - a.value);
  const top = sorted.slice(0, MAX_SLICES);
  const rest = sorted.slice(MAX_SLICES).reduce((s, g) => s + g.value, 0);
  const order = [...groups].map((g) => g.key).sort();
  const items = top.map((g) => ({ ...g, color: SERIES[order.indexOf(g.key) % MAX_SLICES] }));
  return rest ? [...items, { key: '__other', label: 'Other', value: rest, color: '#94a3b8' }] : items;
}
const groupTable = (label) => ({
  columns: [{ key: 'label', label }, { key: 'value', label: 'Students', align: 'right' }, { key: 'registered', label: 'Registered', align: 'right' }, { key: 'awaiting', label: 'Awaiting', align: 'right' }],
  rowKey: (r) => r.key,
});

/**
 * Student analytics: real counts from accounts and the roster, scoped to the
 * viewer's hostels. Aggregates only; no names or contact details.
 */
export default function StudentAnalyticsPage() {
  const report = useReport((filters, { signal }) => reportsApi.students(filters, { signal }));
  const { data, loading, error, reload } = report;
  const card = { loading, error, onRetry: reload };
  const registered = { key: 'registered', name: 'Registered (QR)', color: SERIES[0], stackId: 's' };
  const awaiting = { key: 'awaiting', name: 'Awaiting registration', color: SERIES[1], stackId: 's' };
  const hostels = data?.hostels ?? [];
  const occupancy = (data?.occupancy ?? []).map((h) => ({ ...h, name: h.code }));
  const years = (data?.years ?? []).map((y) => ({ ...y, name: y.label }));

  return (
    <ReportPage title="Student Analytics" description="Students, registrations, rooms and imports" reportType="students" report={report} period={data?.period}
      hide={['category', 'priority', 'status', 'staff']}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        {(data?.kpis ?? Array.from({ length: 14 }, (_, i) => ({ key: i }))).map((k) => <KpiCard key={k.key} kpi={k} icon={ICONS[k.key]} loading={loading} />)}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard title="Students by hostel" info="Registered accounts and roster entries awaiting QR registration" {...card} empty={!hostels.length}
          table={{ ...groupTable('Hostel'), rows: hostels }}>
          <Bars data={hostels.map((h) => ({ ...h, name: h.label }))} series={[registered, awaiting]} />
        </ChartCard>
        <ChartCard title="Department distribution" {...card} empty={!data?.departments?.length} table={{ ...groupTable('Department'), rows: data?.departments ?? [] }}>
          <Donut items={slices(data?.departments)} centerLabel="students" />
        </ChartCard>
        <ChartCard title="Registration trend" info="QR registrations and students added to the roster (manual or import)" {...card} empty={!data?.registrations?.points?.length}
          table={{ columns: [{ key: 'bucket', label: 'Period' }, { key: 'registered', label: 'Registered', align: 'right' }, { key: 'added', label: 'Added to roster', align: 'right' }], rows: data?.registrations?.points ?? [], rowKey: (r) => r.bucket }}>
          <TimeLines data={data?.registrations?.points ?? []} granularity={data?.registrations?.granularity}
            series={[{ key: 'registered', name: 'Registered (QR)', color: SERIES[0] }, { key: 'added', name: 'Added to roster', color: SERIES[1] }]} />
        </ChartCard>
        <ChartCard title="Academic year" {...card} empty={!years.length} table={{ ...groupTable('Year'), rows: years }}>
          <Bars data={years} series={[registered, awaiting]} />
        </ChartCard>
        <ChartCard title="Account status" {...card} empty={!data?.accountStatus?.length} table={{ ...groupTable('Status'), rows: data?.accountStatus ?? [] }}>
          <Donut items={slices(data?.accountStatus)} centerLabel="students" />
        </ChartCard>
        <ChartCard title="Hostel occupancy" info="Beds in active rooms: occupied by registered students, reserved for roster entries, and free" {...card} empty={!occupancy.length}
          table={{ columns: [{ key: 'name', label: 'Hostel' }, { key: 'beds', label: 'Beds', align: 'right' }, { key: 'occupied', label: 'Occupied', align: 'right' }, { key: 'reserved', label: 'Reserved', align: 'right' }, { key: 'free', label: 'Free', align: 'right' }, { key: 'rate', label: 'Occupancy %', align: 'right' }], rows: occupancy, rowKey: (r) => r.code }}>
          <Bars horizontal data={occupancy} series={[
            { key: 'occupied', name: 'Occupied', color: SERIES[0], stackId: 'o' },
            { key: 'reserved', name: 'Reserved', color: SERIES[1], stackId: 'o' },
            { key: 'free', name: 'Free', color: '#cbd5e1', stackId: 'o' },
          ]} />
        </ChartCard>
        <ChartCard title="How students were added" {...card} empty={!data?.sources?.length} table={{ ...groupTable('Source'), rows: data?.sources ?? [] }}>
          <Donut items={slices(data?.sources)} centerLabel="students" />
        </ChartCard>
        <ChartCard title="Student complaints" info="Complaints raised by students in the period" {...card} empty={!data?.complaints?.points?.length}
          table={{ columns: [{ key: 'bucket', label: 'Period' }, { key: 'complaints', label: 'Complaints', align: 'right' }, { key: 'students', label: 'Students', align: 'right' }], rows: data?.complaints?.points ?? [], rowKey: (r) => r.bucket }}>
          <TimeLines data={data?.complaints?.points ?? []} granularity={data?.complaints?.granularity}
            series={[{ key: 'complaints', name: 'Complaints', color: SERIES[0] }, { key: 'students', name: 'Students raising complaints', color: SERIES[2] }]} />
        </ChartCard>
        <ChartCard title="Monthly bulk imports" info="Last 12 months" className="lg:col-span-2" {...card} empty={!data?.imports?.some((m) => m.sessions)}
          table={{ columns: [{ key: 'month', label: 'Month' }, { key: 'sessions', label: 'Imports', align: 'right' }, { key: 'imported', label: 'Added', align: 'right' }, { key: 'updated', label: 'Updated', align: 'right' }, { key: 'failed', label: 'Failed', align: 'right' }], rows: data?.imports ?? [], rowKey: (r) => r.month }}>
          <Bars data={(data?.imports ?? []).map((m) => ({ ...m, name: m.month }))} series={[
            { key: 'imported', name: 'Added', color: SERIES[0] },
            { key: 'updated', name: 'Updated', color: SERIES[1] },
            { key: 'failed', name: 'Failed', color: SERIES[7] },
          ]} />
        </ChartCard>
      </div>
    </ReportPage>
  );
}
