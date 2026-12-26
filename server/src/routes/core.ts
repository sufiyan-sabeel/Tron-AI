import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db, getSetting, setSetting, now, audit } from '../db.js';
import { env } from '../env.js';
import {
  verifyPassword,
  createSession,
  setSessionCookie,
  clearSessionCookie,
  destroySession,
  changePassword,
  listSessions,
  revokeSessionByPrefix,
} from '../auth.js';
import { listProviders, getDefaultModel } from '../providers.js';
import { memoryStats } from '../services/memory.js';
import { knowledgeStats } from '../services/knowledge.js';

export const APP_VERSION = '0.3.0';

export const DEFAULT_SETTINGS = {
  general: { language: 'en-IN', timezone: 'Asia/Kolkata', startPage: '/' },
  appearance: { theme: 'dark', accent: '#D94B4B' },
  ai: { defaultProvider: null as string | null, defaultModel: null as string | null, streaming: true },
  notifications: { scheduleFinished: true, errors: true },
  memory: { enabled: true },
  scheduling: { enabled: true },
  security: { sessionDays: 30 },
};

export async function coreRoutes(app: FastifyInstance) {
  // ---- Auth ----
  app.post('/api/auth/login', async (req, reply) => {
    const { password } = (req.body ?? {}) as { password?: string };
    if (!password) return reply.code(400).send({ error: 'Password is required' });
    if (!verifyPassword(password)) {
      audit('auth.login.failed');
      return reply.code(401).send({ error: 'Incorrect password' });
    }
    const { token, expiresAt } = createSession(req.headers['user-agent']);
    setSessionCookie(reply, token, expiresAt);
    audit('auth.login');
    return { ok: true };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    destroySession(req);
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.post('/api/auth/password', async (req, reply) => {
    const { current, next } = (req.body ?? {}) as { current?: string; next?: string };
    if (!current || !next || next.length < 8) {
      return reply.code(400).send({ error: 'New password must be at least 8 characters' });
    }
    if (!changePassword(current, next)) return reply.code(400).send({ error: 'Current password is incorrect' });
    audit('auth.password.changed');
    return { ok: true };
  });

  app.get('/api/auth/sessions', async () => listSessions());
  app.delete('/api/auth/sessions/:prefix', async (req) => {
    const { prefix } = req.params as { prefix: string };
    const removed = revokeSessionByPrefix(prefix);
    audit('auth.session.revoked', prefix);
    return { removed };
  });

  // ---- Settings ----
  app.get('/api/settings', async () => {
    const stored = getSetting<Record<string, any>>('settings', {});
    const merged: Record<string, any> = {};
    for (const [section, defaults] of Object.entries(DEFAULT_SETTINGS)) {
      merged[section] = { ...defaults, ...(stored[section] ?? {}) };
    }
    merged.ai = { ...merged.ai, ...(getDefaultModel() ? { defaultProvider: getDefaultModel()!.provider, defaultModel: getDefaultModel()!.model } : {}) };
    return merged;
  });

  app.patch('/api/settings', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, any>;
    if (!body.section || typeof body.value !== 'object') return reply.code(400).send({ error: 'section and value are required' });
    if (!(body.section in DEFAULT_SETTINGS)) return reply.code(400).send({ error: 'Unknown settings section' });
    const stored = getSetting<Record<string, any>>('settings', {});
    stored[body.section] = { ...(stored[body.section] ?? {}), ...body.value };
    setSetting('settings', stored);
    audit('settings.update', body.section);
    return { ok: true, section: stored[body.section] };
  });

  // ---- About ----
  app.get('/api/about', async () => ({
    name: 'TRON AI',
    tagline: 'Intelligence, Unified.',
    creator: 'Umaiz Sufiyan',
    version: APP_VERSION,
    productLine: 'Your Personal AI Operating System',
    build: { node: process.version, platform: `${os.platform()} ${os.arch()}`, startedAt: process.uptime() },
    architecture: [
      'Web client: React + Vite single-page app',
      'API server: Fastify (TypeScript) with cookie sessions',
      'Storage: SQLite (sql.js WASM build, snapshot to disk) with versioned migrations',
      'AI providers & model catalog: @earendil-works/pi-ai',
      'Agent runtime: @earendil-works/pi-agent-core',
      'Scheduling: cron-parser backed persistent scheduler',
      'Knowledge: local chunking + hashing embeddings + cosine search',
    ],
    acknowledgements: [
      { name: 'OpenUltron', author: 'codeWithNitish01', license: 'Apache-2.0', url: 'https://github.com/codeWithNitish01/OpenUltron', note: 'Original assistant architecture that TRON AI is built from.' },
      { name: 'Antiagy', author: 'Umaiz Sufiyan', license: 'GPL-3.0', url: 'https://github.com/sufiyan-sabeel/Antiagy', note: 'Provider presets and connection patterns (Anthropic/OpenAI compatible endpoints).' },
      { name: 'Pi', author: 'earendil-works', license: 'MIT', url: 'https://github.com/earendil-works/pi', note: 'Agent runtime and unified model API (@earendil-works/pi-ai, pi-agent-core).' },
    ],
    license: 'Apache-2.0',
    repository: 'https://github.com/sufiyan-sabeel/tron-ai',
    docs: 'docs/ARCHITECTURE.md',
  }));

  // ---- Notifications ----
  app.get('/api/notifications', async () =>
    (db.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 50').all() as any[]).map((n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      level: n.level,
      read: Boolean(n.read),
      createdAt: n.created_at,
    })),
  );
  app.post('/api/notifications/:id/read', async (req) => {
    db.prepare('UPDATE notifications SET read = 1 WHERE id = ?').run(Number((req.params as any).id));
    return { ok: true };
  });
  app.post('/api/notifications/read-all', async () => {
    db.prepare('UPDATE notifications SET read = 1').run();
    return { ok: true };
  });

  app.get('/api/audit', async (req) => {
    const limit = Math.min(Number((req.query as any).limit ?? 100), 300);
    return (db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit) as any[]).map((a) => ({
      id: a.id,
      actor: a.actor,
      action: a.action,
      target: a.target,
      detail: a.detail,
      createdAt: a.created_at,
    }));
  });

  // ---- Global search ----
  app.get('/api/search', async (req) => {
    const q = String((req.query as any).q ?? '').trim();
    if (!q) return { conversations: [], projects: [], agents: [], memories: [], documents: [] };
    const like = `%${q}%`;
    return {
      conversations: db.prepare('SELECT id, title, updated_at FROM conversations WHERE title LIKE ? ORDER BY updated_at DESC LIMIT 10').all(like),
      projects: db.prepare('SELECT id, name, status FROM projects WHERE name LIKE ? OR description LIKE ? LIMIT 10').all(like, like),
      agents: db.prepare('SELECT id, name FROM agents WHERE name LIKE ? OR description LIKE ? LIMIT 10').all(like, like),
      memories: db.prepare('SELECT id, title, category FROM memories WHERE title LIKE ? OR content LIKE ? LIMIT 10').all(like, like),
      documents: db.prepare('SELECT id, name, status FROM knowledge_documents WHERE name LIKE ? LIMIT 10').all(like),
    };
  });

  // ---- Dashboard ----
  app.get('/api/dashboard', async () => {
    const providers = listProviders();
    const configured = providers.filter((p) => p.configured);
    const availableModels = configured.reduce((s, p) => s + p.modelCount, 0);
    const agents = db.prepare('SELECT id, name, enabled, model, provider FROM agents ORDER BY id').all() as any[];
    const schedules = db.prepare('SELECT id, name, enabled, next_run_at, last_run_at FROM schedules ORDER BY next_run_at').all() as any[];
    const mcp = db.prepare('SELECT id, name, status, enabled, tools FROM mcp_servers ORDER BY id').all() as any[];
    const plugins = db.prepare('SELECT COUNT(*) AS installed, SUM(enabled) AS enabled FROM plugins').get() as any;
    const projects = db.prepare('SELECT status, COUNT(*) AS n FROM projects GROUP BY status').all() as any[];
    const tasks = db.prepare('SELECT status, COUNT(*) AS n FROM project_tasks GROUP BY status').all() as any[];
    const recentConversations = db
      .prepare('SELECT id, title, updated_at, provider, model FROM conversations ORDER BY updated_at DESC LIMIT 5')
      .all() as any[];
    const recentExecutions = db
      .prepare('SELECT id, agent_id, provider, model, status, started_at, latency_ms, tokens_in, tokens_out FROM agent_runs ORDER BY id DESC LIMIT 5')
      .all() as any[];
    const githubConnected = db.prepare("SELECT 1 AS x FROM connectors WHERE app = 'github' AND status = 'connected'").get();
    const github: any = { connected: Boolean(githubConnected), repos: [] };
    if (githubConnected) {
      const cached = db.prepare("SELECT value FROM github_cache WHERE key LIKE '/user/repos%' ORDER BY fetched_at DESC LIMIT 1").get() as
        | { value: string }
        | undefined;
      if (cached) {
        try {
          github.repos = (JSON.parse(cached.value) as any[]).slice(0, 5).map((r) => ({
            fullName: r.full_name,
            pushedAt: r.pushed_at,
            openIssues: r.open_issues_count,
            private: r.private,
          }));
        } catch {
          /* ignore */
        }
      }
    }
    const usage7 = db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS calls, SUM(tokens_in) AS tokens_in, SUM(tokens_out) AS tokens_out,
                SUM(cost) AS cost, SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS errors
         FROM usage_events WHERE created_at >= datetime('now', '-7 days') GROUP BY day ORDER BY day`,
      )
      .all() as any[];

    let dbSize = 0;
    try {
      dbSize = fs.statSync(path.join(env.dataDir, 'tron-ai.sqlite')).size;
    } catch {
      dbSize = 0;
    }

    return {
      aiActivity: (db.prepare('SELECT kind, provider, model, ok, latency_ms, tokens_in, tokens_out, created_at FROM usage_events ORDER BY id DESC LIMIT 15').all() as any[]).map((u) => ({
        kind: u.kind,
        provider: u.provider,
        model: u.model,
        ok: Boolean(u.ok),
        latencyMs: u.latency_ms,
        tokensIn: u.tokens_in,
        tokensOut: u.tokens_out,
        createdAt: u.created_at,
      })),
      connectedProviders: { count: configured.length, total: providers.length, list: configured.slice(0, 8).map((p) => ({ id: p.id, name: p.name, modelCount: p.modelCount })) },
      availableModels: { count: availableModels },
      activeAgents: { enabled: agents.filter((a) => a.enabled).length, total: agents.length, list: agents.filter((a) => a.enabled).slice(0, 6).map((a) => ({ id: a.id, name: a.name })) },
      scheduledTasks: {
        enabled: schedules.filter((s) => s.enabled).length,
        total: schedules.length,
        next: schedules.filter((s) => s.enabled && s.next_run_at).slice(0, 5).map((s) => ({ id: s.id, name: s.name, nextRunAt: s.next_run_at })),
      },
      memory: memoryStats(),
      mcpConnections: {
        total: mcp.length,
        connected: mcp.filter((m) => m.status === 'connected').length,
        list: mcp.slice(0, 6).map((m) => ({ id: m.id, name: m.name, status: m.status, toolCount: JSON.parse(m.tools || '[]').length })),
      },
      pluginStatus: { installed: plugins.installed ?? 0, enabled: plugins.enabled ?? 0 },
      githubActivity: github,
      projectsOverview: {
        active: projects.find((p) => p.status === 'active')?.n ?? 0,
        archived: projects.find((p) => p.status === 'archived')?.n ?? 0,
        tasks: {
          todo: tasks.find((t) => t.status === 'todo')?.n ?? 0,
          inProgress: tasks.find((t) => t.status === 'in_progress')?.n ?? 0,
          done: tasks.find((t) => t.status === 'done')?.n ?? 0,
        },
      },
      knowledgeBase: knowledgeStats(),
      usageAnalytics: usage7,
      recentConversations: recentConversations.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updated_at, provider: c.provider, model: c.model })),
      recentExecutions: recentExecutions.map((e) => ({ id: e.id, agentId: e.agent_id, provider: e.provider, model: e.model, status: e.status, startedAt: e.started_at, latencyMs: e.latency_ms, tokensIn: e.tokens_in, tokensOut: e.tokens_out })),
      systemHealth: {
        status: 'ok',
        uptimeSeconds: Math.round(process.uptime()),
        node: process.version,
        dbSizeBytes: dbSize,
        memoryRssBytes: process.memoryUsage().rss,
        time: now(),
      },
    };
  });

  // ---- Dashboard layout (which panels are enabled and in what order) ----
  const DEFAULT_PANELS = [
    'aiActivity', 'connectedProviders', 'availableModels', 'activeAgents', 'scheduledTasks', 'memory', 'mcpConnections',
    'pluginStatus', 'githubActivity', 'projectsOverview', 'knowledgeBase', 'usageAnalytics', 'recentConversations',
    'recentExecutions', 'systemHealth',
  ];
  app.get('/api/dashboard/layout', async () => {
    const row = db.prepare('SELECT panels, updated_at FROM dashboard_layout WHERE id = 1').get() as
      | { panels: string; updated_at: string }
      | undefined;
    if (!row) return { panels: DEFAULT_PANELS.map((id) => ({ id, enabled: true })), updatedAt: null };
    return { panels: JSON.parse(row.panels), updatedAt: row.updated_at };
  });
  app.put('/api/dashboard/layout', async (req, reply) => {
    const { panels } = (req.body ?? {}) as { panels?: { id: string; enabled: boolean }[] };
    if (!Array.isArray(panels)) return reply.code(400).send({ error: 'panels must be an array' });
    const known = new Set(DEFAULT_PANELS);
    const clean = panels.filter((p) => known.has(p.id)).map((p) => ({ id: p.id, enabled: Boolean(p.enabled) }));
    db.prepare(
      `INSERT INTO dashboard_layout (id, panels, updated_at) VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET panels = excluded.panels, updated_at = excluded.updated_at`,
    ).run(JSON.stringify(clean), now());
    return { ok: true, panels: clean };
  });

  // ---- Analytics ----
  app.get('/api/analytics', async (req) => {
    const days = Math.min(Math.max(Number((req.query as any).days ?? 30), 1), 365);
    const since = new Date(Date.now() - days * 86400_000).toISOString();
    const totals = db
      .prepare(
        `SELECT COUNT(*) AS calls, COALESCE(SUM(tokens_in),0) AS tokens_in, COALESCE(SUM(tokens_out),0) AS tokens_out,
                COALESCE(SUM(cost),0) AS cost, COALESCE(AVG(latency_ms),0) AS avg_latency, COALESCE(SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END),0) AS errors
         FROM usage_events WHERE created_at >= ?`,
      )
      .get(since) as any;
    const byDay = db
      .prepare(
        `SELECT substr(created_at,1,10) AS day, COUNT(*) AS calls, COALESCE(SUM(tokens_in),0) AS tokens_in, COALESCE(SUM(tokens_out),0) AS tokens_out,
                COALESCE(SUM(cost),0) AS cost, COALESCE(SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END),0) AS errors
         FROM usage_events WHERE created_at >= ? GROUP BY day ORDER BY day`,
      )
      .all(since) as any[];
    const byProvider = db
      .prepare(
        `SELECT COALESCE(provider,'unknown') AS provider, COUNT(*) AS calls, COALESCE(SUM(tokens_in),0) AS tokens_in,
                COALESCE(SUM(tokens_out),0) AS tokens_out, COALESCE(SUM(cost),0) AS cost
         FROM usage_events WHERE created_at >= ? GROUP BY provider ORDER BY calls DESC`,
      )
      .all(since) as any[];
    const byModel = db
      .prepare(
        `SELECT COALESCE(model,'unknown') AS model, COALESCE(provider,'unknown') AS provider, COUNT(*) AS calls,
                COALESCE(SUM(tokens_in),0) AS tokens_in, COALESCE(SUM(tokens_out),0) AS tokens_out, COALESCE(SUM(cost),0) AS cost
         FROM usage_events WHERE created_at >= ? GROUP BY model, provider ORDER BY calls DESC LIMIT 20`,
      )
      .all(since) as any[];
    const byKind = db
      .prepare('SELECT kind, COUNT(*) AS calls FROM usage_events WHERE created_at >= ? GROUP BY kind ORDER BY calls DESC')
      .all(since) as any[];
    const conversations = (db.prepare('SELECT COUNT(*) AS n FROM conversations').get() as any).n;
    const messages = (db.prepare('SELECT COUNT(*) AS n FROM messages').get() as any).n;
    const agentExecutions = (db.prepare('SELECT COUNT(*) AS n FROM agent_runs').get() as any).n;
    const scheduleRuns = (db.prepare('SELECT COUNT(*) AS n FROM schedule_runs').get() as any).n;
    const toolCalls = (db.prepare("SELECT COUNT(*) AS n FROM usage_events WHERE kind = 'tool'").get() as any).n;
    return {
      rangeDays: days,
      totals: {
        calls: totals.calls,
        tokensIn: totals.tokens_in,
        tokensOut: totals.tokens_out,
        cost: totals.cost,
        avgLatencyMs: totals.avg_latency ? Math.round(totals.avg_latency) : null,
        errors: totals.errors,
        conversations,
        messages,
        agentExecutions,
        scheduleRuns,
        toolCalls,
      },
      byDay,
      byProvider,
      byModel,
      byKind,
    };
  });
}
