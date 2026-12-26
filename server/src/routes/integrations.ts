import type { FastifyInstance } from 'fastify';
import { db, now, audit } from '../db.js';
import {
  listServers,
  addServer,
  removeServer,
  setServerEnabled,
  setToolEnabled,
  connectServer,
  disconnectServer,
  callTool,
} from '../services/mcp.js';
import {
  listConnectors,
  authorizeUrl,
  createOAuthState,
  consumeOAuthState,
  exchangeCode,
  saveToken,
  disconnect,
  connectWithToken,
  getToken,
  oauthRedirectUri,
  hasOAuthEnv,
  type ConnectorApp,
} from '../services/connectors.js';
import * as github from '../services/github.js';
import * as google from '../services/google.js';
import * as discord from '../services/discord.js';
import {
  listCollections,
  createCollection,
  deleteCollection,
  listDocuments,
  addDocument,
  deleteDocument,
  indexDocument,
  searchKnowledge,
  knowledgeStats,
} from '../services/knowledge.js';

export async function integrationRoutes(app: FastifyInstance) {
  // ================= MCP =================
  app.get('/api/mcp', async () => listServers());

  app.post('/api/mcp', async (req, reply) => {
    try {
      const b = (req.body ?? {}) as any;
      if (!b.name?.trim() || !b.url?.trim()) return reply.code(400).send({ error: 'name and url are required' });
      const id = addServer({ name: b.name, url: b.url, token: b.token || undefined });
      return { id };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  app.delete('/api/mcp/:id', async (req) => {
    removeServer(Number((req.params as any).id));
    return { ok: true };
  });

  app.patch('/api/mcp/:id', async (req) => {
    const id = Number((req.params as any).id);
    const b = (req.body ?? {}) as any;
    if (b.enabled !== undefined) setServerEnabled(id, Boolean(b.enabled));
    if (b.tool && b.toolEnabled !== undefined) setToolEnabled(id, b.tool, Boolean(b.toolEnabled));
    return { ok: true };
  });

  app.post('/api/mcp/:id/connect', async (req) => connectServer(Number((req.params as any).id)));

  app.post('/api/mcp/:id/disconnect', async (req) => {
    disconnectServer(Number((req.params as any).id));
    return { ok: true };
  });

  app.post('/api/mcp/:id/tools/:tool/call', async (req, reply) => {
    const id = Number((req.params as any).id);
    const { tool } = req.params as { tool: string };
    const args = ((req.body ?? {}) as any).arguments ?? {};
    try {
      const result = await callTool(id, tool, args);
      audit('mcp.tool.call', `${id}:${tool}`);
      return { ok: true, result };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  // ================= Connectors =================
  app.get('/api/connectors', async () => listConnectors());

  app.post('/api/connectors/:app/oauth/start', async (req, reply) => {
    const appName = (req.params as any).app as ConnectorApp;
    if (!hasOAuthEnv(appName)) {
      return reply.code(400).send({
        error: `OAuth app credentials are not configured on the server. Set ${appName.toUpperCase().replace(/-/g, '_')} client id/secret environment variables.`,
      });
    }
    const state = createOAuthState(appName);
    const url = authorizeUrl(appName, state);
    if (!url) return reply.code(400).send({ error: 'Could not build the authorization URL' });
    return { url, redirectUri: oauthRedirectUri(appName) };
  });

  // Public callback: the provider redirects the browser here.
  app.get('/api/connectors/:app/oauth/callback', async (req, reply) => {
    const appName = (req.params as any).app as ConnectorApp;
    const { code, state, error } = req.query as { code?: string; state?: string; error?: string };
    const fail = (msg: string) => reply.type('text/html').send(callbackHtml(appName, false, msg));
    if (error) return fail(error);
    if (!code || !state) return fail('Missing code or state in the callback');
    const st = consumeOAuthState(state);
    if (!st || st.app !== appName) return fail('Invalid or expired OAuth state. Start the connection again.');
    try {
      const token = await exchangeCode(appName, code);
      let account: string | undefined;
      if (appName === 'github') {
        const res = await fetch('https://api.github.com/user', {
          headers: { Authorization: `Bearer ${token.accessToken}`, Accept: 'application/vnd.github+json' },
        });
        account = ((await res.json()) as any).login;
      } else if (appName === 'discord') {
        const res = await fetch('https://discord.com/api/v10/users/@me', {
          headers: { Authorization: `Bearer ${token.accessToken}` },
        });
        account = ((await res.json()) as any).username;
      } else {
        const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${token.accessToken}` },
        });
        account = ((await res.json()) as any).email;
      }
      saveToken(appName, token, { account });
      return reply.type('text/html').send(callbackHtml(appName, true, ''));
    } catch (err: any) {
      return fail(err?.message ?? String(err));
    }
  });

  app.post('/api/connectors/github/token', async (req, reply) => {
    const { token } = (req.body ?? {}) as { token?: string };
    if (!token?.trim()) return reply.code(400).send({ error: 'Token is required' });
    try {
      const res = await connectWithToken('github', token.trim());
      return { ok: true, account: res.account };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  app.post('/api/connectors/:app/disconnect', async (req) => {
    disconnect((req.params as any).app);
    return { ok: true };
  });

  // ================= GitHub data =================
  const ghGuard = (reply: any) => reply.code(400).send({ error: 'GitHub is not connected. Connect it in Connectors.' });
  const ghCatch = (err: any, reply: any) => {
    if (err instanceof github.GitHubError) return reply.code(err.status === 401 ? 400 : err.status).send({ error: err.message });
    return reply.code(500).send({ error: err?.message ?? String(err) });
  };

  app.get('/api/github/account', async (_req, reply) => {
    if (!getToken('github')) return ghGuard(reply);
    try {
      return await github.user();
    } catch (err) {
      return ghCatch(err, reply);
    }
  });

  app.get('/api/github/repos', async (req, reply) => {
    if (!getToken('github')) return ghGuard(reply);
    try {
      const q = (req.query as any).q as string | undefined;
      return { repos: await github.listRepos(q || undefined) };
    } catch (err) {
      return ghCatch(err, reply);
    }
  });

  app.get('/api/github/repos/:owner/:repo', async (req, reply) => {
    if (!getToken('github')) return ghGuard(reply);
    const { owner, repo } = req.params as any;
    try {
      return { repo: await github.repoDetails(owner, repo) };
    } catch (err) {
      return ghCatch(err, reply);
    }
  });

  app.get('/api/github/repos/:owner/:repo/:section', async (req, reply) => {
    if (!getToken('github')) return ghGuard(reply);
    const { owner, repo, section } = req.params as any;
    try {
      switch (section) {
        case 'branches':
          return { branches: await github.branches(owner, repo) };
        case 'commits':
          return { commits: await github.commits(owner, repo) };
        case 'issues':
          return { issues: await github.issues(owner, repo) };
        case 'pulls':
          return { pulls: await github.pulls(owner, repo) };
        case 'workflows':
          return { workflows: await github.workflowRuns(owner, repo) };
        case 'activity':
          return { activity: await github.activity(owner, repo) };
        default:
          return reply.code(404).send({ error: 'Unknown GitHub section' });
      }
    } catch (err) {
      return ghCatch(err, reply);
    }
  });

  // ================= Google / Discord data =================
  app.get('/api/connectors/google-drive/files', async (req, reply) => {
    if (!getToken('google-drive')) return reply.code(400).send({ error: 'Google Drive is not connected' });
    try {
      return { files: await google.driveFiles((req.query as any).q || undefined) };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  app.get('/api/connectors/gmail/messages', async (req, reply) => {
    if (!getToken('gmail')) return reply.code(400).send({ error: 'Gmail is not connected' });
    try {
      return { messages: await google.gmailMessages((req.query as any).q || undefined) };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  app.get('/api/connectors/google-calendar/events', async (_req, reply) => {
    if (!getToken('google-calendar')) return reply.code(400).send({ error: 'Google Calendar is not connected' });
    try {
      return { events: await google.calendarUpcoming() };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  app.get('/api/connectors/discord/me', async (_req, reply) => {
    if (!getToken('discord')) return reply.code(400).send({ error: 'Discord is not connected' });
    try {
      return { user: await discord.discordMe(), guilds: await discord.discordGuilds() };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  // ================= Projects =================
  const projectRow = (id: number) => db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as any;

  function projectView(p: any) {
    const tasks = db.prepare('SELECT * FROM project_tasks WHERE project_id = ? ORDER BY id').all(p.id) as any[];
    const done = tasks.filter((t) => t.status === 'done').length;
    return {
      id: p.id,
      name: p.name,
      description: p.description,
      status: p.status,
      color: p.color,
      repoFullName: p.repo_full_name,
      repoId: p.repo_id,
      dueDate: p.due_date,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      taskCounts: {
        total: tasks.length,
        done,
        todo: tasks.filter((t) => t.status === 'todo').length,
        inProgress: tasks.filter((t) => t.status === 'in_progress').length,
      },
      progress: tasks.length ? Math.round((done / tasks.length) * 100) : 0,
    };
  }

  app.get('/api/projects', async (req) => {
    const { status } = req.query as { status?: string };
    const rows = db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all() as any[];
    return rows.filter((p) => !status || p.status === status).map(projectView);
  });

  app.post('/api/projects', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    if (!b.name?.trim()) return reply.code(400).send({ error: 'Project name is required' });
    const info = db
      .prepare('INSERT INTO projects (name, description, status, color, repo_full_name, due_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(b.name.trim(), b.description ?? '', b.status ?? 'active', b.color ?? '#D94B4B', b.repoFullName ?? null, b.dueDate ?? null, now(), now());
    audit('project.create', String(info.lastInsertRowid), { name: b.name });
    return { id: Number(info.lastInsertRowid) };
  });

  app.get('/api/projects/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const p = projectRow(id);
    if (!p) return reply.code(404).send({ error: 'Project not found' });
    const tasks = (db.prepare('SELECT * FROM project_tasks WHERE project_id = ? ORDER BY id').all(id) as any[]).map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      status: t.status,
      priority: t.priority,
      dueDate: t.due_date,
      milestoneId: t.milestone_id,
      createdAt: t.created_at,
      completedAt: t.completed_at,
    }));
    const milestones = (db.prepare('SELECT * FROM project_milestones WHERE project_id = ? ORDER BY due_date').all(id) as any[]).map((m) => ({
      id: m.id,
      title: m.title,
      dueDate: m.due_date,
      status: m.status,
      createdAt: m.created_at,
    }));
    const files = (db.prepare('SELECT * FROM project_files WHERE project_id = ? ORDER BY id DESC').all(id) as any[]).map((f) => ({
      id: f.id,
      name: f.name,
      url: f.url,
      note: f.note,
      createdAt: f.created_at,
    }));
    const agents = db
      .prepare('SELECT a.id, a.name, a.description FROM agents a JOIN project_agents pa ON pa.agent_id = a.id WHERE pa.project_id = ?')
      .all(id);
    const conversations = db
      .prepare('SELECT c.id, c.title, c.updated_at FROM conversations c JOIN project_conversations pc ON pc.conversation_id = c.id WHERE pc.project_id = ? ORDER BY c.updated_at DESC')
      .all(id);
    return { project: projectView(p), tasks, milestones, files, agents, conversations };
  });

  app.patch('/api/projects/:id', async (req) => {
    const id = Number((req.params as any).id);
    const p = projectRow(id);
    if (!p) return { ok: false, error: 'Project not found' };
    const b = (req.body ?? {}) as any;
    db.prepare(
      'UPDATE projects SET name=?, description=?, status=?, color=?, repo_full_name=?, due_date=?, updated_at=? WHERE id=?',
    ).run(
      b.name ?? p.name,
      b.description ?? p.description,
      b.status ?? p.status,
      b.color ?? p.color,
      b.repoFullName === undefined ? p.repo_full_name : b.repoFullName,
      b.dueDate === undefined ? p.due_date : b.dueDate,
      now(),
      id,
    );
    audit('project.update', String(id));
    return { ok: true };
  });

  app.delete('/api/projects/:id', async (req) => {
    db.prepare('DELETE FROM projects WHERE id = ?').run(Number((req.params as any).id));
    audit('project.delete', (req.params as any).id);
    return { ok: true };
  });

  app.post('/api/projects/:id/tasks', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!projectRow(id)) return reply.code(404).send({ error: 'Project not found' });
    const b = (req.body ?? {}) as any;
    if (!b.title?.trim()) return reply.code(400).send({ error: 'Task title is required' });
    const info = db
      .prepare('INSERT INTO project_tasks (project_id, title, description, status, priority, due_date, milestone_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, b.title.trim(), b.description ?? '', b.status ?? 'todo', b.priority ?? 'medium', b.dueDate ?? null, b.milestoneId ?? null, now());
    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now(), id);
    return { id: Number(info.lastInsertRowid) };
  });

  app.patch('/api/projects/:id/tasks/:taskId', async (req) => {
    const { id, taskId } = req.params as any;
    const t = db.prepare('SELECT * FROM project_tasks WHERE id = ? AND project_id = ?').get(Number(taskId), Number(id)) as any;
    if (!t) return { ok: false, error: 'Task not found' };
    const b = (req.body ?? {}) as any;
    const status = b.status ?? t.status;
    db.prepare(
      'UPDATE project_tasks SET title=?, description=?, status=?, priority=?, due_date=?, milestone_id=?, completed_at=? WHERE id=?',
    ).run(
      b.title ?? t.title,
      b.description ?? t.description,
      status,
      b.priority ?? t.priority,
      b.dueDate === undefined ? t.due_date : b.dueDate,
      b.milestoneId === undefined ? t.milestone_id : b.milestoneId,
      status === 'done' ? (t.completed_at ?? now()) : null,
      Number(taskId),
    );
    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now(), Number(id));
    return { ok: true };
  });

  app.delete('/api/projects/:id/tasks/:taskId', async (req) => {
    const { taskId } = req.params as any;
    db.prepare('DELETE FROM project_tasks WHERE id = ?').run(Number(taskId));
    return { ok: true };
  });

  app.post('/api/projects/:id/milestones', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!projectRow(id)) return reply.code(404).send({ error: 'Project not found' });
    const b = (req.body ?? {}) as any;
    if (!b.title?.trim()) return reply.code(400).send({ error: 'Milestone title is required' });
    const info = db
      .prepare('INSERT INTO project_milestones (project_id, title, due_date, status, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, b.title.trim(), b.dueDate ?? null, b.status ?? 'open', now());
    return { id: Number(info.lastInsertRowid) };
  });

  app.patch('/api/projects/:id/milestones/:milestoneId', async (req) => {
    const { milestoneId } = req.params as any;
    const m = db.prepare('SELECT * FROM project_milestones WHERE id = ?').get(Number(milestoneId)) as any;
    if (!m) return { ok: false, error: 'Milestone not found' };
    const b = (req.body ?? {}) as any;
    db.prepare('UPDATE project_milestones SET title=?, due_date=?, status=? WHERE id=?').run(
      b.title ?? m.title,
      b.dueDate === undefined ? m.due_date : b.dueDate,
      b.status ?? m.status,
      Number(milestoneId),
    );
    return { ok: true };
  });

  app.delete('/api/projects/:id/milestones/:milestoneId', async (req) => {
    db.prepare('DELETE FROM project_milestones WHERE id = ?').run(Number((req.params as any).milestoneId));
    return { ok: true };
  });

  app.post('/api/projects/:id/files', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!projectRow(id)) return reply.code(404).send({ error: 'Project not found' });
    const b = (req.body ?? {}) as any;
    if (!b.name?.trim()) return reply.code(400).send({ error: 'File name is required' });
    const info = db
      .prepare('INSERT INTO project_files (project_id, name, url, note, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, b.name.trim(), b.url ?? null, b.note ?? null, now());
    return { id: Number(info.lastInsertRowid) };
  });

  app.delete('/api/projects/:id/files/:fileId', async (req) => {
    db.prepare('DELETE FROM project_files WHERE id = ?').run(Number((req.params as any).fileId));
    return { ok: true };
  });

  app.post('/api/projects/:id/agents', async (req) => {
    const id = Number((req.params as any).id);
    const { agentId } = (req.body ?? {}) as { agentId?: number };
    if (!agentId) return { ok: false, error: 'agentId is required' };
    db.prepare('INSERT OR IGNORE INTO project_agents (project_id, agent_id) VALUES (?, ?)').run(id, agentId);
    return { ok: true };
  });

  app.delete('/api/projects/:id/agents/:agentId', async (req) => {
    const { id, agentId } = req.params as any;
    db.prepare('DELETE FROM project_agents WHERE project_id = ? AND agent_id = ?').run(Number(id), Number(agentId));
    return { ok: true };
  });

  app.post('/api/projects/:id/conversations', async (req) => {
    const id = Number((req.params as any).id);
    const { conversationId } = (req.body ?? {}) as { conversationId?: number };
    if (!conversationId) return { ok: false, error: 'conversationId is required' };
    db.prepare('INSERT OR IGNORE INTO project_conversations (project_id, conversation_id) VALUES (?, ?)').run(id, conversationId);
    db.prepare('UPDATE conversations SET project_id = ? WHERE id = ?').run(id, conversationId);
    return { ok: true };
  });

  app.delete('/api/projects/:id/conversations/:conversationId', async (req) => {
    const { id, conversationId } = req.params as any;
    db.prepare('DELETE FROM project_conversations WHERE project_id = ? AND conversation_id = ?').run(Number(id), Number(conversationId));
    db.prepare('UPDATE conversations SET project_id = NULL WHERE id = ? AND project_id = ?').run(Number(conversationId), Number(id));
    return { ok: true };
  });

  // ================= Knowledge base =================
  app.get('/api/knowledge', async (req) => {
    const { collectionId } = req.query as { collectionId?: string };
    return {
      collections: listCollections(),
      documents: listDocuments(collectionId ? Number(collectionId) : undefined),
      stats: knowledgeStats(),
    };
  });

  app.post('/api/knowledge/collections', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    if (!b.name?.trim()) return reply.code(400).send({ error: 'Collection name is required' });
    return { id: createCollection(b.name, b.description ?? '') };
  });

  app.delete('/api/knowledge/collections/:id', async (req) => {
    deleteCollection(Number((req.params as any).id));
    return { ok: true };
  });

  app.post('/api/knowledge/documents', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    if (!b.collectionId || !b.name || typeof b.text !== 'string' || !b.text.trim()) {
      return reply.code(400).send({ error: 'collectionId, name and text are required' });
    }
    const col = db.prepare('SELECT id FROM knowledge_collections WHERE id = ?').get(Number(b.collectionId));
    if (!col) return reply.code(404).send({ error: 'Collection not found' });
    const id = addDocument(Number(b.collectionId), String(b.name), b.mime ?? 'text/plain', String(b.text));
    const doc = db.prepare('SELECT * FROM knowledge_documents WHERE id = ?').get(id) as any;
    audit('knowledge.document.add', String(id), { name: b.name, status: doc.status });
    return { id, status: doc.status, error: doc.error, chunkCount: doc.chunk_count };
  });

  app.delete('/api/knowledge/documents/:id', async (req) => {
    deleteDocument(Number((req.params as any).id));
    return { ok: true };
  });

  app.post('/api/knowledge/documents/:id/reindex', async (req, reply) => {
    try {
      indexDocument(Number((req.params as any).id));
      const doc = db.prepare('SELECT * FROM knowledge_documents WHERE id = ?').get(Number((req.params as any).id)) as any;
      return { ok: doc.status === 'indexed', status: doc.status, error: doc.error, chunkCount: doc.chunk_count };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  app.post('/api/knowledge/search', async (req) => {
    const { query, collectionId, limit } = (req.body ?? {}) as { query?: string; collectionId?: number; limit?: number };
    if (!query?.trim()) return { hits: [] };
    return { hits: searchKnowledge(query, { collectionId: collectionId ? Number(collectionId) : undefined, limit: limit ?? 5 }) };
  });
}

function callbackHtml(app: ConnectorApp, ok: boolean, message: string): string {
  const title = ok ? 'Connected' : 'Connection failed';
  const detail = ok ? `${app} is now connected to TRON AI.` : message;
  const url = `/connectors?connected=${app}&status=${ok ? 'ok' : 'error'}`;
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="refresh" content="1;url=${url}">
<title>TRON AI — ${title}</title>
<style>
body{margin:0;background:#0B0D10;color:#F4F5F6;font-family:system-ui,-apple-system,Segoe UI,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh}
.card{background:#171B20;border:1px solid #292F36;border-radius:14px;padding:32px 40px;max-width:460px;text-align:center}
h1{font-size:20px;margin:0 0 8px} p{color:#929AA5;margin:0 0 16px} a{color:#D94B4B}
.logo{font-weight:700;letter-spacing:.14em;font-size:13px;color:#929AA5;margin-bottom:18px}
</style></head>
<body><div class="card"><div class="logo">TRON AI</div><h1>${title}</h1><p>${escapeHtml(detail)}</p><a href="${url}">Return to TRON AI</a></div></body></html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}
