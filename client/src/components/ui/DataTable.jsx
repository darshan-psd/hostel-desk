import { cn } from '@/utils/cn.js';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';
import { usePagedRows } from '@/hooks/usePagedRows.js';
import EmptyState from './EmptyState.jsx';
import ErrorState from './ErrorState.jsx';
import Pagination from './Pagination.jsx';
import Skeleton from './Skeleton.jsx';

/**
 * Responsive table: a real <table> from `md` up, stacked cards on phones.
 * Pages of `pageSize` (default 20) rows are shown client-side when it is given more
 * rows than that; server-paginated lists pass one page, so they are not paged twice.
 *
 * @param {{
 *   columns: Array<{ key: string, header: string, render?: (row: any) => import('react').ReactNode,
 *                    className?: string, headerClassName?: string, hideOnMobile?: boolean, primary?: boolean }>,
 *   data?: any[], rowKey?: string | ((row: any) => string|number), loading?: boolean,
 *   error?: unknown, onRetry?: () => void, onRowClick?: (row: any) => void,
 *   empty?: { icon?: any, title: string, description?: string, action?: import('react').ReactNode },
 *   skeletonRows?: number, caption?: string, pageSize?: number, paginate?: boolean
 * }} props
 */
export default function DataTable({
  columns,
  data = [],
  rowKey = 'id',
  loading = false,
  error,
  onRetry,
  onRowClick,
  empty = { title: 'Nothing here yet' },
  skeletonRows = 5,
  caption,
  className,
  rowClassName,
  pageSize = DEFAULT_PAGE_SIZE,
  paginate = true,
}) {
  const paged = usePagedRows(data, pageSize, paginate);
  const rows = paged.visible;
  const keyOf = (row, index) => (typeof rowKey === 'function' ? rowKey(row) : (row[rowKey] ?? index));
  const cell = (column, row) => (column.render ? column.render(row) : (row[column.key] ?? '—'));

  if (error) return <ErrorState compact message="We couldn't load this list. Please try again." onRetry={onRetry} />;
  if (!loading && data.length === 0) return <EmptyState compact {...empty} />;

  const interactive = Boolean(onRowClick);
  const rowProps = (row) =>
    interactive
      ? {
          onClick: () => onRowClick(row),
          onKeyDown: (event) => {
            // Keys pressed on a button or link inside the row belong to that control.
            if (event.target !== event.currentTarget) return;
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onRowClick(row);
            }
          },
          tabIndex: 0,
          role: 'button',
        }
      : {};

  return (
    <div className={className}>
      {/* Desktop / tablet */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70">
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cn('whitespace-nowrap px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500', column.headerClassName)}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading
              ? Array.from({ length: skeletonRows }, (_, index) => (
                  <tr key={`skeleton-${index}`}>
                    {columns.map((column) => (
                      <td key={column.key} className="px-5 py-4">
                        <Skeleton className="h-4 w-3/4" />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((row, index) => (
                  <tr
                    key={keyOf(row, index)}
                    {...rowProps(row)}
                    className={cn(
                      'transition-colors',
                      interactive && 'cursor-pointer outline-none hover:bg-slate-50 focus-visible:bg-brand-25',
                      rowClassName?.(row),
                    )}
                  >
                    {columns.map((column) => (
                      <td key={column.key} className={cn('px-5 py-3.5 align-middle text-slate-700', column.className)}>
                        {cell(column, row)}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      {/* Phones */}
      <ul className="divide-y divide-slate-100 md:hidden">
        {loading
          ? Array.from({ length: Math.min(skeletonRows, 3) }, (_, index) => (
              <li key={`skeleton-${index}`} className="space-y-2.5 px-4 py-4">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3.5 w-3/4" />
                <Skeleton className="h-3.5 w-2/3" />
              </li>
            ))
          : rows.map((row, index) => {
              const primary = columns.find((column) => column.primary) ?? columns[0];
              return (
                <li
                  key={keyOf(row, index)}
                  {...rowProps(row)}
                  className={cn(
                    'px-4 py-4',
                    interactive && 'cursor-pointer outline-none active:bg-slate-50 focus-visible:bg-brand-25',
                    rowClassName?.(row),
                  )}
                >
                  <div className="mb-2.5">{cell(primary, row)}</div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                    {columns
                      .filter((column) => column !== primary && !column.hideOnMobile)
                      .map((column) => (
                        <div key={column.key} className="min-w-0">
                          <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{column.header}</dt>
                          <dd className="mt-0.5 truncate text-sm text-slate-700">{cell(column, row)}</dd>
                        </div>
                      ))}
                  </dl>
                </li>
              );
            })}
      </ul>
      {paged.active && !loading && (
        <Pagination className="border-t border-slate-100 px-4 py-3" page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} />
      )}
    </div>
  );
}
