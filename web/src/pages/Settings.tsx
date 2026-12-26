import { useEffect, useState } from 'react';
import { get, patch, post, del, timeAgo } from '../api';
import { Card, Field, PageHeader, Spinner, Tabs, useToast } from '../components/ui';

function applyTheme(theme: string, accent: string) {
  const resolved = theme === 'system' ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.setProperty('--accent', accent);
}

export default function Settings() {
  const [settings, setSettings] = useState<any>(null);
  const [sessions, setSessions] = useState<any[]>([]);
  const [tab, setTab] = useState('general');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [audit, setAudit] = useState<any[]>([]);
  const toast = useToast();
  const local = typeof window !== 'undefined' && Boolean((window as any).__TRON_LOCAL__);

  const exportBackup = async () => {
    try {
      const data = await get('/api/backup');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tron-ai-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast('Backup exported (API keys are not included)', 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const importBackup = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const res = await post('/api/backup/restore', parsed);
      toast(`Restored ${res.restored} sections — reloading…`, 'ok');
      setTimeout(() => location.reload(), 700);
    } catch (err: any) {
      toast(`Import failed: ${err.message}`, 'error');
    }
  };

  const load = async () => {
    setSettings(await get('/api/settings'));
    setSessions(await get('/api/auth/sessions'));
    setAudit(await get('/api/audit?limit=50'));
  };
  useEffect(() => {
    load();
  }, []);

  if (!settings) return <Spinner />;

  const save = async (section: string, value: any) => {
    const next = { ...settings, [section]: { ...settings[section], ...value } };
    setSettings(next);
    await patch('/api/settings', { section, value });
    if (section === 'appearance') applyTheme(next.appearance.theme, next.appearance.accent);
    toast('Settings saved', 'ok');
  };

  const changePassword = async () => {
    try {
      await post('/api/auth/password', pw);
      toast('Password changed. All sessions were signed out.', 'ok');
      setPw({ current: '', next: '' });
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <>
      <PageHeader title="Settings" subtitle="Stored on the server and applied on every device" />
      <Tabs
        tabs={[
          { id: 'general', label: 'General' },
          { id: 'appearance', label: 'Appearance' },
          { id: 'security', label: 'Security' },
          { id: 'data', label: 'Data management' },
          { id: 'audit', label: 'Audit log' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'general' && (
        <Card style={{ maxWidth: 560 }}>
          <Field label="Language / locale">
            <select className="select" value={settings.general.language} onChange={(e) => save('general', { language: e.target.value })}>
              <option value="en-IN">English (India)</option>
              <option value="en-US">English (US)</option>
              <option value="hi-IN">हिन्दी</option>
            </select>
          </Field>
          <Field label="Time zone" hint="Used for scheduled task defaults">
            <input className="input" value={settings.general.timezone} onChange={(e) => save('general', { timezone: e.target.value })} />
          </Field>
          <Field label="Start page">
            <select className="select" value={settings.general.startPage} onChange={(e) => save('general', { startPage: e.target.value })}>
              <option value="/">Dashboard</option>
              <option value="/chat">Chat</option>
            </select>
          </Field>
          <div className="muted text-[12px]">
            AI defaults are managed in <a href="/models" style={{ color: 'var(--accent)' }}>Models</a> (set default model) and{' '}
            <a href="/providers" style={{ color: 'var(--accent)' }}>AI Providers</a> (API keys).
          </div>
        </Card>
      )}

      {tab === 'appearance' && (
        <Card style={{ maxWidth: 560 }}>
          <Field label="Theme">
            <select className="select" value={settings.appearance.theme} onChange={(e) => save('appearance', { theme: e.target.value })}>
              <option value="dark">Dark (graphite)</option>
              <option value="light">Light</option>
              <option value="system">Match system</option>
            </select>
          </Field>
          <Field label="Accent colour" hint="Default is TRON red #D94B4B">
            <div className="flex gap-2 items-center">
              <input type="color" value={settings.appearance.accent} onChange={(e) => save('appearance', { accent: e.target.value })} style={{ width: 48, height: 34, background: 'none', border: '1px solid var(--border)', borderRadius: 8 }} />
              <span className="mono muted">{settings.appearance.accent}</span>
              <button className="btn btn-sm" onClick={() => save('appearance', { accent: '#D94B4B' })}>Reset</button>
            </div>
          </Field>
        </Card>
      )}

      {tab === 'security' && (
        <div className="flex flex-col gap-4" style={{ maxWidth: 640 }}>
          <Card>
            <div className="card-title mb-3">Change admin password</div>
            <Field label="Current password">
              <input className="input" type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
            </Field>
            <Field label="New password" hint="At least 8 characters. All other sessions are signed out.">
              <input className="input" type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
            </Field>
            <button className="btn btn-primary" onClick={changePassword} disabled={!pw.current || pw.next.length < 8}>
              Update password
            </button>
          </Card>

          <Card>
            <div className="card-title mb-3">Active sessions</div>
            {sessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-2 py-2 border-b text-[13px]" style={{ borderColor: 'var(--border)' }}>
                <div>
                  <div className="mono">{s.id}…</div>
                  <div className="muted text-[11.5px]">
                    created {timeAgo(s.createdAt)} · expires {new Date(s.expiresAt).toLocaleDateString()} · {s.userAgent?.slice(0, 60) ?? 'unknown device'}
                  </div>
                </div>
                <button
                  className="btn btn-sm btn-danger"
                  onClick={async () => {
                    await del(`/api/auth/sessions/${s.id}`);
                    load();
                  }}
                >
                  Revoke
                </button>
              </div>
            ))}
          </Card>

          <Card>
            <div className="card-title mb-2">Security notes</div>
            {local && (
              <p className="muted text-[13px] mb-2">
                On this device, AI provider API keys, the GitHub token and MCP tokens are encrypted with AES-256-GCM using a key held in the
                Android Keystore. They are never written to the app's web storage in plain text and are not included in backups.
              </p>
            )}
            <ul className="muted text-[13px]" style={{ paddingLeft: 18 }}>
              <li>API keys and OAuth tokens are encrypted at rest with AES-256-GCM and never returned by any API response.</li>
              <li>Sessions use an httpOnly, SameSite=Lax cookie; state-changing requests also require a custom header (CSRF protection).</li>
              <li>Login attempts, credential changes and connector changes are written to the audit log.</li>
              <li>Memories reject anything that looks like an API key, password or token.</li>
            </ul>
          </Card>
        </div>
      )}

      {tab === 'data' && (
        <Card style={{ maxWidth: 640 }}>
          <div className="card-title mb-2">Export</div>
          <div className="flex gap-2 flex-wrap mb-4">
            <a className="btn btn-sm" href="/api/memory/export" target="_blank" rel="noreferrer">Export memories (JSON)</a>
            <span className="muted text-[12.5px] self-center">Conversations can be exported per conversation from the chat page.</span>
          </div>
          {local && (
            <>
              <div className="card-title mb-2">Backup &amp; restore</div>
              <div className="flex gap-2 flex-wrap mb-2">
                <button className="btn btn-sm" onClick={exportBackup}>Download full backup (JSON)</button>
                <label className="btn btn-sm">
                  Import backup…
                  <input type="file" accept=".json,application/json" className="hidden" onChange={(e) => { importBackup(e.target.files?.[0]); e.currentTarget.value = ''; }} />
                </label>
              </div>
              <p className="muted text-[12.5px] mb-4">
                The backup contains conversations, agents, memory, projects, knowledge base, schedules, skills, plugins, settings and usage
                history. API keys, the GitHub token and MCP tokens are never exported — re-enter them after a restore.
              </p>
            </>
          )}
          <div className="card-title mb-2">Delete data</div>
          {local ? (
            <p className="muted text-[13px]">
              Data lives on this device in the app's private storage. Clearing the app's storage (Android Settings → Apps → TRON AI → Storage
              → Clear storage) or uninstalling removes everything. Individual conversations, memories, projects and documents can be deleted
              from their own pages. API keys are kept in the Android Keystore, not in the app's web storage.
            </p>
          ) : (
            <p className="muted text-[13px]">
              Data lives in the server's data directory (<span className="mono">TRON_DATA_DIR</span>): <span className="mono">tron-ai.sqlite</span> holds
              everything. Stop the server and delete that file to start fresh. Individual conversations, memories, projects and documents can be
              deleted from their own pages.
            </p>
          )}
        </Card>
      )}

      {tab === 'audit' && (
        <Card pad={false}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead>
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id}>
                    <td className="muted">{timeAgo(a.createdAt)}</td>
                    <td>{a.actor}</td>
                    <td className="mono">{a.action}</td>
                    <td className="muted">{a.target ?? '—'}</td>
                    <td className="muted mono" style={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.detail ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
