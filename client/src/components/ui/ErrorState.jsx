import { CircleAlert, RefreshCw } from 'lucide-react';
import { cn } from '@/utils/cn.js';
import Button from './Button.jsx';

export default function ErrorState({
  title = "Couldn't load this",
  message = 'Something went wrong while loading. Please try again.',
  onRetry,
  className,
  compact = false,
}) {
  return (
    <div role="alert" className={cn('flex flex-col items-center text-center', compact ? 'px-4 py-8' : 'px-6 py-14', className)}>
      <span className="grid size-12 place-items-center rounded-2xl bg-red-50 text-red-500 ring-8 ring-red-50/50">
        <CircleAlert className="size-6" aria-hidden="true" />
      </span>
      <h3 className="mt-5 text-[15px] font-semibold text-slate-900">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-slate-500">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" leftIcon={RefreshCw} onClick={onRetry} className="mt-5">
          Try again
        </Button>
      )}
    </div>
  );
}
