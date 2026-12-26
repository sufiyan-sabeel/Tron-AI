import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink, KeyRound, Link2, Unplug } from 'lucide-react';
import { get, post, timeAgo } from '../api';
import { Badge, Card, Field, Modal, PageHeader, Spinner, useToast } from '../components/ui';

export default function Connectors() {
  const [connectors, setConnectors] = useState<any[] | null>(null);
  const local = typeof window !== 'undefined' && Boolean((window as any).__TRON_LOCAL__);
  const [params] = useSearchParams();
  const toast = useToast();
  const [ghToken, setGhToken] = useState('');
  const [tokenModal, setTokenModal] = useState(false);
  const [viewer, setViewer] = useState<{ app: string; title: string; rows: any[]; kind: string } | null>(null);

  const load = async () => setConnectors(await get('/api/connectors'));

  useEffect(() => {
    load();
    const connected = params.get('connected');
    const status = params.get('status');
    if (connected) {
      toast(status === 'ok' ? `${connected} connected` : `${connected} connection failed`, status === 'ok' ? 'ok' : 'error');
    }
  }, []);

  if (!connectors) return <Spinner />;

  const connect = async (c: any) => {
    try {
      const res = await post(`/api/connectors/${c.app}/oauth/start`);
      window.location.href = res.url;
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const connectGithubToken = async () => {
    try {
      const res = await post('/api/connectors/github/token', { token: ghToken });
      toast(`GitHub connected as ${res.account}`, 'ok');
      setTokenModal(false);
      setGhToken('');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const disconnect = async (c: any) => {
    if (!confirm(`Disconnect ${c.name}? Stored tokens will be deleted.`)) return;
    await post(`/api/connectors/${c.app}/disconnect`);
    load();
  };

  const openData = async (c: any) => {
    try {
      if (c.app === 'google-drive') {
        const res = await get('/api/connectors/google-drive/files');
        setViewer({ app: c.app, title: 'Google Drive files', kind: 'drive', rows: res.files });
      } else if (c.app === 'gmail') {
        const res = await get('/api/connectors/gmail/messages');
        setViewer({ app: c.app, title: 'Gmail messages', kind: 'gmail', rows: res.messages });
      } else if (c.app === 'google-calendar') {
        const res = await get('/api/connectors/google-calendar/events');
        setViewer({ app: c.app, title: 'Upcoming events', kind: 'calendar', rows: res.events });
      } else if (c.app === 'discord') {
        const res = await get('/api/connectors/discord/me');
        setViewer({ app: c.app, title: 'Discord', kind: 'discord', rows: [{ user: res.user, guilds: res.guilds }] });
      }
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <>
      <PageHeader
        title="Connectors"
        subtitle="Free, official APIs only. Pricing and limits are shown before you connect, and nothing paid is ever activated automatically."
      />

      <div className="grid-cards">
        {connectors.map((c) => (
          <Card key={c.app}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="card-title">{c.name}</div>
                <div className="muted text-[12px]">{c.category}</div>
              </div>
              <Badge tone={c.status === 'connected' ? 'ok' : 'default'}>{c.status}</Badge>
            </div>
            <p className="muted text-[12.5px] mt-2">{c.description}</p>
            <div
              className="text-[12px] mt-2"
              style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px' }}
            >
              <span style={{ color: 'var(--ok)', fontWeight: 600 }}>Free tier: </span>
              {c.pricing}
            </div>
            {c.status === 'connected' && (
              <div className="muted text-[12px] mt-2">
                {c.account} · connected {timeAgo(c.connectedAt)}
              </div>
            )}
            {c.status !== 'connected' && local && c.app !== 'github' && (
              <div className="muted text-[12px] mt-2">
                {c.name} sign-in needs the TRON AI server version (OAuth redirect). On the phone you can connect GitHub with a personal
                access token, or add any free MCP server under MCP Servers.
              </div>
            )}
            {c.status !== 'connected' && !local && !c.oauthConfigured && (
              <div className="muted text-[12px] mt-2">
                OAuth app credentials missing on the server. Set {c.envKeys?.join(' and ')} and register the redirect URI{' '}
                <span className="mono">{window.location.origin}/api/connectors/{c.app}/oauth/callback</span>.
                {c.app === 'github' && ' You can also connect with a personal access token instead.'}
              </div>
            )}
            <div className="flex gap-1.5 mt-3 flex-wrap">
              {c.status === 'connected' ? (
                <>
                  {c.app === 'github' ? (
                    <a className="btn btn-sm" href="/github">
                      <ExternalLink size={13} /> Open GitHub
                    </a>
                  ) : (
                    <button className="btn btn-sm" onClick={() => openData(c)}>
                      <ExternalLink size={13} /> View data
                    </button>
                  )}
                  <button className="btn btn-sm btn-danger" onClick={() => disconnect(c)}>
                    <Unplug size={13} /> Disconnect
                  </button>
                </>
              ) : (
                <>
                  <button className="btn btn-sm btn-primary" onClick={() => connect(c)} disabled={!c.oauthConfigured || (local && c.app !== 'github')}>
                    <Link2 size={13} /> Connect with OAuth
                  </button>
                  {c.app === 'github' && (
                    <button className="btn btn-sm" onClick={() => setTokenModal(true)}>
                      <KeyRound size={13} /> Use a token
                    </button>
                  )}
                </>
              )}
              <a className="btn btn-sm btn-ghost" href={c.docsUrl} target="_blank" rel="noreferrer">
                Docs
              </a>
            </div>
          </Card>
        ))}
      </div>

      <div className="muted text-[12px] mt-4">
        Need something else? Any free MCP server can be added under <a href="/mcp" style={{ color: 'var(--accent)' }}>MCP Servers</a> — that is the open
        alternative to paid connector gateways.
      </div>

      {tokenModal && (
        <Modal
          title="Connect GitHub with a personal access token"
          onClose={() => setTokenModal(false)}
          footer={
            <>
              <button className="btn" onClick={() => setTokenModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={connectGithubToken} disabled={ghToken.trim().length < 10}>Connect</button>
            </>
          }
        >
          <Field label="Fine-grained or classic token" hint="Scopes needed: repo (read), read:user. Create one at github.com/settings/tokens. It is stored encrypted on the server.">
            <input className="input" type="password" value={ghToken} onChange={(e) => setGhToken(e.target.value)} placeholder="ghp_… or github_pat_…" autoFocus />
          </Field>
        </Modal>
      )}

      {viewer && (
        <Modal title={viewer.title} onClose={() => setViewer(null)}>
          {viewer.rows.length === 0 && <div className="muted text-[13px]">No data returned.</div>}
          {viewer.kind === 'drive' &&
            viewer.rows.map((f: any) => (
              <div key={f.id} className="py-2 border-b text-[13px]" style={{ borderColor: 'var(--border)' }}>
                <a href={f.webViewLink} target="_blank" rel="noreferrer" style={{ color: 'var(--text)' }}>
                  {f.name}
                </a>
                <div className="muted text-[11.5px]">{f.mimeType} · modified {timeAgo(f.modifiedTime)}</div>
              </div>
            ))}
          {viewer.kind === 'gmail' &&
            viewer.rows.map((m: any) => (
              <div key={m.id} className="py-2 border-b text-[13px]" style={{ borderColor: 'var(--border)' }}>
                <div className="font-medium">{m.subject || '(no subject)'}</div>
                <div className="muted text-[11.5px]">{m.from} · {m.date}</div>
                <div className="muted text-[12px] mt-1">{m.snippet}</div>
              </div>
            ))}
          {viewer.kind === 'calendar' &&
            viewer.rows.map((e: any) => (
              <div key={e.id} className="py-2 border-b text-[13px]" style={{ borderColor: 'var(--border)' }}>
                <div className="font-medium">{e.title}</div>
                <div className="muted text-[11.5px]">{e.start} {e.location ? `· ${e.location}` : ''}</div>
              </div>
            ))}
          {viewer.kind === 'discord' && viewer.rows[0] && (
            <div className="text-[13px]">
              <div className="font-medium">{viewer.rows[0].user.username}</div>
              <div className="muted text-[12px] mb-3">ID {viewer.rows[0].user.id}</div>
              <div className="label">Servers ({viewer.rows[0].guilds.length})</div>
              {viewer.rows[0].guilds.map((g: any) => (
                <div key={g.id} className="py-1 text-[13px]">{g.name}</div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
