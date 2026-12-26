import { useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw, Search, Trash2, Upload } from 'lucide-react';
import { del, get, post, timeAgo } from '../api';
import { Badge, Card, EmptyState, Field, Modal, PageHeader, Spinner, useToast } from '../components/ui';

export default function Knowledge() {
  const [data, setData] = useState<any>(null);
  const [collectionId, setCollectionId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<any[] | null>(null);
  const [colModal, setColModal] = useState(false);
  const [colForm, setColForm] = useState({ name: '', description: '' });
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const load = async () => {
    const res = await get('/api/knowledge');
    setData(res);
    if (!collectionId && res.collections.length) setCollectionId(res.collections[0].id);
  };

  useEffect(() => {
    load();
  }, []);

  if (!data) return <Spinner />;

  const createCollection = async () => {
    try {
      await post('/api/knowledge/collections', colForm);
      setColModal(false);
      setColForm({ name: '', description: '' });
      toast('Collection created', 'ok');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const upload = async (files: FileList | null) => {
    if (!files?.length || !collectionId) return;
    setUploading(true);
    for (const file of Array.from(files)) {
      try {
        const text = await file.text();
        const res = await post('/api/knowledge/documents', { collectionId, name: file.name, mime: file.type || 'text/plain', text });
        if (res.status === 'indexed') toast(`${file.name} indexed (${res.chunkCount} chunks)`, 'ok');
        else toast(`${file.name} failed: ${res.error}`, 'error');
      } catch (err: any) {
        toast(`${file.name}: ${err.message}`, 'error');
      }
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = '';
    load();
  };

  const search = async () => {
    if (!query.trim()) return setHits(null);
    const res = await post('/api/knowledge/search', { query, collectionId: collectionId ?? undefined });
    setHits(res.hits);
  };

  const docs = data.documents.filter((d: any) => !collectionId || d.collectionId === collectionId);

  return (
    <>
      <PageHeader
        title="Knowledge Base"
        subtitle="Documents are chunked, embedded locally and searched with cosine similarity. Nothing leaves your server."
        actions={
          <>
            <button className="btn" onClick={() => setColModal(true)}>
              <Plus size={14} /> New collection
            </button>
            <button className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={!collectionId || uploading}>
              <Upload size={14} /> {uploading ? 'Indexing…' : 'Upload documents'}
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept=".txt,.md,.csv,.json,.log,.pdf,.docx"
              className="hidden"
              onChange={(e) => upload(e.target.files)}
            />
          </>
        }
      />

      <div className="flex gap-2 mb-4 flex-wrap items-center">
        {data.collections.length === 0 && <span className="muted text-[13px]">Create a collection first.</span>}
        {data.collections.map((c: any) => (
          <button key={c.id} className={`btn btn-sm ${collectionId === c.id ? 'btn-primary' : ''}`} onClick={() => setCollectionId(c.id)}>
            {c.name} <span className="opacity-70">({c.documentCount})</span>
          </button>
        ))}
        <div className="flex-1" />
        <Badge>{data.stats.indexed} indexed</Badge>
        {data.stats.failed > 0 && <Badge tone="warn">{data.stats.failed} failed</Badge>}
        <Badge>{data.stats.chunks} chunks</Badge>
      </div>

      <Card className="mb-4">
        <div className="flex gap-2">
          <input
            className="input"
            placeholder="Search the knowledge base…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && search()}
          />
          <button className="btn btn-primary" onClick={search}>
            <Search size={14} /> Search
          </button>
        </div>
        {hits && (
          <div className="mt-3">
            {hits.length === 0 ? (
              <div className="muted text-[13px]">No matching passages.</div>
            ) : (
              hits.map((h, i) => (
                <div key={i} className="border-t pt-2 mt-2 text-[13px]" style={{ borderColor: 'var(--border)' }}>
                  <div className="flex gap-2 items-center mb-1">
                    <Badge tone="accent">score {h.score.toFixed(2)}</Badge>
                    <span className="muted text-[12px]">{h.documentName} · chunk {h.chunkIndex + 1}</span>
                  </div>
                  <div style={{ whiteSpace: 'pre-wrap' }}>{h.text.slice(0, 500)}</div>
                </div>
              ))
            )}
          </div>
        )}
      </Card>

      {docs.length === 0 ? (
        <EmptyState
          title="No documents in this collection"
          hint="Upload plain-text files (.txt, .md, .csv, .json, source code). Convert PDF/DOCX to text first — extraction from binary formats is not enabled."
        />
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Status</th>
                  <th>Chunks</th>
                  <th>Size</th>
                  <th>Added</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {docs.map((d: any) => (
                  <tr key={d.id}>
                    <td>{d.name}</td>
                    <td>
                      <Badge tone={d.status === 'indexed' ? 'ok' : d.status === 'error' ? 'warn' : 'default'}>{d.status}</Badge>
                      {d.error && <div className="text-[11.5px] mt-1" style={{ color: 'var(--accent)' }}>{d.error}</div>}
                    </td>
                    <td className="muted">{d.chunkCount}</td>
                    <td className="muted">{(d.size / 1024).toFixed(1)} KB</td>
                    <td className="muted">{timeAgo(d.createdAt)}</td>
                    <td>
                      <div className="flex gap-1 justify-end">
                        <button
                          className="btn btn-sm btn-icon"
                          title="Re-index"
                          onClick={async () => {
                            const res = await post(`/api/knowledge/documents/${d.id}/reindex`);
                            toast(res.ok ? 'Re-indexed' : `Failed: ${res.error}`, res.ok ? 'ok' : 'error');
                            load();
                          }}
                        >
                          <RefreshCw size={13} />
                        </button>
                        <button
                          className="btn btn-sm btn-icon btn-danger"
                          title="Delete"
                          onClick={async () => {
                            if (!confirm(`Delete ${d.name}?`)) return;
                            await del(`/api/knowledge/documents/${d.id}`);
                            load();
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {colModal && (
        <Modal
          title="New collection"
          onClose={() => setColModal(false)}
          footer={
            <>
              <button className="btn" onClick={() => setColModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={createCollection} disabled={!colForm.name.trim()}>Create</button>
            </>
          }
        >
          <Field label="Name">
            <input className="input" autoFocus value={colForm.name} onChange={(e) => setColForm({ ...colForm, name: e.target.value })} />
          </Field>
          <Field label="Description">
            <input className="input" value={colForm.description} onChange={(e) => setColForm({ ...colForm, description: e.target.value })} />
          </Field>
        </Modal>
      )}
    </>
  );
}
