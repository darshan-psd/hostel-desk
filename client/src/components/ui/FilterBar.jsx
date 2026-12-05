import { X } from 'lucide-react';
import { cn } from '@/utils/cn.js';
import Select from './Select.jsx';

/** A row of filter controls that wraps on small screens. */
export function FilterBar({ children, onClear, activeCount = 0, className }) {
  return (
    <div className={cn('flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center', className)}>
      {children}
      {activeCount > 0 && onClear && (
        <button
          type="button"
          onClick={onClear}
          className="inline-flex h-10 items-center gap-1.5 self-start rounded-lg px-3 text-sm font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 lg:self-auto"
        >
          <X className="size-4" aria-hidden="true" />
          Clear filters ({activeCount})
        </button>
      )}
    </div>
  );
}

/** Compact labelled select for filter bars ("All …" = no filter). */
// "Category" → "All categories", "Hostel" → "All hostels", "Status" → "All statuses".
function plural(word) {
  if (/(s|x|sh|ch)$/.test(word)) return `${word}es`;
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}

export function FilterSelect({ label, value, onChange, options, allLabel, className, disabled }) {
  return (
    <label className={cn('block lg:w-48', className)}>
      <span className="sr-only">{label}</span>
      <Select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={allLabel ?? `All ${plural(label.toLowerCase())}`}
        options={options}
        disabled={disabled}
        aria-label={label}
      />
    </label>
  );
}

export function DateInput({ label, value, onChange, className }) {
  return (
    <label className={cn('flex items-center gap-2 text-sm text-slate-500', className)}>
      <span className="shrink-0">{label}</span>
      <input
        type="date"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 shadow-xs focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15 lg:w-40"
      />
    </label>
  );
}
