import { cn } from '@/utils/cn.js';

// Full class strings so Tailwind can detect them at build time.
const TONES = {
  gray: 'bg-slate-100 text-slate-700 ring-slate-200',
  brand: 'bg-brand-50 text-brand-700 ring-brand-200',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
  cyan: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  teal: 'bg-teal-50 text-teal-700 ring-teal-200',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  orange: 'bg-orange-50 text-orange-700 ring-orange-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  rose: 'bg-rose-50 text-rose-700 ring-rose-200',
  emerald: 'bg-green-100 text-green-800 ring-green-300',
  slate: 'bg-slate-200 text-slate-800 ring-slate-300',
};

const DOTS = {
  gray: 'bg-slate-400',
  brand: 'bg-brand-500',
  blue: 'bg-sky-500',
  indigo: 'bg-indigo-500',
  violet: 'bg-violet-500',
  cyan: 'bg-cyan-500',
  teal: 'bg-teal-500',
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  orange: 'bg-orange-500',
  red: 'bg-red-500',
  rose: 'bg-rose-500',
  emerald: 'bg-green-600',
  slate: 'bg-slate-600',
};

/**
 * @param {{ tone?: keyof typeof TONES, dot?: boolean, pulse?: boolean, size?: 'sm'|'md' }} props
 */
export default function Badge({ tone = 'gray', dot = false, pulse = false, size = 'md', className, children }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-medium ring-1 ring-inset',
        size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-xs',
        TONES[tone] ?? TONES.gray,
        className,
      )}
    >
      {dot && (
        <span className="relative flex size-1.5" aria-hidden="true">
          {pulse && <span className={cn('absolute inline-flex size-full animate-ping rounded-full opacity-75', DOTS[tone])} />}
          <span className={cn('relative inline-flex size-1.5 rounded-full', DOTS[tone] ?? DOTS.gray)} />
        </span>
      )}
      {children}
    </span>
  );
}
