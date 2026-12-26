import type { FastifyInstance } from 'fastify';
import { db, now, audit } from '../db.js';
import { listMemories, createMemory, updateMemory, deleteMemory, memoryStats, MEMORY_CATEGORIES } from '../services/memory.js';
import {
  listSchedules,
  createSchedule,
  updateSchedule,
  deleteSchedule,
  listRuns,
  executeSchedule,
  getSchedule,
} from '../services/scheduler.js';

function mapAgent(a: any) {
  return {
    id: a.id,
    name: a.name,
    description: a.description,
    systemPrompt: a.system_prompt,
    provider: a.provider,
    model: a.model,
    runtime: a.runtime,
    enabled: Boolean(a.enabled),
    builtin: Boolean(a.builtin),
    skills: JSON.parse(a.skills || '[]'),
    mcpTools: JSON.parse(a.mcp_tools || '[]'),
    memoryAccess: Boolean(a.memory_access),
    permissions: JSON.parse(a.permissions || '{}'),
    createdAt: a.created_at,
    updatedAt: a.updated_at,
  };
}

export async function agentRoutes(app: FastifyInstance) {
  // ---- Agents ----
  app.get('/api/agents', async () => {
    const rows = db.prepare('SELECT * FROM agents ORDER BY id').all() as any[];
    return rows.map((a) => ({
      ...mapAgent(a),
      runCount: (db.prepare('SELECT COUNT(*) AS n FROM agent_runs WHERE agent_id = ?').get(a.id) as any).n,
    }));
  });

  app.post('/api/agents', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    if (!b.name?.trim()) return reply.code(400).send({ error: 'Agent name is required' });
    const info = db
      .prepare(
        `INSERT INTO agents (name, description, system_prompt, provider, model, runtime, enabled, skills, mcp_tools, memory_access, permissions, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        b.name.trim(),
        b.description ?? '',
        b.systemPrompt ?? '',
        b.provider ?? null,
        b.model ?? null,
        b.runtime ?? 'pi',
        b.enabled === false ? 0 : 1,
        JSON.stringify(b.skills ?? []),
        JSON.stringify(b.mcpTools ?? []),
        b.memoryAccess === false ? 0 : 1,
        JSON.stringify(b.permissions ?? { externalActions: false }),
        now(),
        now(),
      );
    audit('agent.create', String(info.lastInsertRowid), { name: b.name });
    return { id: Number(info.lastInsertRowid) };
  });

  app.get('/api/agents/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const a = db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as any;
    if (!a) return reply.code(404).send({ error: 'Agent not found' });
    const runs = (
      db.prepare('SELECT * FROM agent_runs WHERE agent_id = ? ORDER BY id DESC LIMIT 25').all(id) as any[]
    ).map((r) => ({
      id: r.id,
      status: r.status,
      prompt: r.prompt,
      output: r.output,
      error: r.error,
      provider: r.provider,
      model: r.model,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      latencyMs: r.latency_ms,
      tokensIn: r.tokens_in,
      tokensOut: r.tokens_out,
      cost: r.cost,
    }));
    const projects = db
      .prepare('SELECT p.id, p.name FROM projects p JOIN project_agents pa ON pa.project_id = p.id WHERE pa.agent_id = ?')
      .all(id);
    return { agent: mapAgent(a), runs, projects };
  });

  app.patch('/api/agents/:id', async (req) => {
    const id = Number((req.params as any).id);
    const a = db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as any;
    if (!a) return { ok: false, error: 'Agent not found' };
    const b = (req.body ?? {}) as any;
    db.prepare(
      `UPDATE agents SET name=?, description=?, system_prompt=?, provider=?, model=?, runtime=?, enabled=?, skills=?, mcp_tools=?,
       memory_access=?, permissions=?, updated_at=? WHERE id=?`,
    ).run(
      b.name ?? a.name,
      b.description ?? a.description,
      b.systemPrompt ?? a.system_prompt,
      b.provider === undefined ? a.provider : b.provider,
      b.model === undefined ? a.model : b.model,
      b.runtime ?? a.runtime,
      b.enabled === undefined ? a.enabled : b.enabled ? 1 : 0,
      JSON.stringify(b.skills ?? JSON.parse(a.skills || '[]')),
      JSON.stringify(b.mcpTools ?? JSON.parse(a.mcp_tools || '[]')),
      b.memoryAccess === undefined ? a.memory_access : b.memoryAccess ? 1 : 0,
      JSON.stringify(b.permissions ?? JSON.parse(a.permissions || '{}')),
      now(),
      id,
    );
    audit('agent.update', String(id));
    return { ok: true, agent: mapAgent(db.prepare('SELECT * FROM agents WHERE id = ?').get(id)) };
  });

  app.delete('/api/agents/:id', async (req) => {
    const id = Number((req.params as any).id);
    db.prepare('DELETE FROM agents WHERE id = ?').run(id);
    audit('agent.delete', String(id));
    return { ok: true };
  });

  app.post('/api/agents/:id/duplicate', async (req) => {
    const id = Number((req.params as any).id);
    const a = db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as any;
    if (!a) return { ok: false, error: 'Agent not found' };
    const info = db
      .prepare(
        `INSERT INTO agents (name, description, system_prompt, provider, model, runtime, enabled, builtin, skills, mcp_tools, memory_access, permissions, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
      )
      .run(`${a.name} copy`, a.description, a.system_prompt, a.provider, a.model, a.runtime, a.enabled, a.skills, a.mcp_tools, a.memory_access, a.permissions, now(), now());
    return { id: Number(info.lastInsertRowid) };
  });

  // ---- Memory ----
  app.get('/api/memory', async (req) => {
    const { category, q } = req.query as { category?: string; q?: string };
    return { memories: listMemories({ category, q }), categories: MEMORY_CATEGORIES, stats: memoryStats() };
  });

  app.post('/api/memory', async (req, reply) => {
    try {
      const b = (req.body ?? {}) as any;
      const id = createMemory({ title: b.title, description: b.description, category: b.category, content: b.content, source: b.source ?? 'manual' });
      return { id };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  app.patch('/api/memory/:id', async (req, reply) => {
    try {
      updateMemory(Number((req.params as any).id), (req.body ?? {}) as any);
      return { ok: true };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  app.delete('/api/memory/:id', async (req) => {
    deleteMemory(Number((req.params as any).id));
    return { ok: true };
  });

  app.get('/api/memory/export', async () => listMemories());

  // ---- Schedules ----
  app.get('/api/schedules', async () => listSchedules());

  app.post('/api/schedules', async (req, reply) => {
    try {
      const b = (req.body ?? {}) as any;
      const id = createSchedule({
        name: b.name,
        description: b.description,
        agentId: b.agentId ?? null,
        provider: b.provider ?? null,
        model: b.model ?? null,
        kind: b.kind,
        cron: b.cron ?? null,
        runAt: b.runAt ?? null,
        timezone: b.timezone,
        requiresConfirmation: Boolean(b.requiresConfirmation),
      });
      audit('schedule.create', String(id), { name: b.name });
      return { id, schedule: getSchedule(id) };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  app.patch('/api/schedules/:id', async (req, reply) => {
    try {
      const b = (req.body ?? {}) as any;
      const patch: any = {};
      if (b.name !== undefined) patch.name = b.name;
      if (b.description !== undefined) patch.description = b.description;
      if (b.agentId !== undefined) patch.agent_id = b.agentId;
      if (b.provider !== undefined) patch.provider = b.provider;
      if (b.model !== undefined) patch.model = b.model;
      if (b.kind !== undefined) patch.kind = b.kind;
      if (b.cron !== undefined) patch.cron = b.cron;
      if (b.runAt !== undefined) patch.run_at = b.runAt;
      if (b.timezone !== undefined) patch.timezone = b.timezone;
      if (b.enabled !== undefined) patch.enabled = b.enabled ? 1 : 0;
      if (b.requiresConfirmation !== undefined) patch.requiresConfirmation = b.requiresConfirmation;
      const updated = updateSchedule(Number((req.params as any).id), patch);
      return { ok: true, schedule: updated };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  app.delete('/api/schedules/:id', async (req) => {
    deleteSchedule(Number((req.params as any).id));
    audit('schedule.delete', (req.params as any).id);
    return { ok: true };
  });

  app.get('/api/schedules/:id/runs', async (req) => listRuns(Number((req.params as any).id)));

  app.post('/api/schedules/:id/run', async (req) => {
    const id = Number((req.params as any).id);
    audit('schedule.run', String(id));
    return executeSchedule(id, { manual: true });
  });

  // ---- Skills ----
  app.get('/api/skills', async () =>
    (db.prepare('SELECT * FROM skills ORDER BY installed DESC, name').all() as any[]).map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      version: s.version,
      source: s.source,
      permissions: JSON.parse(s.permissions || '[]'),
      runtimes: JSON.parse(s.runtimes || '[]'),
      instructions: s.instructions,
      installed: Boolean(s.installed),
      enabled: Boolean(s.enabled),
      createdAt: s.created_at,
    })),
  );

  app.post('/api/skills', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    if (!b.name?.trim()) return reply.code(400).send({ error: 'Skill name is required' });
    try {
      const info = db
        .prepare(
          `INSERT INTO skills (name, description, version, source, permissions, runtimes, instructions, installed, enabled, created_at, updated_at)
           VALUES (?, ?, ?, 'local', ?, ?, ?, 1, 1, ?, ?)`,
        )
        .run(b.name.trim().toLowerCase().replace(/\s+/g, '-'), b.description ?? '', b.version ?? '0.1.0', JSON.stringify(b.permissions ?? []), JSON.stringify(['pi']), b.instructions ?? '', now(), now());
      return { id: Number(info.lastInsertRowid) };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  app.patch('/api/skills/:id', async (req) => {
    const id = Number((req.params as any).id);
    const s = db.prepare('SELECT * FROM skills WHERE id = ?').get(id) as any;
    if (!s) return { ok: false, error: 'Skill not found' };
    const b = (req.body ?? {}) as any;
    db.prepare(
      'UPDATE skills SET description=?, version=?, permissions=?, instructions=?, installed=?, enabled=?, updated_at=? WHERE id=?',
    ).run(
      b.description ?? s.description,
      b.version ?? s.version,
      JSON.stringify(b.permissions ?? JSON.parse(s.permissions || '[]')),
      b.instructions ?? s.instructions,
      b.installed === undefined ? s.installed : b.installed ? 1 : 0,
      b.enabled === undefined ? s.enabled : b.enabled ? 1 : 0,
      now(),
      id,
    );
    return { ok: true };
  });

  app.delete('/api/skills/:id', async (req) => {
    db.prepare('DELETE FROM skills WHERE id = ?').run(Number((req.params as any).id));
    return { ok: true };
  });

  // ---- Plugins ----
  app.get('/api/plugins', async () =>
    (db.prepare('SELECT * FROM plugins ORDER BY category, name').all() as any[]).map((p) => {
      let instructions = '';
      try {
        instructions = JSON.parse(p.config || '{}').instructions ?? '';
      } catch {
        instructions = '';
      }
      return {
        id: p.id,
        name: p.name,
        category: p.category,
        description: p.description,
        source: p.source,
        permissions: JSON.parse(p.permissions || '[]'),
        installed: Boolean(p.installed),
        enabled: Boolean(p.enabled),
        instructions,
        updatedAt: p.updated_at,
      };
    }),
  );

  app.post('/api/plugins/:id/install', async (req) => {
    const id = Number((req.params as any).id);
    db.prepare('UPDATE plugins SET installed = 1, enabled = 1, updated_at = ? WHERE id = ?').run(now(), id);
    audit('plugin.install', String(id));
    return { ok: true };
  });

  app.post('/api/plugins/:id/uninstall', async (req) => {
    const id = Number((req.params as any).id);
    db.prepare('UPDATE plugins SET installed = 0, enabled = 0, updated_at = ? WHERE id = ?').run(now(), id);
    audit('plugin.uninstall', String(id));
    return { ok: true };
  });

  app.patch('/api/plugins/:id', async (req) => {
    const id = Number((req.params as any).id);
    const p = db.prepare('SELECT * FROM plugins WHERE id = ?').get(id) as any;
    if (!p) return { ok: false, error: 'Plugin not found' };
    const b = (req.body ?? {}) as any;
    const config = { ...JSON.parse(p.config || '{}'), ...(b.config ?? {}) };
    if (b.instructions !== undefined) config.instructions = b.instructions;
    db.prepare('UPDATE plugins SET enabled = ?, config = ?, updated_at = ? WHERE id = ?').run(
      b.enabled === undefined ? p.enabled : b.enabled ? 1 : 0,
      JSON.stringify(config),
      now(),
      id,
    );
    return { ok: true };
  });
}
