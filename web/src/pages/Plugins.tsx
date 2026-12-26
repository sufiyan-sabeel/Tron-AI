import { useEffect, useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { get, patch, post } from '../api';
import { Badge, Card, PageHeader, Spinner, Toggle, useToast } from '../components/ui';

const CATEGORIES = ['All', 'Productivity', 'Development', 'Research', 'Communication', 'Storage', 'Automation', 'Knowledge management'];

export default function Plugins() {
  const [plugins, setPlugins] = useState<any[] | null>(null);
  const [category, setCategory] = useState('All');
  const [expanded, setExpanded] = useState<number | null>(null);
  const toast = useToast();

  const load = async () => setPlugins(await get('/api/plugins'));
  useEffect(() => {
    load();
  }, []);

  if (!plugins) return <Spinner />;

  const visible = plugins.filter((p) => category === 'All' || p.category === category);

  return (
    <>
      <PageHeader title="Plugins" subtitle="Plugins add standing instructions to every agent. Installed plugins are active in the system prompt." />
      <div className="flex gap-2 mb-4 flex-wrap">
        {CATEGORIES.map((c) => (
          <button key={c} className={`btn btn-sm ${category === c ? 'btn-primary' : ''}`} onClick={() => setCategory(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="grid-cards">
        {visible.map((p) => (
          <Card key={p.id}>
            <div className="flex items-start justify-between gap-2">
              <div className="card-title">{p.name}</div>
              <Badge tone={p.enabled ? 'ok' : p.installed ? 'warn' : 'default'}>{p.enabled ? 'enabled' : p.installed ? 'installed' : 'not installed'}</Badge>
            </div>
            <div className="muted text-[12px] mt-0.5">{p.category}</div>
            <p className="muted text-[12.5px] mt-2">{p.description}</p>
            {p.permissions.length > 0 && (
              <div className="flex gap-1 mt-2 flex-wrap">
                {p.permissions.map((x: string) => (
                  <Badge key={x}>{x}</Badge>
                ))}
              </div>
            )}
            {expanded === p.id && (
              <div className="mt-3">
                <div className="label">Instructions added to every agent</div>
                <textarea
                  className="textarea"
                  defaultValue={p.instructions}
                  onBlur={async (e) => {
                    await patch(`/api/plugins/${p.id}`, { instructions: e.target.value });
                    toast('Plugin instructions saved', 'ok');
                    load();
                  }}
                />
              </div>
            )}
            <div className="flex items-center justify-between mt-3 gap-2">
              {p.installed ? (
                <Toggle
                  checked={p.enabled}
                  onChange={async (v) => {
                    await patch(`/api/plugins/${p.id}`, { enabled: v });
                    load();
                  }}
                />
              ) : (
                <button
                  className="btn btn-sm btn-primary"
                  onClick={async () => {
                    await post(`/api/plugins/${p.id}/install`);
                    toast('Plugin installed', 'ok');
                    load();
                  }}
                >
                  <Download size={13} /> Install
                </button>
              )}
              <div className="flex gap-1">
                <button className="btn btn-sm" onClick={() => setExpanded(expanded === p.id ? null : p.id)}>
                  {expanded === p.id ? 'Close' : 'Configure'}
                </button>
                {p.installed && (
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      await post(`/api/plugins/${p.id}/uninstall`);
                      load();
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
