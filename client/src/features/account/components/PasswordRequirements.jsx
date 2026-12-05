import { Check } from 'lucide-react';
import { cn } from '@/utils/cn.js';
import { PASSWORD_RULES } from '../passwordRules.js';

export default function PasswordRequirements({ value = '', id }) {
  return (
    <ul id={id} className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5" aria-label="Password requirements">
      {PASSWORD_RULES.map((rule) => {
        const met = rule.test(value);
        return (
          <li key={rule.id} className={cn('flex items-center gap-1.5 text-xs transition-colors', met ? 'text-emerald-700' : 'text-slate-500')}>
            <span
              className={cn(
                'grid size-4 shrink-0 place-items-center rounded-full transition-colors',
                met ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-transparent',
              )}
              aria-hidden="true"
            >
              <Check className="size-3" strokeWidth={3} />
            </span>
            {rule.label}
            <span className="sr-only">{met ? '(met)' : '(not met)'}</span>
          </li>
        );
      })}
    </ul>
  );
}
