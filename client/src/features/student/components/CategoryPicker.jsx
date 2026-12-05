import { Check } from 'lucide-react';
import CategoryIcon from '@/components/complaints/CategoryIcon.jsx';
import { cn } from '@/utils/cn.js';

/** Categories as selectable cards (native radios underneath). */
export default function CategoryPicker({ categories, value, onChange, error, labelledBy }) {
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      data-invalid={error ? 'true' : undefined}
      className="grid grid-cols-2 gap-3 sm:grid-cols-3"
    >
      {categories.map((category) => {
        const checked = value === category.id;
        return (
          <label
            key={category.id}
            className={cn(
              'group relative flex cursor-pointer flex-col rounded-xl border bg-white p-4 transition',
              'hover:border-brand-300 hover:bg-brand-25/50 has-focus-visible:ring-4 has-focus-visible:ring-brand-500/25',
              checked ? 'border-brand-500 bg-brand-25 ring-4 ring-brand-500/15' : error ? 'border-red-300' : 'border-slate-200',
            )}
          >
            <input
              type="radio"
              name="category"
              value={category.id}
              checked={checked}
              onChange={() => onChange(category.id)}
              className="sr-only"
            />
            <span
              className={cn(
                'grid size-10 place-items-center rounded-xl transition',
                checked ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 group-hover:bg-brand-100 group-hover:text-brand-700',
              )}
            >
              <CategoryIcon icon={category.icon} className="size-5" />
            </span>
            <span className="mt-3 text-sm font-semibold text-slate-900">{category.name}</span>
            {category.description && (
              <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-500">{category.description}</span>
            )}
            {checked && (
              <span className="absolute right-3 top-3 grid size-5 place-items-center rounded-full bg-brand-600 text-white">
                <Check className="size-3" strokeWidth={3} aria-hidden="true" />
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}
