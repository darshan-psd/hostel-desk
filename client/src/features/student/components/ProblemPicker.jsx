import { cn } from '@/utils/cn.js';

/** Predefined problems for the chosen category, as pill-shaped radios. */
export default function ProblemPicker({ problems, value, onChange, error, labelledBy }) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} data-invalid={error ? 'true' : undefined} className="flex flex-wrap gap-2">
      {problems.map((problem) => {
        const checked = value === problem.id;
        return (
          <label
            key={problem.id}
            className={cn(
              'cursor-pointer rounded-full border px-3.5 py-2 text-sm font-medium transition',
              'has-focus-visible:ring-4 has-focus-visible:ring-brand-500/25',
              checked
                ? 'border-brand-600 bg-brand-600 text-white shadow-xs'
                : cn('bg-white text-slate-700 hover:border-brand-300 hover:bg-brand-25', error ? 'border-red-300' : 'border-slate-300'),
              problem.isOther && !checked && 'border-dashed',
            )}
          >
            <input
              type="radio"
              name="problem"
              value={problem.id}
              checked={checked}
              onChange={() => onChange(problem.id)}
              className="sr-only"
            />
            {problem.title}
          </label>
        );
      })}
    </div>
  );
}
