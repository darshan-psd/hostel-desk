import { LoaderCircle } from 'lucide-react';
import { cn } from '@/utils/cn.js';

export default function Spinner({ className, label }) {
  return (
    <LoaderCircle
      className={cn('size-5 animate-spin', className)}
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
