import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/utils/cn.js';
import Skeleton from '@/components/ui/Skeleton.jsx';

const ICON_TONES = {
  brand: 'bg-brand-50 text-brand-600',
  blue: 'bg-sky-50 text-sky-600',
  amber: 'bg-amber-50 text-amber-600',
  green: 'bg-emerald-50 text-emerald-600',
  red: 'bg-red-50 text-red-600',
  orange: 'bg-orange-50 text-orange-600',
  violet: 'bg-violet-50 text-violet-600',
  teal: 'bg-teal-50 text-teal-600',
  gray: 'bg-slate-100 text-slate-600',
};

/**
 * Dashboard metric. Pass `to` to make the whole card a link
 * (e.g. to a pre-filtered complaint list).
 */
export default function StatCard({ label, value, icon: Icon, tone = 'brand', hint, to, loading = false, highlight = false }) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        {Icon && (
          <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', ICON_TONES[tone] ?? ICON_TONES.brand)}>
            <Icon className="size-5" aria-hidden="true" />
          </span>
        )}
      </div>
      <div className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
        {loading ? <Skeleton className="h-9 w-16" /> : value}
      </div>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </>
  );

  const base = cn(
    'relative block rounded-2xl border bg-white p-5 shadow-soft',
    highlight ? 'border-red-200 ring-1 ring-red-100' : 'border-slate-200',
  );

  if (!to) return <div className={base}>{body}</div>;

  return (
    <Link
      to={to}
      className={cn(
        base,
        'group outline-none transition duration-200 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card focus-visible:ring-4 focus-visible:ring-brand-500/25',
      )}
    >
      {body}
      <ArrowUpRight
        className="absolute bottom-4 right-4 size-4 text-slate-300 transition group-hover:text-brand-500"
        aria-hidden="true"
      />
    </Link>
  );
}
