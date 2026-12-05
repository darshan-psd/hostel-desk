import { ChevronDown } from 'lucide-react';
import { cn } from '@/utils/cn.js';
import { fieldBase, fieldError } from './formStyles.js';

/**
 * @param {{ options: Array<{ value: string|number, label: string, disabled?: boolean }>, placeholder?: string, error?: string }} props
 */
export default function Select({ options = [], placeholder, error, className, ref, ...props }) {
  return (
    <div className="relative">
      <select
        ref={ref}
        aria-invalid={error ? true : undefined}
        className={cn(fieldBase, 'h-10 appearance-none pl-3 pr-10', error && fieldError, className)}
        {...props}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
        aria-hidden="true"
      />
    </div>
  );
}
