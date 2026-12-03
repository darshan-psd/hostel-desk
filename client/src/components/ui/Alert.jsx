import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { cn } from '@/utils/cn.js';

const TONES = {
  error: { icon: CircleAlert, classes: 'border-red-200 bg-red-50 text-red-800', iconClass: 'text-red-500' },
  success: { icon: CircleCheck, classes: 'border-emerald-200 bg-emerald-50 text-emerald-800', iconClass: 'text-emerald-500' },
  warning: { icon: TriangleAlert, classes: 'border-amber-200 bg-amber-50 text-amber-900', iconClass: 'text-amber-500' },
  info: { icon: Info, classes: 'border-brand-200 bg-brand-25 text-brand-900', iconClass: 'text-brand-500' },
};

export default function Alert({ tone = 'info', title, children, className, action }) {
  const { icon: Icon, classes, iconClass } = TONES[tone] ?? TONES.info;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cn('flex gap-3 rounded-xl border p-3.5 text-sm', classes, className)}>
      <Icon className={cn('mt-0.5 size-[18px] shrink-0', iconClass)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn(title && 'mt-0.5', 'leading-relaxed opacity-90')}>{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}
