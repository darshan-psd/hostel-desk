import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/utils/cn.js';

const DropdownContext = createContext({ close: () => {} });

/** Click-to-open menu. Closes on outside click, Escape, or selecting an item. */
export function Dropdown({ trigger, triggerLabel, align = 'end', className, menuClassName, children }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={triggerLabel}
        className="flex items-center rounded-xl outline-none transition focus-visible:ring-4 focus-visible:ring-brand-500/25"
      >
        {trigger}
      </button>
      {open && (
        <DropdownContext.Provider value={{ close: () => setOpen(false) }}>
          <div
            id={menuId}
            role="menu"
            className={cn(
              'absolute z-40 mt-2 min-w-56 animate-scale-in rounded-xl border border-slate-200 bg-white p-1.5 shadow-pop',
              align === 'end' ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
              menuClassName,
            )}
          >
            {children}
          </div>
        </DropdownContext.Provider>
      )}
    </div>
  );
}

export function DropdownItem({ to, onClick, icon: Icon, tone = 'default', children }) {
  const { close } = useContext(DropdownContext);
  const classes = cn(
    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition',
    tone === 'danger' ? 'text-red-600 hover:bg-red-50' : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
  );
  const content = (
    <>
      {Icon && <Icon className="size-4 shrink-0 opacity-80" aria-hidden="true" />}
      {children}
    </>
  );
  const handleClick = (event) => {
    close();
    onClick?.(event);
  };

  if (to) {
    return (
      <Link to={to} role="menuitem" className={classes} onClick={handleClick}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" role="menuitem" className={classes} onClick={handleClick}>
      {content}
    </button>
  );
}

export function DropdownLabel({ children }) {
  return <div className="px-2.5 pb-2 pt-1.5">{children}</div>;
}

export function DropdownSeparator() {
  return <div className="my-1.5 h-px bg-slate-100" role="separator" />;
}
