import { useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { get, post, timeAgo, fmtDate } from '../api';
import { Badge, EmptyState, PageHeader, Spinner, useToast } from '../components/ui';

interface Notification {
  id: number;
  title: string;
  body: string;
  level: 'info' | 'warning' | 'error';
  read: boolean;
  createdAt: string;
}

export default function Notifications() {
  const [items, setItems] = useState<Notification[] | null>(null);
  const toast = useToast();

  const load = async () => setItems(await get('/api/notifications'));
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  if (!items) return <Spinner />;
  const unread = items.filter((n) => !n.read).length;

  const markRead = async (n: Notification) => {
    if (n.read) return;
    await post(`/api/notifications/${n.id}/read`);
    load();
  };

  const markAll = async () => {
    await post('/api/notifications/read-all');
    toast('All notifications marked as read', 'ok');
    load();
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Written by the backend when scheduled tasks run, fail, or need confirmation"
        actions={
          <button className="btn" onClick={markAll} disabled={unread === 0}>
            <CheckCheck size={14} /> Mark all read
          </button>
        }
      />
      <div className="flex gap-2 mb-4">
        <Badge tone={unread ? 'accent' : 'default'}>{unread} unread</Badge>
        <Badge>{items.length} total</Badge>
      </div>

      {items.length === 0 ? (
        <EmptyState title="No notifications yet" hint="Scheduled task results and errors will show up here." />
      ) : (
        <div className="flex flex-col gap-2">
          {items.map((n) => (
            <div
              key={n.id}
              className="card card-pad"
              style={{ opacity: n.read ? 0.62 : 1, borderColor: n.read ? 'var(--border)' : n.level === 'error' ? 'var(--accent)' : 'var(--champagne)' }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Bell size={14} className="muted" />
                    <span className="card-title">{n.title}</span>
                    <Badge tone={n.level === 'error' ? 'accent' : n.level === 'warning' ? 'warn' : 'default'}>{n.level}</Badge>
                    {!n.read && <Badge tone="accent">new</Badge>}
                  </div>
                  {n.body && <p className="text-[13px] mt-1" style={{ whiteSpace: 'pre-wrap' }}>{n.body}</p>}
                  <div className="muted text-[11.5px] mt-1" title={fmtDate(n.createdAt)}>
                    {timeAgo(n.createdAt)}
                  </div>
                </div>
                {!n.read && (
                  <button className="btn btn-sm flex-none" onClick={() => markRead(n)}>
                    Mark read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
