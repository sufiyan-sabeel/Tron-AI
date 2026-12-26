import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { del, get, patch, post, timeAgo } from '../api';
import { Badge, Card, Field, PageHeader, Spinner, Tabs, useToast } from '../components/ui';

export default function ProjectDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState<any>(null);
  const [tab, setTab] = useState('overview');
  const [allAgents, setAllAgents] = useState<any[]>([]);
  const [allConversations, setAllConversations] = useState<any[]>([]);
  const [gh, setGh] = useState<any>(null);
  const [ghError, setGhError] = useState('');
  const [newTask, setNewTask] = useState('');
  const [newMilestone, setNewMilestone] = useState({ title: '', dueDate: '' });
  const [newFile, setNewFile] = useState({ name: '', url: '' });
  const [edit, setEdit] = useState<any>(null);

  const load = async () => {
    const res = await get(`/api/projects/${id}`);
    setData(res);
    setEdit((e: any) => e ?? { name: res.project.name, description: res.project.description, repoFullName: res.project.repoFullName ?? '', dueDate: res.project.dueDate ?? '' });
  };

  useEffect(() => {
    load();
    get('/api/agents/summary').then(setAllAgents);
    get('/api/conversations').then(setAllConversations);
  }, [id]);

  const loadGithub = async () => {
    if (!data?.project.repoFullName) return;
    setGhError('');
    try {
      const [owner, name] = data.project.repoFullName.split('/');
      const [repo, commits, issues, pulls] = await Promise.all([
        get(`/api/github/repos/${owner}/${name}`),
        get(`/api/github/repos/${owner}/${name}/commits`),
        get(`/api/github/repos/${owner}/${name}/issues`),
        get(`/api/github/repos/${owner}/${name}/pulls`),
      ]);
      setGh({ repo: repo.repo, commits: commits.commits, issues: issues.issues, pulls: pulls.pulls });
    } catch (err: any) {
      setGhError(err.message);
    }
  };

  if (!data) return <Spinner />;
  const p = data.project;

  const saveSettings = async () => {
    await patch(`/api/projects/${id}`, edit);
    toast('Project updated', 'ok');
    load();
  };

  return (
    <>
      <PageHeader
        title={p.name}
        subtitle={p.description || 'Project workspace'}
        actions={
          <>
            <Badge tone={p.status === 'active' ? 'ok' : 'default'}>{p.status}</Badge>
            <button
              className="btn"
              onClick={async () => {
                await patch(`/api/projects/${id}`, { status: p.status === 'active' ? 'archived' : 'active' });
                load();
              }}
            >
              <Archive size={14} /> {p.status === 'active' ? 'Archive' : 'Restore'}
            </button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                if (!confirm(`Delete project "${p.name}" and all its tasks?`)) return;
                await del(`/api/projects/${id}`);
                navigate('/projects');
              }}
            >
              <Trash2 size={14} /> Delete
            </button>
          </>
        }
      />

      <Tabs
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'dashboard', label: 'Project dashboard' },
          { id: 'tasks', label: `Tasks (${data.tasks.length})` },
          { id: 'milestones', label: `Milestones (${data.milestones.length})` },
          { id: 'files', label: `Files (${data.files.length})` },
          { id: 'conversations', label: `Conversations (${data.conversations.length})` },
          { id: 'agents', label: `Agents (${data.agents.length})` },
          { id: 'github', label: 'GitHub' },
          { id: 'settings', label: 'Settings' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'overview' && (
        <div className="grid-cards">
          <Card>
            <div className="card-title mb-2">Progress</div>
            <div className="text-[26px] font-semibold">{p.progress}%</div>
            <div className="muted text-[13px]">
              {p.taskCounts.done} done · {p.taskCounts.inProgress} in progress · {p.taskCounts.todo} to do
            </div>
          </Card>
          <Card>
            <div className="card-title mb-2">Details</div>
            <div className="text-[13px] flex flex-col gap-1">
              <div><span className="muted">Created: </span>{timeAgo(p.createdAt)}</div>
              <div><span className="muted">Updated: </span>{timeAgo(p.updatedAt)}</div>
              <div><span className="muted">Due: </span>{p.dueDate ?? 'not set'}</div>
              <div><span className="muted">GitHub: </span>{p.repoFullName ?? 'not linked'}</div>
            </div>
          </Card>
          <Card>
            <div className="card-title mb-2">Quick actions</div>
            <div className="flex gap-2 flex-wrap">
              <Link className="btn btn-sm" to="/chat">Start a conversation</Link>
              <button className="btn btn-sm" onClick={() => setTab('tasks')}>Add a task</button>
              <button className="btn btn-sm" onClick={() => setTab('github')}>View repository</button>
            </div>
          </Card>
        </div>
      )}

      {tab === 'dashboard' && (
        <ProjectDashboard data={data} />
      )}

      {tab === 'tasks' && (
        <>
          <Card className="mb-3">
            <div className="flex gap-2">
              <input
                className="input"
                placeholder="Add a task and press Enter…"
                value={newTask}
                onChange={(e) => setNewTask(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter' && newTask.trim()) {
                    await post(`/api/projects/${id}/tasks`, { title: newTask.trim() });
                    setNewTask('');
                    load();
                  }
                }}
              />
              <button
                className="btn btn-primary"
                disabled={!newTask.trim()}
                onClick={async () => {
                  await post(`/api/projects/${id}/tasks`, { title: newTask.trim() });
                  setNewTask('');
                  load();
                }}
              >
                <Plus size={14} /> Add
              </button>
            </div>
          </Card>
          <div className="flex flex-col gap-2">
            {data.tasks.length === 0 && <div className="empty">No tasks yet.</div>}
            {data.tasks.map((t: any) => (
              <Card key={t.id}>
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="text-[13.5px]" style={{ textDecoration: t.status === 'done' ? 'line-through' : 'none', opacity: t.status === 'done' ? 0.6 : 1 }}>
                      {t.title}
                    </div>
                    {t.description && <div className="muted text-[12.5px] mt-0.5">{t.description}</div>}
                    <div className="muted text-[11.5px] mt-1">
                      {t.dueDate ? `due ${t.dueDate} · ` : ''}created {timeAgo(t.createdAt)}
                    </div>
                  </div>
                  <div className="flex gap-2 items-center">
                    <select
                      className="select"
                      style={{ width: 'auto' }}
                      value={t.status}
                      onChange={async (e) => {
                        await patch(`/api/projects/${id}/tasks/${t.id}`, { status: e.target.value });
                        load();
                      }}
                    >
                      <option value="todo">To do</option>
                      <option value="in_progress">In progress</option>
                      <option value="done">Done</option>
                    </select>
                    <select
                      className="select"
                      style={{ width: 'auto' }}
                      value={t.priority}
                      onChange={async (e) => {
                        await patch(`/api/projects/${id}/tasks/${t.id}`, { priority: e.target.value });
                        load();
                      }}
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                    <button
                      className="btn btn-sm btn-icon btn-danger"
                      onClick={async () => {
                        await del(`/api/projects/${id}/tasks/${t.id}`);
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
        </>
      )}

      {tab === 'milestones' && (
        <>
          <Card className="mb-3">
            <div className="flex gap-2 flex-wrap">
              <input className="input flex-1" style={{ minWidth: 200 }} placeholder="Milestone title" value={newMilestone.title} onChange={(e) => setNewMilestone({ ...newMilestone, title: e.target.value })} />
              <input className="input" style={{ width: 170 }} type="date" value={newMilestone.dueDate} onChange={(e) => setNewMilestone({ ...newMilestone, dueDate: e.target.value })} />
              <button
                className="btn btn-primary"
                disabled={!newMilestone.title.trim()}
                onClick={async () => {
                  await post(`/api/projects/${id}/milestones`, { title: newMilestone.title, dueDate: newMilestone.dueDate || null });
                  setNewMilestone({ title: '', dueDate: '' });
                  load();
                }}
              >
                <Plus size={14} /> Add milestone
              </button>
            </div>
          </Card>
          <div className="grid-cards">
            {data.milestones.length === 0 && <div className="empty">No milestones yet.</div>}
            {data.milestones.map((m: any) => (
              <Card key={m.id}>
                <div className="flex items-start justify-between gap-2">
                  <div className="card-title">{m.title}</div>
                  <Badge tone={m.status === 'done' ? 'ok' : 'default'}>{m.status}</Badge>
                </div>
                <div className="muted text-[12px] mt-1">Due: {m.dueDate ?? 'not set'}</div>
                <div className="flex gap-2 mt-3">
                  <button
                    className="btn btn-sm"
                    onClick={async () => {
                      await patch(`/api/projects/${id}/milestones/${m.id}`, { status: m.status === 'done' ? 'open' : 'done' });
                      load();
                    }}
                  >
                    Mark {m.status === 'done' ? 'open' : 'done'}
                  </button>
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      await del(`/api/projects/${id}/milestones/${m.id}`);
                      load();
                    }}
                  >
                    Delete
                  </button>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      {tab === 'files' && (
        <>
          <Card className="mb-3">
            <div className="flex gap-2 flex-wrap">
              <input className="input flex-1" style={{ minWidth: 180 }} placeholder="File name or title" value={newFile.name} onChange={(e) => setNewFile({ ...newFile, name: e.target.value })} />
              <input className="input flex-1" style={{ minWidth: 200 }} placeholder="Link (https://…)" value={newFile.url} onChange={(e) => setNewFile({ ...newFile, url: e.target.value })} />
              <button
                className="btn btn-primary"
                disabled={!newFile.name.trim()}
                onClick={async () => {
                  await post(`/api/projects/${id}/files`, { name: newFile.name, url: newFile.url || null });
                  setNewFile({ name: '', url: '' });
                  load();
                }}
              >
                <Plus size={14} /> Add reference
              </button>
            </div>
            <div className="muted text-[11.5px] mt-2">Project files are links to documents, specs or assets. To make a document searchable by agents, add it to the Knowledge Base.</div>
          </Card>
          {data.files.length === 0 ? (
            <div className="empty">No files yet.</div>
          ) : (
            <Card pad={false}>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Name</th><th>Link</th><th>Added</th><th /></tr></thead>
                  <tbody>
                    {data.files.map((f: any) => (
                      <tr key={f.id}>
                        <td>{f.name}</td>
                        <td className="muted">{f.url ? <a href={f.url} target="_blank" rel="noreferrer">{f.url}</a> : '—'}</td>
                        <td className="muted">{timeAgo(f.createdAt)}</td>
                        <td>
                          <button className="btn btn-sm btn-icon btn-danger" onClick={async () => { await del(`/api/projects/${id}/files/${f.id}`); load(); }}>
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}

      {tab === 'conversations' && (
        <>
          <Card className="mb-3">
            <Field label="Link an existing conversation">
              <select
                className="select"
                defaultValue=""
                onChange={async (e) => {
                  if (!e.target.value) return;
                  await post(`/api/projects/${id}/conversations`, { conversationId: Number(e.target.value) });
                  load();
                }}
              >
                <option value="">Choose a conversation…</option>
                {allConversations
                  .filter((c) => c.projectId !== Number(id))
                  .map((c) => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
              </select>
            </Field>
          </Card>
          {data.conversations.length === 0 ? (
            <div className="empty">No conversations linked to this project.</div>
          ) : (
            data.conversations.map((c: any) => (
              <Card key={c.id} className="mb-2">
                <div className="flex items-center justify-between gap-2">
                  <Link to={`/chat/${c.id}`} className="no-underline font-medium">{c.title}</Link>
                  <div className="flex gap-2 items-center">
                    <span className="muted text-[12px]">{timeAgo(c.updated_at)}</span>
                    <button
                      className="btn btn-sm btn-icon btn-danger"
                      onClick={async () => {
                        await del(`/api/projects/${id}/conversations/${c.id}`);
                        load();
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </Card>
            ))
          )}
        </>
      )}

      {tab === 'agents' && (
        <>
          <Card className="mb-3">
            <Field label="Assign an agent to this project">
              <select
                className="select"
                defaultValue=""
                onChange={async (e) => {
                  if (!e.target.value) return;
                  await post(`/api/projects/${id}/agents`, { agentId: Number(e.target.value) });
                  load();
                }}
              >
                <option value="">Choose an agent…</option>
                {allAgents.filter((a) => !data.agents.some((x: any) => x.id === a.id)).map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </Field>
          </Card>
          <div className="grid-cards">
            {data.agents.length === 0 && <div className="empty">No agents assigned.</div>}
            {data.agents.map((a: any) => (
              <Card key={a.id}>
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/agents/${a.id}`} className="no-underline card-title">{a.name}</Link>
                  <button
                    className="btn btn-sm btn-icon btn-danger"
                    onClick={async () => {
                      await del(`/api/projects/${id}/agents/${a.id}`);
                      load();
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <p className="muted text-[12.5px] mt-1">{a.description}</p>
              </Card>
            ))}
          </div>
        </>
      )}

      {tab === 'github' && (
        <>
          {!p.repoFullName ? (
            <div className="empty">No GitHub repository linked. Set it in the Settings tab.</div>
          ) : (
            <>
              <div className="flex items-center gap-2 mb-3 flex-wrap">
                <Badge tone="accent">{p.repoFullName}</Badge>
                <button className="btn btn-sm" onClick={loadGithub}>
                  <RefreshCw size={13} /> Load repository data
                </button>
                <a className="btn btn-sm btn-ghost" href="/github">Open GitHub page</a>
              </div>
              {ghError && <div style={{ color: 'var(--accent)' }} className="text-[13px] mb-3">{ghError}</div>}
              {gh && (
                <div className="grid-cards">
                  <Card>
                    <div className="card-title mb-1">{gh.repo.name}</div>
                    <div className="muted text-[12.5px]">{gh.repo.description}</div>
                    <div className="muted text-[12px] mt-2">★ {gh.repo.stars} · {gh.repo.openIssues} open issues · {gh.repo.language}</div>
                  </Card>
                  <Card>
                    <div className="card-title mb-2">Recent commits</div>
                    {gh.commits.slice(0, 6).map((c: any) => (
                      <div key={c.sha} className="text-[12.5px] mb-1">
                        <span className="mono muted">{c.sha}</span> {c.message}
                      </div>
                    ))}
                  </Card>
                  <Card>
                    <div className="card-title mb-2">Issues & pull requests</div>
                    <div className="text-[13px]">{gh.issues.length} issues · {gh.pulls.length} pull requests</div>
                    {gh.issues.slice(0, 4).map((i: any) => (
                      <div key={i.number} className="text-[12.5px] mt-1">
                        <span className="muted">#{i.number}</span> {i.title}
                      </div>
                    ))}
                  </Card>
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === 'settings' && edit && (
        <Card style={{ maxWidth: 620 }}>
          <Field label="Name">
            <input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          </Field>
          <Field label="Description">
            <textarea className="textarea" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
          </Field>
          <Field label="Linked GitHub repository" hint="owner/repo">
            <input className="input" value={edit.repoFullName ?? ''} onChange={(e) => setEdit({ ...edit, repoFullName: e.target.value })} />
          </Field>
          <Field label="Due date">
            <input className="input" type="date" value={edit.dueDate ?? ''} onChange={(e) => setEdit({ ...edit, dueDate: e.target.value })} />
          </Field>
          <button className="btn btn-primary" onClick={saveSettings}>Save changes</button>
        </Card>
      )}
    </>
  );
}

function ProjectDashboard({ data }: { data: any }) {
  const p = data.project;
  const tasks: any[] = data.tasks;
  const byStatus = [
    { key: 'todo', label: 'To do', color: 'var(--text-2)' },
    { key: 'in_progress', label: 'In progress', color: 'var(--champagne)' },
    { key: 'done', label: 'Done', color: 'var(--ok)' },
  ];
  const byPriority = ['high', 'medium', 'low'].map((pr) => ({ pr, n: tasks.filter((t) => t.priority === pr).length }));
  const milestonesDone = data.milestones.filter((m: any) => m.status === 'done').length;
  const overdue = tasks.filter((t) => t.dueDate && t.status !== 'done' && new Date(t.dueDate) < new Date()).length;
  const upcoming = tasks
    .filter((t) => t.status !== 'done' && t.dueDate)
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))
    .slice(0, 5);
  const maxStatus = Math.max(1, ...byStatus.map((s) => p.taskCounts[s.key === 'in_progress' ? 'inProgress' : s.key] ?? 0));
  const total = Math.max(1, tasks.length);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid-cards">
        <Card>
          <div className="muted text-[12px]">Overall progress</div>
          <div className="flex items-center gap-4 mt-2">
            <div
              style={{
                width: 76,
                height: 76,
                borderRadius: '50%',
                background: `conic-gradient(var(--accent) ${p.progress * 3.6}deg, var(--surface-2) 0deg)`,
                display: 'grid',
                placeItems: 'center',
                flex: 'none',
              }}
            >
              <div style={{ width: 58, height: 58, borderRadius: '50%', background: 'var(--surface)', display: 'grid', placeItems: 'center', fontWeight: 600 }}>
                {p.progress}%
              </div>
            </div>
            <div className="text-[13px] muted">
              {p.taskCounts.done} of {p.taskCounts.total} tasks complete
              <br />
              {milestonesDone} of {data.milestones.length} milestones reached
            </div>
          </div>
        </Card>

        <Card>
          <div className="muted text-[12px] mb-2">Tasks by status</div>
          {byStatus.map((s) => {
            const n = s.key === 'in_progress' ? p.taskCounts.inProgress : p.taskCounts[s.key as 'todo' | 'done'];
            return (
              <div key={s.key} className="mb-2">
                <div className="flex justify-between text-[12.5px]">
                  <span>{s.label}</span>
                  <span className="muted">{n}</span>
                </div>
                <div style={{ height: 8, background: 'var(--surface-2)', borderRadius: 99, overflow: 'hidden' }}>
                  <div style={{ width: `${(n / maxStatus) * 100}%`, height: '100%', background: s.color }} />
                </div>
              </div>
            );
          })}
        </Card>

        <Card>
          <div className="muted text-[12px] mb-2">Priority mix</div>
          {byPriority.map((row) => (
            <div key={row.pr} className="mb-2">
              <div className="flex justify-between text-[12.5px]">
                <span style={{ textTransform: 'capitalize' }}>{row.pr}</span>
                <span className="muted">{row.n}</span>
              </div>
              <div style={{ height: 8, background: 'var(--surface-2)', borderRadius: 99, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${(row.n / total) * 100}%`,
                    height: '100%',
                    background: row.pr === 'high' ? 'var(--accent)' : row.pr === 'medium' ? 'var(--champagne)' : 'var(--text-2)',
                  }}
                />
              </div>
            </div>
          ))}
        </Card>

        <Card>
          <div className="muted text-[12px] mb-2">Signals</div>
          <div className="flex flex-col gap-1.5 text-[13px]">
            <div className="flex justify-between"><span className="muted">Overdue tasks</span><Badge tone={overdue ? 'accent' : 'default'}>{overdue}</Badge></div>
            <div className="flex justify-between"><span className="muted">Agents assigned</span><span>{data.agents.length}</span></div>
            <div className="flex justify-between"><span className="muted">Conversations linked</span><span>{data.conversations.length}</span></div>
            <div className="flex justify-between"><span className="muted">GitHub repository</span><span>{p.repoFullName ?? 'not linked'}</span></div>
          </div>
        </Card>
      </div>

      <Card>
        <div className="card-title mb-2">Upcoming deadlines</div>
        {upcoming.length === 0 ? (
          <div className="muted text-[13px]">No dated tasks are open.</div>
        ) : (
          upcoming.map((t) => (
            <div key={t.id} className="flex justify-between text-[13px] py-1 border-b" style={{ borderColor: 'var(--border)' }}>
              <span>{t.title}</span>
              <span className="muted">{t.dueDate}</span>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
