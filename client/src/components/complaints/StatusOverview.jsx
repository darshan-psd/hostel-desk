import { STATUS_GROUPS } from '@/constants/complaints.js';

/**
 * Part-to-whole of complaints by status group: a thin segmented bar (2px gaps
 * between segments) above a list that names every group with its count and
 * share — so the figures never depend on colour alone.
 */
export default function StatusOverview({ counts }) {
  const total = counts?.total ?? 0;
  const groups = STATUS_GROUPS.map((group) => ({ ...group, value: counts?.[group.key] ?? 0 }));
  const share = (value) => (total ? Math.round((value / total) * 100) : 0);

  return (
    <div>
      <div
        className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-[4px] bg-slate-100"
        role="img"
        aria-label={
          total
            ? groups.map((group) => `${group.label}: ${group.value}`).join(', ')
            : 'No complaints yet'
        }
      >
        {groups
          .filter((group) => group.value > 0)
          .map((group) => (
            <div
              key={group.key}
              className="h-full first:rounded-l-[4px] last:rounded-r-[4px]"
              style={{ width: `${(group.value / total) * 100}%`, backgroundColor: group.color }}
              title={`${group.label}: ${group.value} (${share(group.value)}%)`}
            />
          ))}
      </div>

      <ul className="mt-5 space-y-3.5">
        {groups.map((group) => (
          <li key={group.key} className="flex items-center gap-3">
            <span className="size-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: group.color }} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-800">{group.label}</p>
              <p className="truncate text-xs text-slate-500">{group.hint}</p>
            </div>
            <p className="text-right tabular-nums">
              <span className="text-sm font-semibold text-slate-900">{group.value}</span>
              <span className="ml-1.5 inline-block w-9 text-xs text-slate-400">{share(group.value)}%</span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
