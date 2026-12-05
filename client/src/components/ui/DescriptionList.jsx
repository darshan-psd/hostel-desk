import { cn } from '@/utils/cn.js';

/**
 * Label/value pairs.
 * @param {{ items: Array<{ label: string, value: import('react').ReactNode, icon?: any, span?: 2 }>, columns?: 1|2|3 }} props
 */
export default function DescriptionList({ items, columns = 2, className }) {
  const grid = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-2 lg:grid-cols-3' }[columns];
  return (
    <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-5', grid, className)}>
      {items.map(({ label, value, icon: Icon, span }) => (
        <div key={label} className={cn('min-w-0', span === 2 && 'sm:col-span-2')}>
          <dt className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-400">
            {Icon && <Icon className="size-3.5" aria-hidden="true" />}
            {label}
          </dt>
          <dd className="mt-1 break-words text-sm font-medium text-slate-800">{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
