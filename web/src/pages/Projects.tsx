import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { get, post, timeAgo } from '../api';
import { Badge, Card, EmptyState, Field, Modal, PageHeader, Spinner, Tabs, useToast } from '../components/ui';

export default function Projects() {
  const [projects, setProjects] = useState<any[] | null>(null);
  const [tab, setTab] = useState('all');
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', repoFullName: '' });
  const toast = useToast();
  const navigate = useNavigate();

  const load = async () => setProjects(await get('/api/projects'));
  useEffect(() => {
    load();
  }, []);

  if (!projects) return <Spinner />;

  const create = async () => {
    try {
      const res = await post('/api/projects', form);
      toast('Project created', 'ok');
      setModal(false);
      navigate(`/projects/${res.id}`);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const filtered = projects.filter((p) => tab === 'all' || p.status === tab);

  return (
    <>
      <PageHeader
        title="Projects"
        subtitle="Track tasks, milestones, files, conversations, agents and a linked GitHub repository"
        actions={
          <button className="btn btn-primary" onClick={() => setModal(true)}>
            <Plus size={14} /> New project
          </button>
        }
      />
      <Tabs
        tabs={[
          { id: 'all', label: `All projects (${projects.length})` },
          { id: 'active', label: `Active (${projects.filter((p) => p.status === 'active').length})` },
          { id: 'archived', label: `Archived (${projects.filter((p) => p.status === 'archived').length})` },
        ]}
        active={tab}
        onChange={setTab}
      />

      {filtered.length === 0 ? (
        <EmptyState title="No projects here" hint="Create a project to group tasks, agents and conversations." />
      ) : (
        <div className="grid-cards">
          {filtered.map((p) => (
            <Card key={p.id}>
              <div className="flex items-start justify-between gap-2">
                <Link to={`/projects/${p.id}`} className="no-underline">
                  <div className="card-title">{p.name}</div>
                </Link>
                <Badge tone={p.status === 'active' ? 'ok' : 'default'}>{p.status}</Badge>
              </div>
              <p className="muted text-[12.5px] mt-1">{p.description || 'No description'}</p>
              <div className="mt-3" style={{ height: 6, background: 'var(--surface-2)', borderRadius: 99, overflow: 'hidden' }}>
                <div style={{ width: `${p.progress}%`, height: '100%', background: 'var(--accent)' }} />
              </div>
              <div className="muted text-[12px] mt-1.5">
                {p.progress}% · {p.taskCounts.done}/{p.taskCounts.total} tasks done
              </div>
              {p.repoFullName && <div className="muted text-[12px] mt-1">GitHub: {p.repoFullName}</div>}
              <div className="muted text-[11.5px] mt-1">Updated {timeAgo(p.updatedAt)}</div>
            </Card>
          ))}
        </div>
      )}

      {modal && (
        <Modal
          title="New project"
          onClose={() => setModal(false)}
          footer={
            <>
              <button className="btn" onClick={() => setModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={create} disabled={!form.name.trim()}>Create project</button>
            </>
          }
        >
          <Field label="Name">
            <input className="input" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Description">
            <textarea className="textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="GitHub repository (optional)" hint="owner/repo — must be one of your connected GitHub repositories">
            <input className="input" value={form.repoFullName} onChange={(e) => setForm({ ...form, repoFullName: e.target.value })} placeholder="sufiyan-sabeel/tron-ai" />
          </Field>
        </Modal>
      )}
    </>
  );
}
