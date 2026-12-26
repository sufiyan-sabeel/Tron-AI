import { useEffect, useState } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import { del, get, patch, post, timeAgo, fmtDate } from '../api';
import { Badge, Card, EmptyState, Field, Modal, PageHeader, Spinner, Toggle, useToast } from '../components/ui';

const TIMEZONES = ['Asia/Kolkata', 'UTC', 'Asia/Dubai', 'Europe/London', 'America/New_York', 'Asia/Singapore', 'Australia/Sydney'];

export default function Schedule() {
  const [items, setItems] = useState<any[] | null>(null);
  const [agents, setAgents] = useState<any[]>([]);
  const [modal, setModal] = useState(false);
  const [runs, setRuns] = useState<Record<number, any[]>>({});
  const [openRuns, setOpenRuns] = useState<number | null>(null);
  const [form, setForm] = useState({
    name: '', description: '', agentId: '', kind: 'daily', cron: '', runAt: '', timezone: 'Asia/Kolkata', requiresConfirmation: false,
  });
  const toast = useToast();

  const load = async () => setItems(await get('/api/schedules'));
  useEffect(() => {
    load();
    get('/api/agents/summary').then(setAgents);
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  if (!items) return <Spinner />;

  const create = async () => {
    try {
      await post('/api/schedules', { ...form, agentId: form.agentId ? Number(form.agentId) : null });
      toast('Scheduled task created', 'ok');
      setModal(false);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const runNow = async (s: any) => {
    toast(`Running "${s.name}"…`, 'info');
    const res = await post(`/api/schedules/${s.id}/run`);
    toast(res.ok ? 'Run finished — see the output in its history' : `Run failed: ${res.error}`, res.ok ? 'ok' : 'error');
    load();
    if (openRuns === s.id) loadRuns(s.id);
  };

  const loadRuns = async (id: number) => {
    setRuns((r) => ({ ...r, [id]: null as any }));
    const list = await get(`/api/schedules/${id}/runs`);
    setRuns((r) => ({ ...r, [id]: list }));
  };

  const toggleRuns = async (s: any) => {
    if (openRuns === s.id) {
      setOpenRuns(null);
      return;
    }
    setOpenRuns(s.id);
    loadRuns(s.id);
  };

  return (
    <>
      <PageHeader
        title="Schedule"
        subtitle="Real backend scheduler: tasks persist, survive restarts and never run twice at the same time"
        actions={
          <button className="btn btn-primary" onClick={() => setModal(true)}>
            <Plus size={14} /> New task
          </button>
        }
      />
      {items.length === 0 ? (
        <EmptyState title="No scheduled tasks" hint="Create a daily summary, a reminder or a recurring research task." />
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((s) => (
            <Card key={s.id}>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="card-title">{s.name}</span>
                    <Badge tone={s.enabled ? 'ok' : 'default'}>{s.enabled ? 'enabled' : 'paused'}</Badge>
                    <Badge>{s.kind}</Badge>
                    {s.requiresConfirmation && <Badge tone="warn">manual run only</Badge>}
                  </div>
                  <p className="muted text-[13px] mt-1">{s.description || 'No prompt set'}</p>
                  <div className="muted text-[12px] mt-2 flex gap-3 flex-wrap">
                    <span>Next: {s.enabled ? fmtDate(s.nextRunAt) : 'paused'}</span>
                    <span>Last: {s.lastRunAt ? timeAgo(s.lastRunAt) : 'never'}</span>
                    <span>Timezone: {s.timezone}</span>
                    {s.cron && <span className="mono">{s.cron}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Toggle
                    checked={s.enabled}
                    onChange={async (v) => {
                      await patch(`/api/schedules/${s.id}`, { enabled: v });
                      load();
                    }}
                  />
                  <button className="btn btn-sm" onClick={() => runNow(s)}>
                    <Play size={13} /> Run now
                  </button>
                  <button className="btn btn-sm" onClick={() => toggleRuns(s)}>
                    {openRuns === s.id ? 'Hide history' : 'History'}
                  </button>
                  <button
                    className="btn btn-sm btn-icon btn-danger"
                    onClick={async () => {
                      if (!confirm(`Delete "${s.name}"?`)) return;
                      await del(`/api/schedules/${s.id}`);
                      load();
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
              {openRuns === s.id && (
                <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                  {!runs[s.id] ? (
                    <Spinner />
                  ) : runs[s.id].length === 0 ? (
                    <div className="muted text-[13px]">No runs yet.</div>
                  ) : (
                    runs[s.id].map((r: any) => (
                      <div key={r.id} className="mb-2 text-[12.5px]">
                        <div className="flex gap-2 items-center">
                          <Badge tone={r.status === 'success' ? 'ok' : r.status === 'running' ? 'accent' : 'warn'}>{r.status}</Badge>
                          <span className="muted">{fmtDate(r.startedAt)}</span>
                        </div>
                        {r.error && <div style={{ color: 'var(--accent)' }} className="mt-1">{r.error}</div>}
                        {r.output && <pre className="mono mt-1" style={{ whiteSpace: 'pre-wrap' }}>{r.output.slice(0, 1200)}</pre>}
                      </div>
                    ))
                  )}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {modal && (
        <Modal
          title="New scheduled task"
          onClose={() => setModal(false)}
          footer={
            <>
              <button className="btn" onClick={() => setModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={create} disabled={!form.name.trim()}>Create task</button>
            </>
          }
        >
          <Field label="Task name">
            <input className="input" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Prompt the agent runs" hint="e.g. “Summarise my open tasks and tell me what to do first”">
            <textarea className="textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Agent">
            <select className="select" value={form.agentId} onChange={(e) => setForm({ ...form, agentId: e.target.value })}>
              <option value="">Default prompt</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Schedule type">
            <select className="select" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
              <option value="once">One time</option>
              <option value="daily">Daily (09:00)</option>
              <option value="weekly">Weekly (Monday 09:00)</option>
              <option value="custom">Custom cron</option>
            </select>
          </Field>
          {form.kind === 'once' && (
            <Field label="Run at">
              <input className="input" type="datetime-local" value={form.runAt} onChange={(e) => setForm({ ...form, runAt: e.target.value })} />
            </Field>
          )}
          {form.kind === 'custom' && (
            <Field label="Cron expression" hint="Standard 5-field cron, e.g. */30 * * * * for every 30 minutes">
              <input className="input mono" value={form.cron} onChange={(e) => setForm({ ...form, cron: e.target.value })} placeholder="0 9 * * *" />
            </Field>
          )}
          <Field label="Time zone">
            <select className="select" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </select>
          </Field>
          <label className="flex items-center gap-2 text-[13px] cursor-pointer">
            <input type="checkbox" checked={form.requiresConfirmation} onChange={(e) => setForm({ ...form, requiresConfirmation: e.target.checked })} />
            Require manual confirmation before each run (recommended for tasks that may act outside TRON AI)
          </label>
        </Modal>
      )}
    </>
  );
}
