import { db, now } from '../db.js';

/**
 * Knowledge retrieval.
 *
 * Documents are split into overlapping chunks and embedded with a local,
 * deterministic feature-hashing vectorizer (no external service, no API key).
 * Retrieval is cosine similarity over those vectors. It is a lexical model:
 * good for keyword and phrase recall, not for paraphrase. A hosted embedding
 * provider can be plugged in later by replacing `embed()`; the storage and
 * search code stays the same.
 */

const DIM = 512;

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((t) => t.length > 1);
}

export function embed(text: string): number[] {
  const vec = new Array<number>(DIM).fill(0);
  const tokens = tokenize(text);
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    // FNV-1a hash → bucket
    let h = 2166136261;
    for (let c = 0; c < tok.length; c++) {
      h ^= tok.charCodeAt(c);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % DIM;
    vec[idx] += 1;
    // bigram feature for a little phrase sensitivity
    if (i > 0) {
      const bg = `${tokens[i - 1]}_${tok}`;
      let hb = 2166136261;
      for (let c = 0; c < bg.length; c++) {
        hb ^= bg.charCodeAt(c);
        hb = Math.imul(hb, 16777619);
      }
      vec[Math.abs(hb) % DIM] += 0.5;
    }
  }
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

function cosine(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) s += a[i] * b[i];
  return s;
}

export function chunkText(text: string, size = 900, overlap = 150): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (clean.length <= size) return clean ? [clean] : [];
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + size);
    if (end < clean.length) {
      const boundary = clean.lastIndexOf('\n', end);
      if (boundary > start + size * 0.5) end = boundary;
    }
    chunks.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks.filter(Boolean);
}

export function listCollections() {
  return db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM knowledge_documents d WHERE d.collection_id = c.id) AS document_count
       FROM knowledge_collections c ORDER BY c.id`,
    )
    .all()
    .map((r: any) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      documentCount: r.document_count,
      createdAt: r.created_at,
    }));
}

export function createCollection(name: string, description = '') {
  const info = db
    .prepare('INSERT INTO knowledge_collections (name, description, created_at) VALUES (?, ?, ?)')
    .run(name.trim(), description, now());
  return Number(info.lastInsertRowid);
}

export function deleteCollection(id: number) {
  db.prepare('DELETE FROM knowledge_collections WHERE id = ?').run(id);
}

export function listDocuments(collectionId?: number) {
  const rows = collectionId
    ? db.prepare('SELECT * FROM knowledge_documents WHERE collection_id = ? ORDER BY id DESC').all(collectionId)
    : db.prepare('SELECT * FROM knowledge_documents ORDER BY id DESC').all();
  return (rows as any[]).map((r) => ({
    id: r.id,
    collectionId: r.collection_id,
    name: r.name,
    mime: r.mime,
    size: r.size,
    status: r.status,
    error: r.error,
    chunkCount: r.chunk_count,
    createdAt: r.created_at,
    indexedAt: r.indexed_at,
  }));
}

export function indexDocument(documentId: number): void {
  const doc = db.prepare('SELECT * FROM knowledge_documents WHERE id = ?').get(documentId) as any;
  if (!doc) throw new Error('Document not found');
  const stored = doc.name; // text was persisted in knowledge_chunks during upload staging
  void stored;
  try {
    const staged = db.prepare('SELECT text FROM knowledge_chunks WHERE document_id = ? ORDER BY chunk_index').all(documentId) as {
      text: string;
    }[];
    const fullText = staged.map((s) => s.text).join('\n');
    const chunks = chunkText(fullText);
    if (!chunks.length) throw new Error('Document has no extractable text');
    const insert = db.prepare(
      'INSERT INTO knowledge_chunks (document_id, chunk_index, text, embedding) VALUES (?, ?, ?, ?)',
    );
    db.transaction(() => {
      db.prepare('DELETE FROM knowledge_chunks WHERE document_id = ?').run(documentId);
      chunks.forEach((c, i) => insert.run(documentId, i, c, JSON.stringify(embed(c))));
      db.prepare('UPDATE knowledge_documents SET status = ?, chunk_count = ?, error = NULL, indexed_at = ? WHERE id = ?').run(
        'indexed',
        chunks.length,
        now(),
        documentId,
      );
    })();
  } catch (err: any) {
    db.prepare('UPDATE knowledge_documents SET status = ?, error = ? WHERE id = ?').run('error', err?.message ?? String(err), documentId);
  }
}

export function addDocument(collectionId: number, name: string, mime: string, text: string): number {
  const info = db
    .prepare(
      'INSERT INTO knowledge_documents (collection_id, name, mime, size, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(collectionId, name, mime, Buffer.byteLength(text), 'pending', now());
  const id = Number(info.lastInsertRowid);
  // Stage the raw text as one chunk so indexDocument can read it back.
  db.prepare('INSERT INTO knowledge_chunks (document_id, chunk_index, text, embedding) VALUES (?, 0, ?, ?)').run(
    id,
    text,
    '[]',
  );
  indexDocument(id);
  return id;
}

export function deleteDocument(id: number) {
  db.prepare('DELETE FROM knowledge_documents WHERE id = ?').run(id);
}

export interface SearchHit {
  documentId: number;
  documentName: string;
  collectionId: number;
  chunkIndex: number;
  text: string;
  score: number;
}

export function searchKnowledge(query: string, opts: { collectionId?: number; limit?: number } = {}): SearchHit[] {
  const qvec = embed(query);
  const rows = db
    .prepare(
      `SELECT c.id AS chunk_id, c.document_id, c.chunk_index, c.text, c.embedding, d.name AS document_name, d.collection_id
       FROM knowledge_chunks c JOIN knowledge_documents d ON d.id = c.document_id
       WHERE d.status = 'indexed' ${opts.collectionId ? 'AND d.collection_id = ?' : ''}`,
    )
    .all(...(opts.collectionId ? [opts.collectionId] : [])) as any[];
  const scored: SearchHit[] = [];
  for (const r of rows) {
    let vec: number[];
    try {
      vec = JSON.parse(r.embedding);
    } catch {
      continue;
    }
    if (!vec.length) continue;
    scored.push({
      documentId: r.document_id,
      documentName: r.document_name,
      collectionId: r.collection_id,
      chunkIndex: r.chunk_index,
      text: r.text,
      score: cosine(qvec, vec),
    });
  }
  return scored
    .filter((s) => s.score > 0.02)
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.limit ?? 5);
}

export function knowledgeStats() {
  const docs = db.prepare('SELECT status, COUNT(*) AS n FROM knowledge_documents GROUP BY status').all() as {
    status: string;
    n: number;
  }[];
  const chunks = (db.prepare('SELECT COUNT(*) AS n FROM knowledge_chunks').get() as { n: number }).n;
  const collections = (db.prepare('SELECT COUNT(*) AS n FROM knowledge_collections').get() as { n: number }).n;
  const indexed = docs.find((d) => d.status === 'indexed')?.n ?? 0;
  const failed = docs.find((d) => d.status === 'error')?.n ?? 0;
  const pending = docs.find((d) => d.status === 'pending')?.n ?? 0;
  return { collections, documents: indexed + failed + pending, indexed, failed, pending, chunks };
}
