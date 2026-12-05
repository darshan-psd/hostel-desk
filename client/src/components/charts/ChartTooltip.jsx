/** Tooltip card shared by all charts (text uses text colours; a swatch carries identity). */
export default function ChartTooltip({ active, payload, label, labelFormatter, valueFormatter = (value) => value }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-pop">
      {label !== undefined && <p className="mb-1 font-semibold text-slate-900">{labelFormatter ? labelFormatter(label) : label}</p>}
      <ul className="space-y-0.5">
        {payload.map((entry) => (
          <li key={entry.dataKey} className="flex items-center gap-2 text-slate-600">
            <span className="size-2 rounded-sm" style={{ backgroundColor: entry.color ?? entry.fill }} aria-hidden="true" />
            <span>{entry.name}</span>
            <span className="ml-auto pl-3 font-semibold tabular-nums text-slate-900">{valueFormatter(entry.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
