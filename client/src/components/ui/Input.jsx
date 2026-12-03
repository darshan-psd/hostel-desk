import { cn } from '@/utils/cn.js';
import { fieldBase, fieldError } from './formStyles.js';

/**
 * Text input with optional leading icon and trailing element (e.g. a toggle button).
 * Accepts `ref` directly (React 19).
 */
export default function Input({ className, error, leftIcon: LeftIcon, rightElement, ref, ...props }) {
  return (
    <div className="relative">
      {LeftIcon && (
        <LeftIcon
          className="pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-slate-400"
          aria-hidden="true"
        />
      )}
      <input
        ref={ref}
        aria-invalid={error ? true : undefined}
        className={cn(fieldBase, 'h-10 px-3', LeftIcon && 'pl-10', rightElement && 'pr-11', error && fieldError, className)}
        {...props}
      />
      {rightElement && <div className="absolute inset-y-0 right-0 flex items-center pr-1.5">{rightElement}</div>}
    </div>
  );
}
