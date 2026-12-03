import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useDebounce } from '@/hooks/useDebounce.js';
import { cn } from '@/utils/cn.js';
import { fieldBase } from './formStyles.js';

/**
 * Debounced search box. `onSearch` fires with the trimmed term once typing pauses.
 * If the parent changes `value` (e.g. "clear filters"), the box follows it.
 */
export default function SearchBar({ value = '', onSearch, placeholder = 'Search…', delay = 350, className, label = 'Search' }) {
  const [term, setTerm] = useState(value);
  const [syncedValue, setSyncedValue] = useState(value);
  const debounced = useDebounce(term, delay);
  const onSearchRef = useRef(onSearch);
  const lastEmitted = useRef(value);

  if (value !== syncedValue) {
    setSyncedValue(value);
    setTerm(value);
  }

  useEffect(() => {
    onSearchRef.current = onSearch;
  });

  useEffect(() => {
    const next = debounced.trim();
    if (next === lastEmitted.current) return;
    lastEmitted.current = next;
    onSearchRef.current?.(next);
  }, [debounced]);

  return (
    <div className={cn('relative', className)} role="search">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-slate-400" aria-hidden="true" />
      <input
        type="search"
        value={term}
        onChange={(event) => setTerm(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className={cn(fieldBase, 'h-10 pl-10 pr-9 [&::-webkit-search-cancel-button]:hidden')}
      />
      {term && (
        <button
          type="button"
          onClick={() => setTerm('')}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          aria-label="Clear search"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
