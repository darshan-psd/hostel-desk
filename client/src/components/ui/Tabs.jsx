import { cn } from '@/utils/cn.js';

/**
 * Segmented tabs. Controlled: `value` + `onChange`.
 * @param {{ tabs: Array<{ value: string, label: string, count?: number }> }} props
 */
export default function Tabs({ tabs, value, onChange, className, ariaLabel = 'Views' }) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={cn('inline-flex max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1', className)}>
      {tabs.map((tab) => {
        const selected = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.value)}
            className={cn(
              'inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium outline-none transition',
              'focus-visible:ring-4 focus-visible:ring-brand-500/25',
              selected ? 'bg-white text-slate-900 shadow-soft' : 'text-slate-600 hover:text-slate-900',
            )}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span
                className={cn(
                  'rounded-full px-1.5 text-xs tabular-nums',
                  selected ? 'bg-brand-50 text-brand-700' : 'bg-slate-200 text-slate-600',
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
