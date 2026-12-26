import { useEffect, useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { del, get, patch, post, timeAgo } from '../api';
import { Badge, Card, EmptyState, Field, Modal, PageHeader, Spinner, useToast } from '../components/ui';

const CATEGORY_LABELS: Record<string, string> = {
  personal_preferences: 'Personal preferences',
  projects: 'Projects',
  technical_context: 'Technical context',
  instructions: 'Instructions',
  saved_knowledge: 'Saved knowledge',
};

export default function Memory() {
  const [data, setData] = useState<any>(null);
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', content: '', category: 'saved_knowledge' });
  const toast = useToast();

  const load = async () => {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (q) params.set('q', q);
    setData(await get(`/api/memory?${params}`));
  };

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [category, q]);

  if (!data) return <Spinner />;

  const create = async () => {
    try {
      await post('/api/memory', form);
      toast('Memory saved', 'ok');
      setModal(false);
      setForm({ title: '', description: '', content: '', category: 'saved_knowledge' });
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <>
      <PageHeader
        title="Memory"
        subtitle="What TRON AI remembers about you. You can see, edit and delete everything."
        actions={
          <>
            <select className="select" style={{ width: 190 }} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {data.categories.map((c: string) => (
                <option key={c} value={c}>{CATEGORY_LABELS[c] ?? c}</option>
              ))}
            </select>
            <input className="input" style={{ width: 180 }} placeholder="Search memories" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn btn-primary" onClick={() => setModal(true)}>
              <Plus size={14} /> Add memory
            </button>
          </>
        }
      />

      <div className="flex gap-2 mb-4 flex-wrap">
        <Badge>{data.stats.total} memories</Badge>
        <Badge tone="ok">{data.stats.enabled} enabled</Badge>
        {Object.entries(data.stats.byCategory).map(([c, n]) => (
          <Badge key={c}>
            {CATEGORY_LABELS[c] ?? c}: {n as number}
          </Badge>
        ))}
      </div>

      {data.memories.length === 0 ? (
        <EmptyState title="No memories yet" hint="Add a fact you want TRON AI to remember. Secrets are never accepted." />
      ) : (
        <div className="grid-cards">
          {data.memories.map((m: any) => (
            <Card key={m.id}>
              <div className="flex items-start justify-between gap-2">
                <div className="card-title">{m.title}</div>
                <Badge tone={m.enabled ? 'ok' : 'default'}>{m.enabled ? 'enabled' : 'disabled'}</Badge>
              </div>
              <div className="muted text-[12px] mt-1">{CATEGORY_LABELS[m.category] ?? m.category}</div>
              {(m.content || m.description) && <p className="text-[13px] mt-2">{m.content || m.description}</p>}
              <div className="muted text-[11.5px] mt-2">
                Updated {timeAgo(m.updatedAt)} · source: {m.source ?? 'manual'}
              </div>
              <div className="flex gap-1.5 mt-3">
                <button
                  className="btn btn-sm"
                  onClick={async () => {
                    await patch(`/api/memory/${m.id}`, { enabled: !m.enabled });
                    load();
                  }}
                >
                  {m.enabled ? 'Disable' : 'Enable'}
                </button>
                <button
                  className="btn btn-sm btn-danger"
                  onClick={async () => {
                    if (!confirm('Delete this memory?')) return;
                    await del(`/api/memory/${m.id}`);
                    load();
                  }}
                >
                  <Trash2 size={13} /> Delete
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <div className="mt-4">
        <a className="btn btn-sm" href="/api/memory/export" target="_blank" rel="noreferrer">
          <Download size={13} /> Export memories (JSON)
        </a>
      </div>

      {modal && (
        <Modal
          title="Add a memory"
          onClose={() => setModal(false)}
          footer={
            <>
              <button className="btn" onClick={() => setModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={create} disabled={!form.title.trim()}>Save</button>
            </>
          }
        >
          <Field label="Title">
            <input className="input" autoFocus value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <Field label="Category">
            <select className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {data.categories.map((c: string) => (
                <option key={c} value={c}>{CATEGORY_LABELS[c] ?? c}</option>
              ))}
            </select>
          </Field>
          <Field label="Content" hint="API keys, passwords and tokens are rejected automatically.">
            <textarea className="textarea" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} />
          </Field>
        </Modal>
      )}
    </>
  );
}
