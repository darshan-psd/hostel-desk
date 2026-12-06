import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { notificationsApi } from '@/api/notifications.api.js';
import { ROLE_META } from '@/constants/roles.js';
import Spinner from '@/components/ui/Spinner.jsx';
import NotificationItem from './NotificationItem.jsx';

const POLL_MS = 30_000;

/** Top-bar bell: unread badge (polled), latest notifications in a dropdown. */
export default function NotificationBell({ role }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const rootRef = useRef(null);
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);

  const refreshCount = useCallback(() => {
    notificationsApi.unreadCount().then(setCount).catch(() => {});
  }, []);

  useEffect(() => {
    refreshCount();
    const timer = setInterval(refreshCount, POLL_MS);
    window.addEventListener('focus', refreshCount);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refreshCount);
    };
  }, [refreshCount]);

  // Pages often trigger new notifications (e.g. after an action) — re-check on navigation.
  useEffect(() => {
    refreshCount();
  }, [pathname, refreshCount]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next) return;
    setLoading(true);
    try {
      const result = await notificationsApi.list({ pageSize: 8 });
      setItems(result.items);
      setCount(result.unreadCount);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  const openItem = (notification) => {
    setOpen(false);
    if (!notification.isRead) notificationsApi.markRead(notification.id).then(refreshCount).catch(() => {});
    if (notification.link) navigate(notification.link);
  };

  const markAll = async () => {
    await notificationsApi.markAllRead().catch(() => {});
    setItems((current) => current.map((item) => ({ ...item, isRead: true })));
    setCount(0);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={count ? `Notifications, ${count} unread` : 'Notifications'}
        className="relative rounded-xl p-2 text-slate-500 outline-none transition hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-4 focus-visible:ring-brand-500/25"
      >
        <Bell className="size-5" />
        {count > 0 && (
          <span className="absolute right-1 top-1 grid min-w-[18px] place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-[18px] text-white ring-2 ring-white">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 z-40 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] origin-top-right animate-scale-in overflow-hidden rounded-xl border border-slate-200 bg-white shadow-pop"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Notifications</p>
            {count > 0 && (
              <button type="button" onClick={markAll} className="flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800">
                <CheckCheck className="size-3.5" aria-hidden="true" /> Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[26rem] overflow-y-auto">
            {loading ? (
              <div className="grid place-items-center py-10 text-brand-600">
                <Spinner />
              </div>
            ) : items.length ? (
              <ul className="divide-y divide-slate-100">
                {items.map((item) => (
                  <li key={item.id}>
                    <NotificationItem notification={item} onOpen={openItem} compact />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-10 text-center text-sm text-slate-500">You&apos;re all caught up.</p>
            )}
          </div>
          <Link
            to={`${ROLE_META[role]?.home ?? `/${role}`}/notifications`}
            onClick={() => setOpen(false)}
            className="block border-t border-slate-100 px-4 py-2.5 text-center text-sm font-semibold text-brand-700 hover:bg-slate-50"
          >
            View all notifications
          </Link>
        </div>
      )}
    </div>
  );
}
