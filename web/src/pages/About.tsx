import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { get } from '../api';
import { Card, PageHeader, Spinner } from '../components/ui';

export default function About() {
  const [about, setAbout] = useState<any>(null);
  useEffect(() => {
    get('/api/about').then(setAbout);
  }, []);
  if (!about) return <Spinner />;

  return (
    <>
      <PageHeader title="About TRON AI" />
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        <Card>
          <div className="flex items-center gap-4 mb-4">
            <img src="/brand/tron-ai-logo-256.png" width={72} height={72} alt="TRON AI" draggable={false} />
            <div>
              <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '0.08em' }}>TRON AI</div>
              <div style={{ fontSize: 14, color: 'var(--champagne)' }}>{about.tagline}</div>
              <div className="muted text-[12.5px]">{about.productLine}</div>
            </div>
          </div>
          <div className="flex items-center gap-3 mb-4">
            <img src="/brand/tron-ai-emblem-transparent-128.png" width={56} height={56} alt="TRON AI emblem" draggable={false} />
            <span className="muted text-[12px]">Official emblem — transparent variant</span>
          </div>
          <div className="text-[13px] flex flex-col gap-1.5">
            <div><span className="muted">Created by </span>{about.creator}</div>
            <div><span className="muted">Version </span>{about.version}</div>
            <div><span className="muted">Node </span>{about.build.node} · {about.build.platform}</div>
            <div><span className="muted">License </span>{about.license}</div>
          </div>
          <div className="flex gap-2 mt-4 flex-wrap">
            <a className="btn btn-sm" href={about.repository} target="_blank" rel="noreferrer">
              <ExternalLink size={13} /> GitHub repository
            </a>
            <span className="btn btn-sm" title={about.docs}>Documentation: {about.docs}</span>
          </div>
        </Card>

        <Card>
          <div className="card-title mb-2">Architecture</div>
          <ul className="text-[13px] muted" style={{ paddingLeft: 18 }}>
            {about.architecture.map((a: string) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Card>

        <Card>
          <div className="card-title mb-2">Open-source acknowledgements</div>
          {about.acknowledgements.map((a: any) => (
            <div key={a.name} className="mb-3 text-[13px]">
              <div className="font-medium">
                <a href={a.url} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>{a.name}</a>{' '}
                <span className="muted">· {a.author} · {a.license}</span>
              </div>
              <div className="muted text-[12.5px]">{a.note}</div>
            </div>
          ))}
          <div className="muted text-[12px]">
            TRON AI builds on these projects and keeps their licences and attribution. Third-party code is not presented as original TRON AI work.
          </div>
        </Card>
      </div>
    </>
  );
}
