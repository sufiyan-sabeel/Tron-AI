import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Play, Save, Trash2 } from 'lucide-react';
import { del, get, patch, post, timeAgo, fmtDate } from '../api';
import { Badge, Card, Field, PageHeader, Spinner, Toggle, useToast } from '../components/ui';

export default function AgentDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState<any>(null);
  const [agent, setAgent] = useState<any>(null);
  const [skills, setSkills] = useState<any[]>([]);
  const [mcp, setMcp] = useState<any[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);

  const load = async () => {
    const res = await get(`/api/agents/${id}`);
    setData(res);
    setAgent(res.agent);
  };

  useEffect(() => {
    load();
    get('/api/skills').then(setSkills);
    get('/api/mcp').then(setMcp);
    get('/api/models?configuredOnly=1').then((m) => setModels(m.models ?? []));
  }, [id]);

  if (!agent) return <Spinner />;

  const save = async () => {
    try {
      await patch(`/api/agents/${id}`, agent);
      toast('Agent saved', 'ok');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const run = async () => {
    if (!prompt.trim()) return;
    setRunning(true);
    try {
      const res = await post(`/api/agents/${id}/run`, { prompt });
      toast(res.ok ? `Run finished in ${res.latencyMs} ms` : 'Run failed', res.ok ? 'ok' : 'error');
      setPrompt('');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setRunning(false);
    }
  };

  const toolOptions: { value: string; label: string }[] = [];
  for (const s of mcp) {
    for (const t of s.tools ?? []) {
      if (t.enabled) toolOptions.push({ value: `${s.id}:${t.name}`, label: `${s.name}: ${t.name}` });
    }
  }

  return (
    <>
      <PageHeader
        title={agent.name}
        subtitle={agent.description || 'Agent configuration'}
        actions={
          <>
            <button className="btn" onClick={save}>
              <Save size={14} /> Save
            </button>
            <button
              className="btn btn-danger"
              onClick={async () => {
                if (!confirm('Delete this agent?')) return;
                await del(`/api/agents/${id}`);
                navigate('/agents');
              }}
            >
              <Trash2 size={14} /> Delete
            </button>
          </>
        }
      />

      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        <Card>
          <div className="card-title mb-3">Configuration</div>
          <Field label="Name">
            <input className="input" value={agent.name} onChange={(e) => setAgent({ ...agent, name: e.target.value })} />
          </Field>
          <Field label="Description">
            <input className="input" value={agent.description} onChange={(e) => setAgent({ ...agent, description: e.target.value })} />
          </Field>
          <Field label="System instructions">
            <textarea className="textarea" style={{ minHeight: 160 }} value={agent.systemPrompt} onChange={(e) => setAgent({ ...agent, systemPrompt: e.target.value })} />
          </Field>
          <Field label="Model" hint="Leave empty to use the default model from the top bar.">
            <select
              className="select"
              value={agent.provider && agent.model ? `${agent.provider}::${agent.model}` : ''}
              onChange={(e) => {
                if (!e.target.value) return setAgent({ ...agent, provider: null, model: null });
                const [provider, ...rest] = e.target.value.split('::');
                setAgent({ ...agent, provider, model: rest.join('::') });
              }}
            >
              <option value="">Default model</option>
              {models.map((m) => (
                <option key={`${m.provider}::${m.id}`} value={`${m.provider}::${m.id}`}>
                  {m.provider} / {m.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Runtime">
            <input className="input" value={agent.runtime} disabled />
            <div className="muted text-[11.5px] mt-1">Pi agent runtime (@earendil-works/pi-agent-core) with streaming, tool execution and cancellation.</div>
          </Field>
          <div className="flex items-center gap-6">
            <Toggle checked={agent.enabled} onChange={(v) => setAgent({ ...agent, enabled: v })} label="Enabled" />
            <Toggle checked={agent.memoryAccess} onChange={(v) => setAgent({ ...agent, memoryAccess: v })} label="Memory access" />
            <Toggle
              checked={Boolean(agent.permissions?.externalActions)}
              onChange={(v) => setAgent({ ...agent, permissions: { ...agent.permissions, externalActions: v } })}
              label="External actions"
            />
          </div>
          <div className="muted text-[11.5px] mt-2">
            External actions lets this agent call MCP tools that can change things outside TRON AI. Off by default.
          </div>
        </Card>

        <Card>
          <div className="card-title mb-3">Skills</div>
          {skills.filter((s) => s.enabled).length === 0 && <div className="muted text-[13px]">No skills available.</div>}
          {skills
            .filter((s) => s.enabled)
            .map((s) => (
              <label key={s.id} className="flex items-center gap-2 mb-2 text-[13px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={agent.skills.includes(s.name)}
                  onChange={(e) =>
                    setAgent({
                      ...agent,
                      skills: e.target.checked ? [...agent.skills, s.name] : agent.skills.filter((x: string) => x !== s.name),
                    })
                  }
                />
                <span>{s.name}</span>
                <span className="muted text-[11.5px]">{s.description}</span>
              </label>
            ))}

          <div className="card-title mb-2 mt-4">MCP tools</div>
          {toolOptions.length === 0 ? (
            <div className="muted text-[13px]">No MCP tools available. Connect an MCP server and discover its tools first.</div>
          ) : (
            toolOptions.map((t) => (
              <label key={t.value} className="flex items-center gap-2 mb-2 text-[13px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={agent.mcpTools.includes(t.value)}
                  onChange={(e) =>
                    setAgent({
                      ...agent,
                      mcpTools: e.target.checked ? [...agent.mcpTools, t.value] : agent.mcpTools.filter((x: string) => x !== t.value),
                    })
                  }
                />
                <span>{t.label}</span>
              </label>
            ))
          )}
        </Card>
      </div>

      <Card className="mt-4">
        <div className="card-title mb-2">Test run</div>
        <div className="flex gap-2 flex-wrap">
          <input className="input flex-1" style={{ minWidth: 240 }} placeholder="Ask this agent something…" value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && run()} />
          <button className="btn btn-primary" onClick={run} disabled={running || !prompt.trim()}>
            <Play size={14} /> {running ? 'Running…' : 'Run'}
          </button>
        </div>
      </Card>

      <Card className="mt-4" pad={false}>
        <div className="p-4 pb-2 card-title">Execution history</div>
        {data.runs.length === 0 ? (
          <div className="p-4 muted text-[13px]">No runs yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Status</th>
                  <th>Prompt</th>
                  <th>Output</th>
                  <th>Tokens</th>
                  <th>Latency</th>
                </tr>
              </thead>
              <tbody>
                {data.runs.map((r: any) => (
                  <tr key={r.id}>
                    <td className="muted" title={fmtDate(r.startedAt)}>{timeAgo(r.startedAt)}</td>
                    <td><Badge tone={r.status === 'success' ? 'ok' : 'warn'}>{r.status}</Badge></td>
                    <td style={{ maxWidth: 220 }}>{r.prompt}</td>
                    <td style={{ maxWidth: 360 }} className="muted">{r.error ?? r.output?.slice(0, 300)}</td>
                    <td className="muted">{r.tokensIn + r.tokensOut}</td>
                    <td className="muted">{r.latencyMs ? `${r.latencyMs} ms` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
