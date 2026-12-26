import { useEffect, useState } from 'react';
import { get, fmtCost, fmtNumber } from '../api';
import { Card, PageHeader, Spinner } from '../components/ui';

export default function Analytics() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    setData(null);
    get(`/api/analytics?days=${days}`).then(setData);
  }, [days]);

  if (!data) return <Spinner />;
  const t = data.totals;
  const maxCalls = Math.max(1, ...data.byDay.map((d: any) => d.calls));

  return (
    <>
      <PageHeader
        title="Usage & Analytics"
        subtitle="Every number here comes from recorded activity. Metrics with no data are shown as unavailable, not filled in."
        actions={
          <select className="select" style={{ width: 150 }} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={365}>Last 365 days</option>
          </select>
        }
      />

      <div className="grid-cards mb-4">
        {[
          ['Total calls', t.calls],
          ['Tokens in', fmtNumber(t.tokensIn)],
          ['Tokens out', fmtNumber(t.tokensOut)],
          ['Estimated cost', fmtCost(t.cost)],
          ['Avg latency', t.avgLatencyMs !== null ? `${t.avgLatencyMs} ms` : 'unavailable'],
          ['Errors', t.errors],
          ['Conversations', t.conversations],
          ['Messages', t.messages],
          ['Agent executions', t.agentExecutions],
          ['Scheduled runs', t.scheduleRuns],
          ['Tool calls', t.toolCalls],
        ].map(([label, value]) => (
          <Card key={label as string}>
            <div className="muted text-[12px]">{label}</div>
            <div className="text-[22px] font-semibold mt-1">{value as any}</div>
          </Card>
        ))}
      </div>

      <Card className="mb-4">
        <div className="card-title mb-3">Calls per day</div>
        {data.byDay.length === 0 ? (
          <div className="muted text-[13px]">No recorded calls in this range.</div>
        ) : (
          <div className="flex items-end gap-1" style={{ height: 140 }}>
            {data.byDay.map((d: any) => (
              <div key={d.day} className="flex-1 flex flex-col items-center justify-end" title={`${d.day}: ${d.calls} calls, ${fmtNumber(d.tokens_in + d.tokens_out)} tokens`}>
                <div style={{ height: `${(d.calls / maxCalls) * 100}%`, width: '70%', background: 'var(--accent)', borderRadius: '4px 4px 0 0', minHeight: 2 }} />
                <div className="muted text-[10px] mt-1" style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}>{d.day.slice(5)}</div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        <Card pad={false}>
          <div className="p-4 pb-2 card-title">Usage by provider</div>
          {data.byProvider.length === 0 ? (
            <div className="p-4 muted text-[13px]">No provider usage recorded.</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Provider</th><th>Calls</th><th>Tokens</th><th>Cost</th></tr></thead>
                <tbody>
                  {data.byProvider.map((p: any) => (
                    <tr key={p.provider}>
                      <td>{p.provider}</td>
                      <td>{p.calls}</td>
                      <td>{fmtNumber(p.tokens_in + p.tokens_out)}</td>
                      <td>{fmtCost(p.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card pad={false}>
          <div className="p-4 pb-2 card-title">Usage by model</div>
          {data.byModel.length === 0 ? (
            <div className="p-4 muted text-[13px]">No model usage recorded.</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Model</th><th>Provider</th><th>Calls</th><th>Tokens</th><th>Cost</th></tr></thead>
                <tbody>
                  {data.byModel.map((m: any) => (
                    <tr key={`${m.provider}/${m.model}`}>
                      <td className="mono">{m.model}</td>
                      <td className="muted">{m.provider}</td>
                      <td>{m.calls}</td>
                      <td>{fmtNumber(m.tokens_in + m.tokens_out)}</td>
                      <td>{fmtCost(m.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <div className="card-title mb-2">Usage by kind</div>
          {data.byKind.length === 0 ? (
            <div className="muted text-[13px]">No usage recorded.</div>
          ) : (
            data.byKind.map((k: any) => (
              <div key={k.kind} className="flex justify-between text-[13px] py-1">
                <span>{k.kind}</span>
                <span className="muted">{k.calls}</span>
              </div>
            ))
          )}
        </Card>
      </div>
    </>
  );
}
