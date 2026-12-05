import { CircleAlert } from 'lucide-react';
import { cn } from '@/utils/cn.js';

/**
 * Label + control + hint/error. Give the control `id={htmlFor}` and
 * `aria-describedby={`${htmlFor}-message`}` so assistive tech reads the message.
 */
export default function FormField({ label, htmlFor, error, hint, required, labelAction, className, children }) {
  return (
    <div className={className}>
      {(label || labelAction) && (
        <div className="mb-1.5 flex items-center justify-between gap-2">
          {label && (
            <label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
              {label}
              {required && (
                <span className="ml-0.5 text-red-500" aria-hidden="true">
                  *
                </span>
              )}
            </label>
          )}
          {labelAction}
        </div>
      )}
      {children}
      {error ? (
        <p id={htmlFor ? `${htmlFor}-message` : undefined} className="mt-1.5 flex items-start gap-1 text-xs font-medium text-red-600">
          <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : hint ? (
        <p id={htmlFor ? `${htmlFor}-message` : undefined} className={cn('mt-1.5 text-xs text-slate-500')}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
