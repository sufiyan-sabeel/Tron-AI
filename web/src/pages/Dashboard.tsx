import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Eye, EyeOff, RefreshCw, Settings2 } from 'lucide-react';
import { get, put, timeAgo, fmtNumber } from '../api';
import { Badge, Card, PageHeader, Spinner, useToast } from '../components/ui';

const PANEL_TITLES: Record<string, string> = {
  aiActivity: 'AI activity',
  connectedProviders: 'Connected providers',
  availableModels: 'Available models',
  activeAgents: 'Active agents',
  scheduledTasks: 'Scheduled tasks',
  memory: 'Memory statistics',
  mcpConnections: 'MCP connections',
  pluginStatus: 'Plugin status',
  githubActivity: 'GitHub activity',
  projectsOverview: 'Projects overview',
  knowledgeBase: 'Knowledge base status',
  usageAnalytics: 'Usage analytics',
  recentConversations: 'Recent conversations',
  recentExecutions: 'Recent executions',
  systemHealth: 'System health',
};

function PanelBody({ id, data }: { id: string; data: any }) {
  switch (id) {
    case 'aiActivity':
      return data.aiActivity?.length ? (
        <div className="flex flex-col gap-2">
          {data.aiActivity.slice(0, 6).map((a: any, i: number) => (
            <div key={i} className="flex items-center justify-between gap-2 text-[12.5px]">
              <span className="truncate">
                {a.kind} · {a.provider ?? '—'}/{a.model ?? '—'}
              </span>
              <span className="flex items-center gap-2 flex-none">
                <Badge tone={a.ok ? 'ok' : 'warn'}>{a.ok ? 'ok' : 'error'}</Badge>
                <span className="muted">{timeAgo(a.createdAt)}</span>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="muted text-[13px]">No AI activity yet. Send a message in Chat to see it here.</div>
      );
    case 'connectedProviders':
      return (
        <div>
          <div className="text-[22px] font-semibold">
            {data.connectedProviders.count} <span className="muted text-[13px] font-normal">of {data.connectedProviders.total} providers</span>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {data.connectedProviders.list.map((p: any) => (
              <Badge key={p.id} tone="ok">
                {p.name} · {p.modelCount}
              </Badge>
            ))}
          </div>
          {data.connectedProviders.count === 0 && <div className="muted text-[13px] mt-2">No provider keys yet. <Link to="/providers" style={{ color: 'var(--accent)' }}>Connect one</Link>.</div>}
        </div>
      );
    case 'availableModels':
      return (
        <div className="text-[22px] font-semibold">
          {fmtNumber(data.availableModels.count)} <span className="muted text-[13px] font-normal">models on configured providers</span>
        </div>
      );
    case 'activeAgents':
      return (
        <div>
          <div className="text-[22px] font-semibold">
            {data.activeAgents.enabled} <span className="muted text-[13px] font-normal">of {data.activeAgents.total} enabled</span>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {data.activeAgents.list.map((a: any) => (
              <Link key={a.id} to={`/agents/${a.id}`}>
                <Badge>{a.name}</Badge>
              </Link>
            ))}
          </div>
        </div>
      );
    case 'scheduledTasks':
      return (
        <div>
          <div className="text-[22px] font-semibold">
            {data.scheduledTasks.enabled} <span className="muted text-[13px] font-normal">enabled of {data.scheduledTasks.total}</span>
          </div>
          {data.scheduledTasks.next?.length ? (
            <div className="mt-2 flex flex-col gap-1 text-[12.5px]">
              {data.scheduledTasks.next.map((s: any) => (
                <div key={s.id} className="flex justify-between gap-2">
                  <span className="truncate">{s.name}</span>
                  <span className="muted flex-none">{timeAgo(s.nextRunAt) === 'just now' ? 'due now' : new Date(s.nextRunAt).toLocaleString()}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="muted text-[13px] mt-2">No upcoming tasks.</div>
          )}
        </div>
      );
    case 'memory':
      return (
        <div className="text-[22px] font-semibold">
          {data.memory.total} <span className="muted text-[13px] font-normal">memories · {data.memory.enabled} enabled</span>
        </div>
      );
    case 'mcpConnections':
      return (
        <div>
          <div className="text-[22px] font-semibold">
            {data.mcpConnections.connected} <span className="muted text-[13px] font-normal">connected of {data.mcpConnections.total}</span>
          </div>
          <div className="flex flex-col gap-1 mt-2 text-[12.5px]">
            {data.mcpConnections.list.map((m: any) => (
              <div key={m.id} className="flex justify-between">
                <span>{m.name}</span>
                <Badge tone={m.status === 'connected' ? 'ok' : m.status === 'error' ? 'warn' : 'default'}>{m.status}</Badge>
              </div>
            ))}
          </div>
        </div>
      );
    case 'pluginStatus':
      return (
        <div className="text-[22px] font-semibold">
          {data.pluginStatus.enabled} <span className="muted text-[13px] font-normal">enabled · {data.pluginStatus.installed} installed</span>
        </div>
      );
    case 'githubActivity':
      return data.githubActivity.connected ? (
        data.githubActivity.repos.length ? (
          <div className="flex flex-col gap-1.5 text-[12.5px]">
            {data.githubActivity.repos.map((r: any) => (
              <div key={r.fullName} className="flex justify-between gap-2">
                <span className="truncate">{r.fullName}</span>
                <span className="muted flex-none">{timeAgo(r.pushedAt)}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="muted text-[13px]">Connected. Open the GitHub page to load repositories.</div>
        )
      ) : (
        <div className="muted text-[13px]">
          GitHub is not connected. <Link to="/connectors" style={{ color: 'var(--accent)' }}>Connect it in Connectors</Link>.
        </div>
      );
    case 'projectsOverview':
      return (
        <div>
          <div className="text-[22px] font-semibold">
            {data.projectsOverview.active} <span className="muted text-[13px] font-normal">active · {data.projectsOverview.archived} archived</span>
          </div>
          <div className="muted text-[12.5px] mt-2">
            Tasks: {data.projectsOverview.tasks.done} done · {data.projectsOverview.tasks.inProgress} in progress · {data.projectsOverview.tasks.todo} to do
          </div>
        </div>
      );
    case 'knowledgeBase':
      return (
        <div>
          <div className="text-[22px] font-semibold">
            {data.knowledgeBase.indexed} <span className="muted text-[13px] font-normal">indexed documents · {data.knowledgeBase.chunks} chunks</span>
          </div>
          {data.knowledgeBase.failed > 0 && <div className="text-[12.5px] mt-1" style={{ color: 'var(--accent)' }}>{data.knowledgeBase.failed} failed</div>}
        </div>
      );
    case 'usageAnalytics':
      return data.usageAnalytics?.length ? (
        <div className="flex flex-col gap-1 text-[12.5px]">
          {data.usageAnalytics.map((d: any) => (
            <div key={d.day} className="flex justify-between">
              <span className="muted">{d.day}</span>
              <span>
                {d.calls} calls · {fmtNumber(d.tokens_in + d.tokens_out)} tokens
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="muted text-[13px]">No usage in the last 7 days.</div>
      );
    case 'recentConversations':
      return data.recentConversations.length ? (
        <div className="flex flex-col gap-1.5 text-[12.5px]">
          {data.recentConversations.map((c: any) => (
            <Link key={c.id} to={`/chat/${c.id}`} className="flex justify-between gap-2 no-underline hover:opacity-80">
              <span className="truncate">{c.title}</span>
              <span className="muted flex-none">{timeAgo(c.updatedAt)}</span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="muted text-[13px]">No conversations yet.</div>
      );
    case 'recentExecutions':
      return data.recentExecutions.length ? (
        <div className="flex flex-col gap-1.5 text-[12.5px]">
          {data.recentExecutions.map((e: any) => (
            <div key={e.id} className="flex justify-between gap-2">
              <span className="truncate">
                #{e.id} {e.provider ?? '—'}/{e.model ?? '—'}
              </span>
              <span className="flex gap-2 flex-none">
                <Badge tone={e.status === 'success' ? 'ok' : 'warn'}>{e.status}</Badge>
                <span className="muted">{timeAgo(e.startedAt)}</span>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="muted text-[13px]">No agent executions yet.</div>
      );
    case 'systemHealth':
      return (
        <div className="text-[12.5px] flex flex-col gap-1">
          <div className="flex justify-between">
            <span className="muted">Status</span>
            <Badge tone="ok">{data.systemHealth.status}</Badge>
          </div>
          <div className="flex justify-between">
            <span className="muted">Uptime</span>
            <span>{Math.round(data.systemHealth.uptimeSeconds / 60)} min</span>
          </div>
          <div className="flex justify-between">
            <span className="muted">Database size</span>
            <span>{(data.systemHealth.dbSizeBytes / 1024).toFixed(1)} KB</span>
          </div>
          <div className="flex justify-between">
            <span className="muted">Process memory</span>
            <span>{(data.systemHealth.memoryRssBytes / 1048576).toFixed(0)} MB</span>
          </div>
          <div className="flex justify-between">
            <span className="muted">Node</span>
            <span>{data.systemHealth.node}</span>
          </div>
        </div>
      );
    default:
      return <div className="muted text-[13px]">No data</div>;
  }
}

export default function Dashboard() {
  const [data, setData] = useState<any>(null);
  const [layout, setLayout] = useState<{ id: string; enabled: boolean }[]>([]);
  const [editing, setEditing] = useState(false);
  const toast = useToast();

  const load = async () => {
    const [d, l] = await Promise.all([get('/api/dashboard'), get('/api/dashboard/layout')]);
    setData(d);
    setLayout(l.panels);
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  if (!data) return <Spinner label="Loading dashboard…" />;

  const move = (index: number, dir: -1 | 1) => {
    const next = [...layout];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setLayout(next);
  };

  const toggle = (id: string) => setLayout((l) => l.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p)));

  const save = async () => {
    try {
      await put('/api/dashboard/layout', { panels: layout });
      toast('Dashboard layout saved', 'ok');
      setEditing(false);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Live data from your TRON AI backend"
        actions={
          <>
            <button className="btn" onClick={load}>
              <RefreshCw size={14} /> Refresh
            </button>
            <button className="btn" onClick={() => setEditing((e) => !e)}>
              {editing ? <Eye size={14} /> : <Settings2 size={14} />} {editing ? 'Done editing' : 'Customize'}
            </button>
          </>
        }
      />

      {editing && (
        <Card className="mb-4">
          <div className="card-title mb-2">Panels — reorder, enable or disable</div>
          <div className="flex flex-col gap-2">
            {layout.map((p, i) => (
              <div key={p.id} className="flex items-center justify-between gap-2">
                <span className="text-[13px]">{PANEL_TITLES[p.id] ?? p.id}</span>
                <span className="flex items-center gap-1">
                  <button className="btn btn-sm btn-icon" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">
                    <ArrowUp size={13} />
                  </button>
                  <button className="btn btn-sm btn-icon" onClick={() => move(i, 1)} disabled={i === layout.length - 1} aria-label="Move down">
                    <ArrowDown size={13} />
                  </button>
                  <button className="btn btn-sm" onClick={() => toggle(p.id)}>
                    {p.enabled ? <Eye size={13} /> : <EyeOff size={13} />} {p.enabled ? 'Shown' : 'Hidden'}
                  </button>
                </span>
              </div>
            ))}
          </div>
          <div className="flex justify-end mt-3">
            <button className="btn btn-primary" onClick={save}>
              Save layout
            </button>
          </div>
        </Card>
      )}

      <div className="grid-cards">
        {layout
          .filter((p) => p.enabled)
          .map((p) => (
            <Card key={p.id}>
              <div className="card-title mb-2">{PANEL_TITLES[p.id] ?? p.id}</div>
              <PanelBody id={p.id} data={data} />
            </Card>
          ))}
      </div>
    </>
  );
}
