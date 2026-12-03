import { Link } from 'react-router-dom';
import { cn } from '@/utils/cn.js';
import Spinner from './Spinner.jsx';

const VARIANTS = {
  primary: 'bg-brand-600 text-white shadow-xs hover:bg-brand-700 focus-visible:ring-brand-500/30',
  secondary:
    'border border-slate-300 bg-white text-slate-700 shadow-xs hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-slate-400/25',
  soft: 'bg-brand-50 text-brand-700 hover:bg-brand-100 focus-visible:ring-brand-500/25',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-slate-400/25',
  danger: 'bg-red-600 text-white shadow-xs hover:bg-red-700 focus-visible:ring-red-500/30',
  success: 'bg-emerald-600 text-white shadow-xs hover:bg-emerald-700 focus-visible:ring-emerald-500/30',
  link: 'text-brand-700 underline-offset-4 hover:underline focus-visible:ring-brand-500/25 !h-auto !px-0',
};

const SIZES = {
  sm: 'h-8 gap-1.5 rounded-lg px-3 text-[13px]',
  md: 'h-10 gap-2 rounded-lg px-4 text-sm',
  lg: 'h-11 gap-2 rounded-xl px-5 text-[15px]',
  icon: 'size-10 rounded-lg',
  'icon-sm': 'size-8 rounded-lg',
};

/**
 * @param {{
 *   variant?: keyof typeof VARIANTS, size?: keyof typeof SIZES, loading?: boolean,
 *   leftIcon?: import('react').ElementType, rightIcon?: import('react').ElementType,
 *   to?: string, fullWidth?: boolean
 * } & import('react').ButtonHTMLAttributes<HTMLButtonElement>} props
 */
export default function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  leftIcon: LeftIcon,
  rightIcon: RightIcon,
  to,
  fullWidth = false,
  type = 'button',
  className,
  children,
  ...props
}) {
  const classes = cn(
    'inline-flex select-none items-center justify-center whitespace-nowrap font-semibold transition-colors duration-150',
    'outline-none focus-visible:ring-4 disabled:pointer-events-none disabled:opacity-55',
    VARIANTS[variant],
    SIZES[size],
    fullWidth && 'w-full',
    className,
  );
  const iconClass = size === 'sm' || size === 'icon-sm' ? 'size-4' : 'size-[18px]';

  const content = (
    <>
      {loading ? <Spinner className={iconClass} /> : LeftIcon && <LeftIcon className={iconClass} aria-hidden="true" />}
      {children}
      {!loading && RightIcon && <RightIcon className={iconClass} aria-hidden="true" />}
    </>
  );

  // A disabled link can't be expressed with <a>, so it falls back to a disabled button.
  if (to && !disabled && !loading) {
    return (
      <Link to={to} className={classes} {...props}>
        {content}
      </Link>
    );
  }

  return (
    <button type={type} className={classes} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {content}
    </button>
  );
}
