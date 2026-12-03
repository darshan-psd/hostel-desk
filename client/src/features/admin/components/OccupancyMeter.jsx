import { cn } from '@/utils/cn.js';

/** Occupied vs capacity as a meter (one hue on a same-hue track) with the figures beside it. */
export default function OccupancyMeter({ occupied, capacity, className }) {
  const percent = capacity ? Math.min(100, Math.round((occupied / capacity) * 100)) : 0;
  return (
    <div className={className}>
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium text-slate-600">Occupancy</span>
        <span className="tabular-nums text-slate-500">
          <span className="font-semibold text-slate-900">{occupied}</span> / {capacity} beds · {percent}%
        </span>
      </div>
      <div
        className="mt-1.5 h-2 overflow-hidden rounded-[4px] bg-brand-100"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={capacity}
        aria-valuenow={occupied}
        aria-label={`${occupied} of ${capacity} beds occupied`}
      >
        <div className={cn('h-full rounded-[4px] bg-brand-600')} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
