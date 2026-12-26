import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, Pin, Search, Trash2 } from 'lucide-react';
import { del, get, patch, timeAgo } from '../api';
import { Badge, EmptyState, PageHeader, Spinner, useToast } from '../components/ui';

export default function Conversations() {
  const [items, setItems] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const load = async () => {
    setLoading(true);
    try {
      setItems(await get(`/api/conversations${q ? `?q=${encodeURIComponent(q)}` : ''}`));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [q]);

  const toggle = async (c: any, field: 'pinned' | 'archived') => {
    await patch(`/api/conversations/${c.id}`, { [field]: !c[field] });
    load();
  };

  const remove = async (c: any) => {
    if (!confirm(`Delete "${c.title}"?`)) return;
    await del(`/api/conversations/${c.id}`);
    toast('Conversation deleted', 'ok');
    load();
  };

  return (
    <>
      <PageHeader
        title="Conversations"
        subtitle="Every chat is stored locally on your server"
        actions={
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 muted" />
            <input className="input" style={{ paddingLeft: 30, width: 240 }} placeholder="Search conversations" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        }
      />
      {loading ? (
        <Spinner />
      ) : items.length === 0 ? (
        <EmptyState title="No conversations yet" hint="Start a chat and it will appear here." action={<Link className="btn btn-primary" to="/chat">New chat</Link>} />
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Model</th>
                  <th>Messages</th>
                  <th>Updated</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link to={`/chat/${c.id}`} className="no-underline font-medium">
                        {c.title}
                      </Link>
                      <div className="flex gap-1 mt-1">
                        {c.pinned && <Badge tone="accent">pinned</Badge>}
                        {c.archived && <Badge>archived</Badge>}
                      </div>
                    </td>
                    <td className="muted">{c.model ? `${c.provider}/${c.model}` : '—'}</td>
                    <td className="muted">{c.messageCount}</td>
                    <td className="muted">{timeAgo(c.updatedAt)}</td>
                    <td>
                      <div className="flex gap-1 justify-end">
                        <button className="btn btn-sm btn-icon" title="Pin" onClick={() => toggle(c, 'pinned')}>
                          <Pin size={13} />
                        </button>
                        <button className="btn btn-sm btn-icon" title="Archive" onClick={() => toggle(c, 'archived')}>
                          <Archive size={13} />
                        </button>
                        <button className="btn btn-sm btn-icon btn-danger" title="Delete" onClick={() => remove(c)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
