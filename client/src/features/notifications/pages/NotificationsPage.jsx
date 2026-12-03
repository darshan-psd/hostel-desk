import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellOff, CheckCheck } from 'lucide-react';
import { notificationsApi } from '@/api/notifications.api.js';
import NotificationItem from '@/components/notifications/NotificationItem.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card } from '@/components/ui/Card.jsx';
import EmptyState from '@/components/ui/EmptyState.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import Pagination from '@/components/ui/Pagination.jsx';
import Skeleton from '@/components/ui/Skeleton.jsx';
import Tabs from '@/components/ui/Tabs.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';

const PAGE_SIZE = 15;

/** Shared by all three portals; the API only returns the signed-in user's notifications. */
export default function NotificationsPage() {
  useDocumentTitle('Notifications');
  const navigate = useNavigate();
  const toast = useToast();
  const [view, setView] = useState('all');
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useAsync(
    (signal) => notificationsApi.list({ page, pageSize: PAGE_SIZE, unread: view === 'unread' ? 'true' : undefined }, { signal }),
    [page, view],
  );

  const open = async (notification) => {
    if (!notification.isRead) await notificationsApi.markRead(notification.id).catch(() => {});
    if (notification.link) navigate(notification.link);
    else reload();
  };

  const markAll = async () => {
    await notificationsApi.markAllRead();
    toast.success('All notifications marked as read.');
    reload();
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Updates about complaints you're involved in."
        actions={
          data?.unreadCount ? (
            <Button variant="secondary" leftIcon={CheckCheck} onClick={markAll}>
              Mark all as read
            </Button>
          ) : null
        }
      />
      <Tabs
        className="mb-4"
        value={view}
        onChange={(next) => {
          setView(next);
          setPage(1);
        }}
        tabs={[
          { value: 'all', label: 'All' },
          { value: 'unread', label: 'Unread', count: data?.unreadCount },
        ]}
      />
      <Card className="overflow-hidden">
        {error ? (
          <ErrorState compact onRetry={reload} />
        ) : loading ? (
          <div className="space-y-4 p-6">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-14 w-full" />
            ))}
          </div>
        ) : data.items.length ? (
          <ul className="divide-y divide-slate-100">
            {data.items.map((notification) => (
              <li key={notification.id}>
                <NotificationItem notification={notification} onOpen={open} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            compact
            icon={BellOff}
            title={view === 'unread' ? 'No unread notifications' : 'No notifications yet'}
            description="You'll be notified here when something happens with your complaints."
          />
        )}
      </Card>
      {data?.meta && <Pagination className="mt-4" page={page} pageSize={PAGE_SIZE} total={data.meta.total} onPageChange={setPage} />}
    </>
  );
}
