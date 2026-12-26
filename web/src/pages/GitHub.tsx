import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { GitBranch, Lock, RefreshCw, Search, Star, Unlock } from 'lucide-react';
import { get, timeAgo } from '../api';
import { Badge, Card, EmptyState, PageHeader, Spinner, Tabs, useToast } from '../components/ui';

export default function GitHub() {
  const [account, setAccount] = useState<any>(null);
  const [repos, setRepos] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<any | null>(null);
  const [tab, setTab] = useState('commits');
  const [section, setSection] = useState<any>(null);
  const [loadingSection, setLoadingSection] = useState(false);
  const toast = useToast();

  const loadRepos = async (query = '') => {
    setError('');
    setRepos(null);
    try {
      const res = await get(`/api/github/repos${query ? `?q=${encodeURIComponent(query)}` : ''}`);
      setRepos(res.repos);
    } catch (err: any) {
      setError(err.message);
      setRepos([]);
    }
  };

  useEffect(() => {
    get('/api/github/account')
      .then(setAccount)
      .catch((err) => setError(err.message));
    loadRepos();
  }, []);

  const openRepo = async (repo: any) => {
    setSelected(repo);
    setTab('commits');
    await loadSection(repo, 'commits');
  };

  const loadSection = async (repo: any, which: string) => {
    setTab(which);
    setLoadingSection(true);
    setSection(null);
    try {
      const [owner, name] = repo.fullName.split('/');
      const res = await get(`/api/github/repos/${owner}/${name}/${which}`);
      setSection(res);
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setLoadingSection(false);
    }
  };

  if (error && !repos) {
    return (
      <>
        <PageHeader title="GitHub" subtitle="Repositories, branches, commits, issues, pull requests and workflows" />
        <EmptyState
          title="GitHub is not connected"
          hint={error}
          action={
            <Link className="btn btn-primary" to="/connectors">
              Connect GitHub
            </Link>
          }
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="GitHub"
        subtitle={account ? `Connected as ${account.login}${account.name ? ` (${account.name})` : ''}` : 'Loading…'}
        actions={
          <>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 muted" />
              <input
                className="input"
                style={{ paddingLeft: 30, width: 240 }}
                placeholder="Search repositories…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadRepos(q)}
              />
            </div>
            <button className="btn" onClick={() => loadRepos(q)}>
              <RefreshCw size={14} /> Search
            </button>
            <Link className="btn" to="/connectors">
              Manage connection
            </Link>
          </>
        }
      />

      {!repos ? (
        <Spinner label="Loading repositories…" />
      ) : selected ? (
        <>
          <div className="flex items-center gap-2 mb-3 flex-wrap">
            <button className="btn btn-sm" onClick={() => { setSelected(null); setSection(null); }}>
              ← All repositories
            </button>
            <span className="card-title">{selected.fullName}</span>
            {selected.private ? <Badge tone="warn"><Lock size={11} /> private</Badge> : <Badge><Unlock size={11} /> public</Badge>}
            <a className="btn btn-sm btn-ghost" href={selected.htmlUrl} target="_blank" rel="noreferrer">
              Open on GitHub
            </a>
          </div>
          <p className="muted text-[13px] mb-3">{selected.description || 'No description'}</p>
          <div className="flex gap-2 mb-3 flex-wrap text-[12.5px] muted">
            <span className="inline-flex items-center gap-1"><GitBranch size={13} /> {selected.defaultBranch}</span>
            <span className="inline-flex items-center gap-1"><Star size={13} /> {selected.stars}</span>
            <span>updated {timeAgo(selected.updatedAt)}</span>
          </div>

          <Tabs
            tabs={[
              { id: 'commits', label: 'Commits' },
              { id: 'branches', label: 'Branches' },
              { id: 'issues', label: 'Issues' },
              { id: 'pulls', label: 'Pull requests' },
              { id: 'workflows', label: 'Workflows' },
              { id: 'activity', label: 'Activity' },
            ]}
            active={tab}
            onChange={(t) => loadSection(selected, t)}
          />

          {loadingSection ? (
            <Spinner />
          ) : !section ? null : tab === 'commits' ? (
            <Card pad={false}>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>SHA</th><th>Message</th><th>Author</th><th>Date</th></tr></thead>
                  <tbody>
                    {(section.commits ?? []).map((c: any) => (
                      <tr key={c.sha}>
                        <td className="mono">{c.sha}</td>
                        <td>{c.message}</td>
                        <td className="muted">{c.author}</td>
                        <td className="muted">{timeAgo(c.date)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : tab === 'branches' ? (
            <div className="grid-cards">
              {(section.branches ?? []).map((b: any) => (
                <Card key={b.name}>
                  <div className="card-title">{b.name}</div>
                  <div className="muted text-[12px] mono mt-1">{b.sha}</div>
                  {b.protected && <Badge tone="warn">protected</Badge>}
                </Card>
              ))}
            </div>
          ) : tab === 'issues' ? (
            <Card pad={false}>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>#</th><th>Title</th><th>State</th><th>Author</th><th>Labels</th><th>Created</th></tr></thead>
                  <tbody>
                    {(section.issues ?? []).map((i: any) => (
                      <tr key={i.number}>
                        <td className="muted">#{i.number}</td>
                        <td><a href={i.url} target="_blank" rel="noreferrer">{i.title}</a></td>
                        <td><Badge tone={i.state === 'open' ? 'ok' : 'default'}>{i.state}</Badge></td>
                        <td className="muted">{i.author}</td>
                        <td className="muted">{i.labels.join(', ')}</td>
                        <td className="muted">{timeAgo(i.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {section.issues?.length === 0 && <div className="p-4 muted text-[13px]">No issues.</div>}
            </Card>
          ) : tab === 'pulls' ? (
            <Card pad={false}>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>#</th><th>Title</th><th>State</th><th>Branches</th><th>Author</th><th>Updated</th></tr></thead>
                  <tbody>
                    {(section.pulls ?? []).map((p: any) => (
                      <tr key={p.number}>
                        <td className="muted">#{p.number}</td>
                        <td><a href={p.url} target="_blank" rel="noreferrer">{p.title}</a></td>
                        <td><Badge tone={p.merged ? 'accent' : p.state === 'open' ? 'ok' : 'default'}>{p.merged ? 'merged' : p.state}</Badge></td>
                        <td className="muted mono">{p.head} → {p.base}</td>
                        <td className="muted">{p.author}</td>
                        <td className="muted">{timeAgo(p.updatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {section.pulls?.length === 0 && <div className="p-4 muted text-[13px]">No pull requests.</div>}
            </Card>
          ) : tab === 'workflows' ? (
            <Card pad={false}>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Workflow</th><th>Status</th><th>Conclusion</th><th>Branch</th><th>Event</th><th>Started</th></tr></thead>
                  <tbody>
                    {(section.workflows ?? []).map((w: any) => (
                      <tr key={w.id}>
                        <td><a href={w.url} target="_blank" rel="noreferrer">{w.name}</a></td>
                        <td className="muted">{w.status}</td>
                        <td><Badge tone={w.conclusion === 'success' ? 'ok' : w.conclusion === 'failure' ? 'warn' : 'default'}>{w.conclusion ?? '—'}</Badge></td>
                        <td className="muted mono">{w.branch}</td>
                        <td className="muted">{w.event}</td>
                        <td className="muted">{timeAgo(w.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {section.workflows?.length === 0 && <div className="p-4 muted text-[13px]">No workflow runs (or the token cannot read Actions).</div>}
            </Card>
          ) : (
            <Card pad={false}>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Event</th><th>Actor</th><th>Detail</th><th>When</th></tr></thead>
                  <tbody>
                    {(section.activity ?? []).map((a: any) => (
                      <tr key={a.id}>
                        <td className="mono">{a.type.replace('Event', '')}</td>
                        <td>{a.actor}</td>
                        <td className="muted">{a.detail}</td>
                        <td className="muted">{timeAgo(a.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {section.activity?.length === 0 && <div className="p-4 muted text-[13px]">No recent activity.</div>}
            </Card>
          )}
        </>
      ) : repos.length === 0 ? (
        <EmptyState title="No repositories found" hint="Try another search, or check that the token has repo access." />
      ) : (
        <div className="grid-cards">
          {repos.map((r: any) => (
            <Card key={r.id}>
              <div className="flex items-start justify-between gap-2">
                <button className="text-left" onClick={() => openRepo(r)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'inherit' }}>
                  <div className="card-title">{r.name}</div>
                  <div className="muted text-[11.5px]">{r.fullName}</div>
                </button>
                {r.private ? <Badge tone="warn">private</Badge> : <Badge>public</Badge>}
              </div>
              <p className="muted text-[12.5px] mt-2">{r.description || 'No description'}</p>
              <div className="muted text-[12px] mt-2 flex gap-3 flex-wrap">
                {r.language && <span>{r.language}</span>}
                <span>★ {r.stars}</span>
                <span>{r.openIssues} open issues</span>
                <span>pushed {timeAgo(r.pushedAt)}</span>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
