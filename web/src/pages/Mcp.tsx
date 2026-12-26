import { useEffect, useState } from 'react';
import { Cable, Plus, RefreshCw, Trash2, Wrench } from 'lucide-react';
import { del, get, patch, post, timeAgo } from '../api';
import { Badge, Card, EmptyState, Field, Modal, PageHeader, Spinner, Toggle, useToast } from '../components/ui';

export default function Mcp() {
  const [servers, setServers] = useState<any[] | null>(null);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ name: '', url: '', token: '' });
  const [callModal, setCallModal] = useState<{ server: any; tool: any } | null>(null);
  const [args, setArgs] = useState('{}');
  const [result, setResult] = useState<any>(null);
  const toast = useToast();

  const load = async () => setServers(await get('/api/mcp'));
  useEffect(() => {
    load();
  }, []);

  if (!servers) return <Spinner />;

  const add = async () => {
    try {
      await post('/api/mcp', form);
      setModal(false);
      setForm({ name: '', url: '', token: '' });
      toast('MCP server added — now click Connect to discover its tools', 'ok');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const connect = async (s: any) => {
    toast(`Connecting to ${s.name}…`, 'info');
    const res = await post(`/api/mcp/${s.id}/connect`);
    toast(res.ok ? `Connected — ${res.tools.length} tools discovered` : `Connection failed: ${res.error}`, res.ok ? 'ok' : 'error');
    load();
  };

  const runTool = async () => {
    if (!callModal) return;
    setResult(null);
    try {
      const parsed = JSON.parse(args || '{}');
      const res = await post(`/api/mcp/${callModal.server.id}/tools/${callModal.tool.name}/call`, { arguments: parsed });
      setResult({ ok: true, data: res.result });
    } catch (err: any) {
      setResult({ ok: false, error: err.message });
    }
  };

  return (
    <>
      <PageHeader
        title="MCP Servers"
        subtitle="Connect any remote MCP server (Streamable HTTP transport). Free and self-hosted servers work — no paid gateway required."
        actions={
          <button className="btn btn-primary" onClick={() => setModal(true)}>
            <Plus size={14} /> Add MCP server
          </button>
        }
      />
      {servers.length === 0 ? (
        <EmptyState
          title="No MCP servers yet"
          hint="Add a server URL such as a self-hosted MCP endpoint. TRON AI will initialise the session and list its tools."
        />
      ) : (
        <div className="flex flex-col gap-3">
          {servers.map((s) => (
            <Card key={s.id}>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Cable size={15} className="muted" />
                    <span className="card-title">{s.name}</span>
                    <Badge tone={s.status === 'connected' ? 'ok' : s.status === 'error' ? 'warn' : 'default'}>{s.status}</Badge>
                    {s.authType !== 'none' && <Badge>bearer auth</Badge>}
                  </div>
                  <div className="muted text-[12px] mono mt-1" style={{ wordBreak: 'break-all' }}>{s.url}</div>
                  <div className="muted text-[12px] mt-1">
                    {s.lastCheckedAt ? `Last checked ${timeAgo(s.lastCheckedAt)}` : 'Never checked'}
                  </div>
                  {s.lastError && <div className="text-[12px] mt-1" style={{ color: 'var(--accent)' }}>{s.lastError}</div>}
                </div>
                <div className="flex gap-2 items-center flex-wrap">
                  <Toggle
                    checked={s.enabled}
                    onChange={async (v) => {
                      await patch(`/api/mcp/${s.id}`, { enabled: v });
                      load();
                    }}
                  />
                  <button className="btn btn-sm" onClick={() => connect(s)}>
                    <RefreshCw size={13} /> {s.status === 'connected' ? 'Reconnect' : 'Connect'}
                  </button>
                  {s.status === 'connected' && (
                    <button className="btn btn-sm" onClick={async () => { await post(`/api/mcp/${s.id}/disconnect`); load(); }}>
                      Disconnect
                    </button>
                  )}
                  <button
                    className="btn btn-sm btn-icon btn-danger"
                    onClick={async () => {
                      if (!confirm(`Remove MCP server "${s.name}"?`)) return;
                      await del(`/api/mcp/${s.id}`);
                      load();
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              {s.tools.length > 0 && (
                <div className="mt-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                  <div className="label">Tools ({s.tools.filter((t: any) => t.enabled).length} of {s.tools.length} enabled)</div>
                  {s.tools.map((t: any) => (
                    <div key={t.name} className="flex items-center justify-between gap-2 py-1.5">
                      <div className="min-w-0">
                        <div className="text-[13px] mono">{t.name}</div>
                        {t.description && <div className="muted text-[12px]">{t.description.slice(0, 140)}</div>}
                      </div>
                      <div className="flex gap-2 items-center flex-none">
                        <Toggle
                          checked={t.enabled}
                          onChange={async (v) => {
                            await patch(`/api/mcp/${s.id}`, { tool: t.name, toolEnabled: v });
                            load();
                          }}
                        />
                        <button className="btn btn-sm" onClick={() => { setCallModal({ server: s, tool: t }); setArgs('{}'); setResult(null); }}>
                          <Wrench size={13} /> Call
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {modal && (
        <Modal
          title="Add MCP server"
          onClose={() => setModal(false)}
          footer={
            <>
              <button className="btn" onClick={() => setModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={add} disabled={!form.name.trim() || !form.url.trim()}>Add server</button>
            </>
          }
        >
          <Field label="Name">
            <input className="input" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Server URL" hint="Streamable HTTP endpoint, e.g. https://example.com/mcp">
            <input className="input mono" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
          </Field>
          <Field label="Bearer token (optional)" hint="Stored encrypted on the server. Leave empty for keyless servers.">
            <input className="input" type="password" value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} />
          </Field>
        </Modal>
      )}

      {callModal && (
        <Modal
          title={`Call ${callModal.tool.name}`}
          onClose={() => setCallModal(null)}
          footer={
            <>
              <button className="btn" onClick={() => setCallModal(null)}>Close</button>
              <button className="btn btn-primary" onClick={runTool}>Run tool</button>
            </>
          }
        >
          <Field label="Arguments (JSON)" hint="Use {} when the tool takes no arguments.">
            <textarea className="textarea mono" value={args} onChange={(e) => setArgs(e.target.value)} />
          </Field>
          {result && (
            <div>
              <div className="label">Result</div>
              <pre className="mono" style={{ whiteSpace: 'pre-wrap', maxHeight: 260, overflow: 'auto', background: 'var(--bg)', padding: 10, borderRadius: 8 }}>
                {result.ok ? JSON.stringify(result.data, null, 2).slice(0, 4000) : result.error}
              </pre>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
