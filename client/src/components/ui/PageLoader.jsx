import { cn } from '@/utils/cn.js';
import Spinner from './Spinner.jsx';

export default function PageLoader({ label = 'Loading…', fullScreen = false }) {
  return (
    <div
      className={cn('flex flex-col items-center justify-center gap-3 text-slate-500', fullScreen ? 'min-h-dvh' : 'min-h-[50vh]')}
    >
      <Spinner className="size-7 text-brand-600" label={label} />
      <p className="text-sm">{label}</p>
    </div>
  );
}
