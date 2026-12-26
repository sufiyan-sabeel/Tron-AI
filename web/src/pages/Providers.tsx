import { useEffect, useState } from 'react';
import { Check, KeyRound, Plus, Trash2, Zap } from 'lucide-react';
import { del, get, post } from '../api';
import { Badge, Card, Field, Modal, PageHeader, Spinner, useToast } from '../components/ui';

export default function Providers() {
  const [data, setData] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [keyModal, setKeyModal] = useState<any | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [customModal, setCustomModal] = useState(false);
  const [custom, setCustom] = useState({ id: '', name: '', baseUrl: '', note: '' });
  const [testResult, setTestResult] = useState<Record<string, any>>({});
  const toast = useToast();

  const load = async () => setData(await get('/api/providers'));
  useEffect(() => {
    load();
  }, []);

  if (!data) return <Spinner />;

  const providers = data.providers
    .filter((p: any) => !search || p.name.toLowerCase().includes(search.toLowerCase()) || p.id.includes(search.toLowerCase()))
    .sort((a: any, b: any) => Number(b.configured) - Number(a.configured) || a.name.localeCompare(b.name));

  const saveKey = async () => {
    try {
      await post(`/api/providers/${keyModal.id}/key`, { apiKey });
      toast(`Saved API key for ${keyModal.name}`, 'ok');
      setKeyModal(null);
      setApiKey('');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const removeKey = async (p: any) => {
    if (!confirm(`Remove the stored API key for ${p.name}?`)) return;
    await del(`/api/providers/${p.id}/key`);
    load();
  };

  const test = async (p: any) => {
    setTestResult((r) => ({ ...r, [p.id]: { pending: true } }));
    const res = await post(`/api/providers/${p.id}/test`);
    setTestResult((r) => ({ ...r, [p.id]: res }));
  };

  const addCustom = async () => {
    try {
      await post('/api/providers/custom', custom);
      toast('Custom provider added', 'ok');
      setCustomModal(false);
      setCustom({ id: '', name: '', baseUrl: '', note: '' });
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const refreshCustom = async (id: string) => {
    const res = await post(`/api/providers/custom/${id}/refresh`);
    toast(res.ok ? `Found ${res.modelCount} models` : `Refresh failed: ${res.error ?? JSON.stringify(res.errors)}`, res.ok ? 'ok' : 'error');
    load();
  };

  return (
    <>
      <PageHeader
        title="AI Providers"
        subtitle="Bring your own API keys. Keys are encrypted on the server and never sent to the browser."
        actions={
          <>
            <input className="input" style={{ width: 220 }} placeholder="Search providers…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <button className="btn btn-primary" onClick={() => setCustomModal(true)}>
              <Plus size={14} /> Custom endpoint
            </button>
          </>
        }
      />

      <div className="grid-cards">
        {providers.map((p: any) => (
          <Card key={p.id}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="card-title">{p.name}</div>
                <div className="muted text-[12px] mono">{p.id}</div>
              </div>
              <Badge tone={p.configured ? 'ok' : 'default'}>{p.configured ? 'configured' : 'not configured'}</Badge>
            </div>
            <div className="muted text-[12.5px] mt-2">{p.modelCount} chat models in the catalog</div>
            {p.note && <div className="muted text-[12px] mt-1">{p.note}</div>}
            {testResult[p.id] && (
              <div className="text-[12px] mt-2" style={{ color: testResult[p.id].pending ? 'var(--text-2)' : testResult[p.id].ok ? 'var(--ok)' : 'var(--accent)' }}>
                {testResult[p.id].pending ? 'Testing…' : testResult[p.id].ok ? `Credential found (${testResult[p.id].source ?? 'api key'})` : testResult[p.id].error}
              </div>
            )}
            <div className="flex gap-1.5 mt-3 flex-wrap">
              {p.configured ? (
                <>
                  <button className="btn btn-sm" onClick={() => test(p)}>
                    <Zap size={13} /> Test
                  </button>
                  <button className="btn btn-sm" onClick={() => { setKeyModal(p); setApiKey(''); }}>
                    <KeyRound size={13} /> Replace key
                  </button>
                  <button className="btn btn-sm btn-danger" onClick={() => removeKey(p)}>
                    <Trash2 size={13} /> Remove
                  </button>
                </>
              ) : (
                <button className="btn btn-sm btn-primary" onClick={() => { setKeyModal(p); setApiKey(''); }}>
                  <KeyRound size={13} /> Add API key
                </button>
              )}
              {!p.builtin && (
                <>
                  <button className="btn btn-sm" onClick={() => refreshCustom(p.id)}>
                    Refresh models
                  </button>
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      await del(`/api/providers/custom/${p.id}`);
                      load();
                    }}
                  >
                    Delete endpoint
                  </button>
                </>
              )}
            </div>
          </Card>
        ))}
      </div>

      {keyModal && (
        <Modal
          title={`${keyModal.name} API key`}
          onClose={() => setKeyModal(null)}
          footer={
            <>
              <button className="btn" onClick={() => setKeyModal(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={saveKey} disabled={apiKey.trim().length < 8}>
                <Check size={14} /> Save key
              </button>
            </>
          }
        >
          <Field label="API key" hint="Stored encrypted (AES-256-GCM) on the server. It is never returned by any API response.">
            <input className="input" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Paste your API key" autoFocus />
          </Field>
          <p className="muted text-[12px]">
            Usage is billed by {keyModal.name} directly to your account. TRON AI does not add any charge or markup.
          </p>
        </Modal>
      )}

      {customModal && (
        <Modal
          title="Add an OpenAI-compatible endpoint"
          onClose={() => setCustomModal(false)}
          footer={
            <>
              <button className="btn" onClick={() => setCustomModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={addCustom} disabled={!custom.id || !custom.baseUrl}>
                Add endpoint
              </button>
            </>
          }
        >
          <Field label="Provider id" hint="Lowercase, e.g. ollama, lmstudio, my-gateway">
            <input className="input" value={custom.id} onChange={(e) => setCustom({ ...custom, id: e.target.value })} />
          </Field>
          <Field label="Display name">
            <input className="input" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
          </Field>
          <Field label="Base URL" hint="Must expose GET /models. Example: http://127.0.0.1:11434/v1">
            <input className="input" value={custom.baseUrl} onChange={(e) => setCustom({ ...custom, baseUrl: e.target.value })} />
          </Field>
          <Field label="Note (optional)" hint="Shown on the provider card, e.g. local and free">
            <input className="input" value={custom.note} onChange={(e) => setCustom({ ...custom, note: e.target.value })} />
          </Field>
        </Modal>
      )}
    </>
  );
}
