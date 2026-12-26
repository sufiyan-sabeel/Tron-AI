import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { del, get, patch, post } from '../api';
import { Badge, Card, Field, Modal, PageHeader, Spinner, Toggle, useToast } from '../components/ui';

export default function Agents() {
  const [agents, setAgents] = useState<any[] | null>(null);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', systemPrompt: '' });
  const toast = useToast();
  const navigate = useNavigate();

  const load = async () => setAgents(await get('/api/agents'));
  useEffect(() => {
    load();
  }, []);

  if (!agents) return <Spinner />;

  const create = async () => {
    try {
      const res = await post('/api/agents', form);
      toast('Agent created', 'ok');
      setModal(false);
      navigate(`/agents/${res.id}`);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <>
      <PageHeader
        title="Agents"
        subtitle="Each agent has its own prompt, model, skills, tools and permissions. They run on the real Pi agent runtime."
        actions={
          <button className="btn btn-primary" onClick={() => setModal(true)}>
            <Plus size={14} /> New agent
          </button>
        }
      />
      <div className="grid-cards">
        {agents.map((a) => (
          <Card key={a.id}>
            <div className="flex items-start justify-between gap-2">
              <Link to={`/agents/${a.id}`} className="no-underline">
                <div className="card-title">{a.name}</div>
              </Link>
              <Badge tone={a.enabled ? 'ok' : 'default'}>{a.enabled ? 'enabled' : 'disabled'}</Badge>
            </div>
            <p className="muted text-[12.5px] mt-1" style={{ minHeight: 34 }}>
              {a.description || 'No description'}
            </p>
            <div className="muted text-[12px] mt-1">
              {a.model ? `${a.provider}/${a.model}` : 'uses default model'} · {a.runCount} runs
            </div>
            <div className="flex items-center justify-between mt-3">
              <Toggle
                checked={a.enabled}
                onChange={async (v) => {
                  await patch(`/api/agents/${a.id}`, { enabled: v });
                  load();
                }}
              />
              <div className="flex gap-1">
                <button
                  className="btn btn-sm btn-icon"
                  title="Duplicate"
                  onClick={async () => {
                    await post(`/api/agents/${a.id}/duplicate`);
                    load();
                  }}
                >
                  <Copy size={13} />
                </button>
                <button
                  className="btn btn-sm btn-icon btn-danger"
                  title="Delete"
                  onClick={async () => {
                    if (!confirm(`Delete agent "${a.name}"?`)) return;
                    await del(`/api/agents/${a.id}`);
                    load();
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {modal && (
        <Modal
          title="New agent"
          onClose={() => setModal(false)}
          footer={
            <>
              <button className="btn" onClick={() => setModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={create} disabled={!form.name.trim()}>Create agent</button>
            </>
          }
        >
          <Field label="Name">
            <input className="input" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Description">
            <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="System instructions">
            <textarea className="textarea" value={form.systemPrompt} onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })} />
          </Field>
        </Modal>
      )}
    </>
  );
}
