import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { del, get, patch, post, timeAgo } from '../api';
import { Badge, Card, Field, Modal, PageHeader, Spinner, Toggle, useToast } from '../components/ui';

export default function Skills() {
  const [skills, setSkills] = useState<any[] | null>(null);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', instructions: '', permissions: '' });
  const [q, setQ] = useState('');
  const toast = useToast();

  const load = async () => setSkills(await get('/api/skills'));
  useEffect(() => {
    load();
  }, []);

  if (!skills) return <Spinner />;

  const create = async () => {
    try {
      await post('/api/skills', { ...form, permissions: form.permissions ? form.permissions.split(',').map((s) => s.trim()) : [] });
      toast('Skill created', 'ok');
      setModal(false);
      setForm({ name: '', description: '', instructions: '', permissions: '' });
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const visible = skills.filter((s) => !q || s.name.includes(q.toLowerCase()) || s.description.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <PageHeader
        title="Skills"
        subtitle="Skills are instruction packs you can assign to agents from the agent page"
        actions={
          <>
            <input className="input" style={{ width: 200 }} placeholder="Search skills…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn btn-primary" onClick={() => setModal(true)}>
              <Plus size={14} /> New skill
            </button>
          </>
        }
      />
      <div className="grid-cards">
        {visible.map((s) => (
          <Card key={s.id}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="card-title">{s.name}</div>
                <div className="muted text-[12px]">v{s.version} · {s.source}</div>
              </div>
              <Badge tone={s.enabled ? 'ok' : 'default'}>{s.enabled ? 'enabled' : 'disabled'}</Badge>
            </div>
            <p className="muted text-[12.5px] mt-2">{s.description}</p>
            <div className="flex gap-1 mt-2 flex-wrap">
              {s.permissions.map((p: string) => (
                <Badge key={p}>{p}</Badge>
              ))}
              {s.runtimes.map((r: string) => (
                <Badge key={r}>runtime: {r}</Badge>
              ))}
            </div>
            <div className="muted text-[11.5px] mt-2">Updated {timeAgo(s.createdAt)}</div>
            <div className="flex items-center justify-between mt-3">
              <Toggle
                checked={s.enabled}
                onChange={async (v) => {
                  await patch(`/api/skills/${s.id}`, { enabled: v });
                  load();
                }}
              />
              <button
                className="btn btn-sm btn-danger"
                onClick={async () => {
                  if (!confirm(`Delete skill "${s.name}"?`)) return;
                  await del(`/api/skills/${s.id}`);
                  load();
                }}
              >
                <Trash2 size={13} /> Delete
              </button>
            </div>
          </Card>
        ))}
      </div>

      {modal && (
        <Modal
          title="New skill"
          onClose={() => setModal(false)}
          footer={
            <>
              <button className="btn" onClick={() => setModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={create} disabled={!form.name.trim() || !form.instructions.trim()}>Create skill</button>
            </>
          }
        >
          <Field label="Name" hint="Lowercase, no spaces (e.g. release-notes)">
            <input className="input" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Description">
            <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Instructions" hint="Appended to the agent's system prompt when the skill is assigned">
            <textarea className="textarea" value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
          </Field>
          <Field label="Permissions" hint="Comma separated, e.g. knowledge.read, projects.read">
            <input className="input" value={form.permissions} onChange={(e) => setForm({ ...form, permissions: e.target.value })} />
          </Field>
        </Modal>
      )}
    </>
  );
}
