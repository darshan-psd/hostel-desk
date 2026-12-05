import { Inbox } from 'lucide-react';
import { cn } from '@/utils/cn.js';

export default function EmptyState({ icon: Icon = Inbox, title, description, action, className, compact = false }) {
  return (
    <div className={cn('flex flex-col items-center text-center', compact ? 'px-4 py-8' : 'px-6 py-14', className)}>
      <span className="grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-500 ring-8 ring-slate-50">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <h3 className="mt-5 text-[15px] font-semibold text-slate-900">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-slate-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
