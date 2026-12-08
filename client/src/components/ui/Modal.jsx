import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/utils/cn.js';

const SIZES = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
};

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const FORM_FIELD =
  'textarea:not([disabled]), select:not([disabled]), input:not([disabled]):not([type="hidden"]):not([type="file"])';

/**
 * Where focus goes when a dialog opens: the requested element, else a field that
 * already took focus (autoFocus), else the first form field. The close button is
 * only a last resort: focusing it means the first space typed closes the dialog.
 */
function initialFocus(panel, requested) {
  if (requested) return requested;
  const active = document.activeElement;
  if (active && active !== panel && panel.contains(active)) return active;
  return panel.querySelector(FORM_FIELD) ?? panel.querySelector(FOCUSABLE) ?? panel;
}

/**
 * Accessible dialog: focus moves inside and is trapped, Escape and backdrop
 * clicks close it, page scroll is locked, and focus returns to the trigger.
 */
export default function Modal({ open, ...props }) {
  // Mounting on open lets the panel note the trigger before any field takes focus.
  return open ? <ModalPanel {...props} /> : null;
}

function ModalPanel({
  onClose,
  title,
  description,
  icon,
  size = 'md',
  footer,
  closeOnBackdrop = true,
  hideCloseButton = false,
  initialFocusRef,
  children,
}) {
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const [trigger] = useState(() => document.activeElement);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const panel = panelRef.current;
    if (panel) initialFocus(panel, initialFocusRef?.current).focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const focusable = [...panel.querySelectorAll(FOCUSABLE)];
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      trigger?.focus?.();
    };
  }, [initialFocusRef, trigger]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        className="absolute inset-0 animate-fade-in bg-slate-900/50 backdrop-blur-[2px]"
        onClick={closeOnBackdrop ? () => onCloseRef.current?.() : undefined}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn(
          'relative flex max-h-[92dvh] w-full animate-scale-in flex-col rounded-t-2xl bg-white shadow-pop outline-none sm:rounded-2xl',
          SIZES[size],
        )}
      >
        {(title || !hideCloseButton) && (
          <div className="flex items-start gap-4 px-5 pb-2 pt-5 sm:px-6">
            {icon}
            <div className="min-w-0 flex-1">
              {title && (
                <h2 id={titleId} className="text-lg font-semibold text-slate-900">
                  {title}
                </h2>
              )}
              {description && (
                <p id={descriptionId} className="mt-1 text-sm leading-relaxed text-slate-500">
                  {description}
                </p>
              )}
            </div>
            {!hideCloseButton && (
              <button
                type="button"
                onClick={() => onCloseRef.current?.()}
                className="-mr-2 -mt-1 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close dialog"
              >
                <X className="size-5" />
              </button>
            )}
          </div>
        )}
        {children && <div className="overflow-y-auto px-5 py-3 sm:px-6">{children}</div>}
        {footer && (
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
