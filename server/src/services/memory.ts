import { db, now } from '../db.js';

export const MEMORY_CATEGORIES = [
  'personal_preferences',
  'projects',
  'technical_context',
  'instructions',
  'saved_knowledge',
] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

const SECRET_PATTERNS = [
  /sk-[a-zA-Z0-9]{16,}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /AIza[0-9A-Za-z_-]{30,}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /\b(api[_-]?key|password|passwd|secret|token)\s*[:=]\s*\S{6,}/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

/** Memory is user-controlled data, but it must never become a secret store. */
export function containsSecret(text: string): boolean {
  return SECRET_PATTERNS.some((p) => p.test(text));
}

export function listMemories(filter: { category?: string; q?: string } = {}) {
  const rows = db.prepare('SELECT * FROM memories ORDER BY updated_at DESC').all() as any[];
  const q = (filter.q || '').toLowerCase();
  return rows
    .filter((r) => !filter.category || r.category === filter.category)
    .filter((r) => !q || r.title.toLowerCase().includes(q) || r.content.toLowerCase().includes(q) || r.description.toLowerCase().includes(q))
    .map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      category: r.category,
      content: r.content,
      source: r.source,
      enabled: Boolean(r.enabled),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
}

export function createMemory(input: { title: string; description?: string; category?: string; content?: string; source?: string }) {
  if (!input.title?.trim()) throw new Error('Title is required');
  if (containsSecret(`${input.title} ${input.description ?? ''} ${input.content ?? ''}`)) {
    throw new Error('This looks like it contains a secret (API key, password or token). Secrets are never stored as memories.');
  }
  const category = (MEMORY_CATEGORIES as readonly string[]).includes(input.category ?? '') ? input.category! : 'saved_knowledge';
  const info = db
    .prepare(
      'INSERT INTO memories (title, description, category, content, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(input.title.trim(), input.description ?? '', category, input.content ?? '', input.source ?? null, now(), now());
  return Number(info.lastInsertRowid);
}

export function updateMemory(id: number, patch: Partial<{ title: string; description: string; category: string; content: string; enabled: boolean }>) {
  const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as any;
  if (!row) throw new Error('Memory not found');
  const next = {
    title: patch.title ?? row.title,
    description: patch.description ?? row.description,
    category: patch.category ?? row.category,
    content: patch.content ?? row.content,
    enabled: patch.enabled === undefined ? row.enabled : patch.enabled ? 1 : 0,
  };
  if (containsSecret(`${next.title} ${next.description} ${next.content}`)) {
    throw new Error('This looks like it contains a secret (API key, password or token). Secrets are never stored as memories.');
  }
  db.prepare(
    'UPDATE memories SET title = ?, description = ?, category = ?, content = ?, enabled = ?, updated_at = ? WHERE id = ?',
  ).run(next.title, next.description, next.category, next.content, next.enabled, now(), id);
}

export function deleteMemory(id: number) {
  db.prepare('DELETE FROM memories WHERE id = ?').run(id);
}

export function memoryStats() {
  const rows = db.prepare('SELECT category, enabled, COUNT(*) AS n FROM memories GROUP BY category, enabled').all() as any[];
  const total = rows.reduce((s, r) => s + r.n, 0);
  const enabled = rows.filter((r) => r.enabled).reduce((s, r) => s + r.n, 0);
  const byCategory: Record<string, number> = {};
  for (const r of rows) byCategory[r.category] = (byCategory[r.category] ?? 0) + r.n;
  return { total, enabled, byCategory };
}

/** Memories injected into an agent's system prompt when memory access is enabled. */
export function memoryContext(limit = 20, maxChars = 4000): string {
  const rows = db
    .prepare('SELECT title, description, category, content FROM memories WHERE enabled = 1 ORDER BY updated_at DESC LIMIT ?')
    .all(limit) as any[];
  if (!rows.length) return '';
  let out = '\n\n<memory>\nFacts the user asked you to remember:\n';
  for (const r of rows) {
    const line = `- [${r.category}] ${r.title}${r.content ? `: ${r.content}` : r.description ? `: ${r.description}` : ''}\n`;
    if (out.length + line.length > maxChars) break;
    out += line;
  }
  return `${out}</memory>`;
}
