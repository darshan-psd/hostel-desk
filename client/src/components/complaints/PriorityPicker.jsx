import { Siren } from 'lucide-react';
import { PRIORITY_OPTIONS } from '@/constants/complaints.js';
import { cn } from '@/utils/cn.js';

// Full class strings per option so Tailwind can see them.
const CHECKED = {
  low: 'has-checked:border-slate-500 has-checked:bg-slate-50 has-checked:ring-slate-500/15',
  medium: 'has-checked:border-sky-500 has-checked:bg-sky-50 has-checked:ring-sky-500/15',
  high: 'has-checked:border-orange-500 has-checked:bg-orange-50 has-checked:ring-orange-500/15',
  emergency: 'has-checked:border-red-500 has-checked:bg-red-50 has-checked:ring-red-500/20',
};
const DOT = { low: 'bg-slate-400', medium: 'bg-sky-500', high: 'bg-orange-500', emergency: 'bg-red-500' };

/** Native radio group styled as cards (arrow keys move between options). */
export default function PriorityPicker({ value, onChange, error, name = 'priority', labelledBy }) {
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      data-invalid={error ? 'true' : undefined}
      className="grid grid-cols-2 gap-3 lg:grid-cols-4"
    >
      {PRIORITY_OPTIONS.map((option) => (
        <label
          key={option.value}
          className={cn(
            'relative flex cursor-pointer flex-col rounded-xl border border-slate-200 bg-white p-3.5 transition',
            'hover:border-slate-300 has-checked:ring-4 has-focus-visible:ring-4 has-focus-visible:ring-brand-500/25',
            CHECKED[option.value],
            error && 'border-red-300',
          )}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            {option.value === 'emergency' ? (
              <Siren className="size-4 text-red-600" aria-hidden="true" />
            ) : (
              <span className={cn('size-2 rounded-full', DOT[option.value])} aria-hidden="true" />
            )}
            {option.label}
          </span>
          <span className="mt-1 text-xs leading-snug text-slate-500">{option.hint}</span>
        </label>
      ))}
    </div>
  );
}
