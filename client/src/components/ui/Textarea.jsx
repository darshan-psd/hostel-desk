import { cn } from '@/utils/cn.js';
import { fieldBase, fieldError } from './formStyles.js';

export default function Textarea({ className, error, rows = 4, maxLength, value, showCount = false, ref, ...props }) {
  return (
    <div>
      <textarea
        ref={ref}
        rows={rows}
        maxLength={maxLength}
        value={value}
        aria-invalid={error ? true : undefined}
        className={cn(fieldBase, 'resize-y px-3 py-2.5 leading-relaxed', error && fieldError, className)}
        {...props}
      />
      {showCount && maxLength && (
        <p className="mt-1 text-right text-xs text-slate-400">
          {String(value ?? '').length}/{maxLength}
        </p>
      )}
    </div>
  );
}
