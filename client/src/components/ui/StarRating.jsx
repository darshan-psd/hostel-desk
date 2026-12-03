import { useState } from 'react';
import { Star } from 'lucide-react';
import { cn } from '@/utils/cn.js';

const LABELS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

/** Read-only stars. */
export function Stars({ value = 0, size = 'size-4', className }) {
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)} role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={cn(size, star <= Math.round(value) ? 'fill-amber-400 text-amber-400' : 'fill-slate-200 text-slate-200')}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

/** Radio-based star input (keyboard: arrow keys). */
export default function StarRating({ value, onChange, name = 'rating', error }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div>
      <div role="radiogroup" aria-label="Rating" className="flex items-center gap-1" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((star) => (
          <label key={star} className="cursor-pointer rounded-md p-0.5 has-focus-visible:ring-4 has-focus-visible:ring-brand-500/25" onMouseEnter={() => setHover(star)}>
            <input type="radio" name={name} value={star} checked={value === star} onChange={() => onChange(star)} className="sr-only" />
            <Star
              className={cn('size-8 transition', star <= shown ? 'fill-amber-400 text-amber-400' : 'fill-slate-100 text-slate-300')}
              aria-hidden="true"
            />
            <span className="sr-only">
              {star} star{star > 1 ? 's' : ''} — {LABELS[star]}
            </span>
          </label>
        ))}
        <span className="ml-2 text-sm font-medium text-slate-600">{LABELS[shown] ?? ''}</span>
      </div>
      {error && <p className="mt-1.5 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}
