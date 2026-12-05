import { cn } from '@/utils/cn.js';

/** DSU crest + product name. `tone="light"` is for dark backgrounds. */
export default function Logo({ tone = 'dark', compact = false, className }) {
  const light = tone === 'light';
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <img
        src="/dsu-logo.png"
        alt="Dhanalakshmi Srinivasan University"
        width={40}
        height={40}
        className={cn('size-10 shrink-0 rounded-full', light && 'bg-white p-0.5 shadow-sm')}
      />
      {!compact && (
        <span className="leading-tight">
          <span className={cn('block text-[15px] font-bold tracking-tight', light ? 'text-white' : 'text-slate-900')}>DSU Help Desk</span>
          <span className={cn('block text-xs font-medium', light ? 'text-brand-200' : 'text-slate-500')}>Hostel Help &amp; Maintenance</span>
        </span>
      )}
    </span>
  );
}
