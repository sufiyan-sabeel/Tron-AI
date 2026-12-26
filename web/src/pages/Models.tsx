import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { get, put, fmtNumber } from '../api';
import { Badge, PageHeader, Spinner, useToast } from '../components/ui';

export default function Models() {
  const [data, setData] = useState<any>(null);
  const [provider, setProvider] = useState('');
  const [q, setQ] = useState('');
  const [configuredOnly, setConfiguredOnly] = useState(true);
  const toast = useToast();

  const load = async () => {
    const params = new URLSearchParams();
    if (provider) params.set('provider', provider);
    if (q) params.set('q', q);
    if (configuredOnly) params.set('configuredOnly', '1');
    setData(await get(`/api/models?${params}`));
  };

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [provider, q, configuredOnly]);

  const setDefault = async (m: any) => {
    await put('/api/models/default', { provider: m.provider, model: m.id });
    toast(`Default model: ${m.name}`, 'ok');
    load();
  };

  if (!data) return <Spinner />;

  return (
    <>
      <PageHeader
        title="Models"
        subtitle="Catalog data (context window, pricing, capabilities) comes from the Pi model catalog — nothing here is invented"
        actions={
          <>
            <input className="input" style={{ width: 200 }} placeholder="Search models…" value={q} onChange={(e) => setQ(e.target.value)} />
            <input className="input" style={{ width: 160 }} placeholder="Filter provider" value={provider} onChange={(e) => setProvider(e.target.value)} />
            <label className="inline-flex items-center gap-2 text-[13px] cursor-pointer">
              <input type="checkbox" checked={configuredOnly} onChange={(e) => setConfiguredOnly(e.target.checked)} /> configured only
            </label>
          </>
        }
      />
      {data.total === 0 ? (
        <div className="empty">
          No models to show. Add an API key in AI Providers, or untick “configured only” to browse the full catalog.
        </div>
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Provider</th>
                  <th>Context</th>
                  <th>Input</th>
                  <th>Cost / 1M tokens (in → out)</th>
                  <th>Capabilities</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.models.slice(0, 300).map((m: any) => {
                  const isDefault = data.default?.provider === m.provider && data.default?.model === m.id;
                  return (
                    <tr key={`${m.provider}/${m.id}`}>
                      <td>
                        <div className="font-medium">{m.name}</div>
                        <div className="muted mono">{m.id}</div>
                      </td>
                      <td className="muted">{m.provider}</td>
                      <td className="muted">{m.contextWindow ? fmtNumber(m.contextWindow) : 'unknown'}</td>
                      <td className="muted">{m.input.join(', ')}</td>
                      <td className="muted">
                        {m.cost.input || m.cost.output ? `$${m.cost.input} → $${m.cost.output}` : 'not listed'}
                      </td>
                      <td>
                        <div className="flex gap-1 flex-wrap">
                          {m.reasoning && <Badge tone="accent">reasoning</Badge>}
                          {m.input.includes('image') && <Badge>vision</Badge>}
                          <Badge>{m.api}</Badge>
                        </div>
                      </td>
                      <td>
                        {isDefault ? (
                          <Badge tone="ok">
                            <Star size={11} /> default
                          </Badge>
                        ) : (
                          <button className="btn btn-sm" onClick={() => setDefault(m)}>
                            Set default
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {data.total > 300 && <div className="muted text-[12px] p-3">Showing the first 300 of {data.total} models. Narrow the search to see more.</div>}
        </div>
      )}
    </>
  );
}
