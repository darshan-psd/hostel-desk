import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/utils/cn.js';
import { ToastContext } from './toast-context.js';

const STYLES = {
  success: { icon: CircleCheck, iconClass: 'text-emerald-600', bar: 'bg-emerald-500' },
  error: { icon: CircleAlert, iconClass: 'text-red-600', bar: 'bg-red-500' },
  warning: { icon: TriangleAlert, iconClass: 'text-amber-600', bar: 'bg-amber-500' },
  info: { icon: Info, iconClass: 'text-brand-600', bar: 'bg-brand-500' },
};

const MAX_VISIBLE = 4;

export default function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());
  const nextId = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  }, []);

  const show = useCallback(
    (type, message, { title, duration = type === 'error' ? 6000 : 4000 } = {}) => {
      nextId.current += 1;
      const id = nextId.current;
      setToasts((current) => [...current.slice(-(MAX_VISIBLE - 1)), { id, type, title, message }]);
      timers.current.set(id, setTimeout(() => dismiss(id), duration));
      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    const activeTimers = timers.current;
    return () => activeTimers.forEach(clearTimeout);
  }, []);

  const api = useMemo(
    () => ({
      show,
      dismiss,
      success: (message, options) => show('success', message, options),
      error: (message, options) => show('error', message, options),
      warning: (message, options) => show('warning', message, options),
      info: (message, options) => show('info', message, options),
    }),
    [show, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div
          aria-live="polite"
          aria-atomic="false"
          // Bottom corner: never covers the top bar or page-header action buttons.
          className="pointer-events-none fixed inset-x-4 bottom-4 z-100 flex flex-col-reverse items-center gap-2 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:items-end"
        >
          {toasts.map((toast) => {
            const style = STYLES[toast.type] ?? STYLES.info;
            const Icon = style.icon;
            return (
              <div
                key={toast.id}
                role={toast.type === 'error' ? 'alert' : 'status'}
                className="pointer-events-auto relative flex w-full max-w-sm animate-toast-in items-start gap-3 overflow-hidden rounded-xl border border-slate-200 bg-white p-4 pl-5 shadow-pop"
              >
                <span className={cn('absolute inset-y-0 left-0 w-1', style.bar)} aria-hidden="true" />
                <Icon className={cn('mt-0.5 size-5 shrink-0', style.iconClass)} aria-hidden="true" />
                <div className="min-w-0 flex-1 text-sm">
                  {toast.title && <p className="font-semibold text-slate-900">{toast.title}</p>}
                  <p className={cn('text-slate-600', !toast.title && 'text-slate-800')}>{toast.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  className="-m-1 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                  aria-label="Dismiss notification"
                >
                  <X className="size-4" />
                </button>
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}
