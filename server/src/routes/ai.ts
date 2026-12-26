import type { FastifyInstance } from 'fastify';
import { db, now } from '../db.js';
import {
  listProviders,
  listModels,
  setProviderKey,
  removeProviderKey,
  testProvider,
  addCustomProvider,
  removeCustomProvider,
  listCustomProviders,
  models,
  getDefaultModel,
  setDefaultModel,
} from '../providers.js';
import { runAgent, historyFromMessages, getAgent } from '../runtime.js';
import type { RunEvent } from '../runtime.js';

function getConversation(id: number) {
  return db.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as any;
}

function mapMessage(m: any) {
  let meta: any = null;
  try {
    meta = m.meta ? JSON.parse(m.meta) : null;
  } catch {
    meta = null;
  }
  return { id: m.id, conversationId: m.conversation_id, role: m.role, text: m.text, meta, createdAt: m.created_at };
}

function startSse(reply: any): (e: RunEvent | Record<string, unknown>) => void {
  reply.hijack();
  reply.raw.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  return (e) => {
    try {
      reply.raw.write(`data: ${JSON.stringify(e)}\n\n`);
    } catch {
      /* client went away */
    }
  };
}

export async function aiRoutes(app: FastifyInstance) {
  // ---- Providers ----
  app.get('/api/providers', async () => ({ providers: listProviders(), custom: listCustomProviders() }));

  app.post('/api/providers/:id/key', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { apiKey } = (req.body ?? {}) as { apiKey?: string };
    if (!apiKey || apiKey.trim().length < 8) return reply.code(400).send({ error: 'A valid API key is required' });
    if (!models.getProvider(id)) return reply.code(404).send({ error: 'Unknown provider' });
    setProviderKey(id, apiKey.trim());
    return { ok: true };
  });

  app.delete('/api/providers/:id/key', async (req) => {
    removeProviderKey((req.params as any).id);
    return { ok: true };
  });

  app.post('/api/providers/:id/test', async (req) => testProvider((req.params as any).id));

  app.post('/api/providers/custom', async (req, reply) => {
    try {
      const body = (req.body ?? {}) as { id?: string; name?: string; baseUrl?: string; note?: string };
      if (!body.id || !body.baseUrl) return reply.code(400).send({ error: 'id and baseUrl are required' });
      const created = addCustomProvider({ id: body.id, name: body.name ?? body.id, baseUrl: body.baseUrl, note: body.note });
      return { ok: true, provider: created };
    } catch (err: any) {
      return reply.code(400).send({ error: err?.message ?? String(err) });
    }
  });

  app.delete('/api/providers/custom/:id', async (req) => {
    removeCustomProvider((req.params as any).id);
    return { ok: true };
  });

  app.post('/api/providers/custom/:id/refresh', async (req) => {
    const id = (req.params as any).id;
    try {
      const res: any = await models.refresh({ providers: [id] });
      const errors = res?.errors ? Array.from(res.errors.entries()) : [];
      return { ok: !errors.length, modelCount: models.getModels(id).length, errors: errors.map(([p, e]: any) => ({ provider: p, error: String(e?.message ?? e) })) };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? String(err) };
    }
  });

  // ---- Models ----
  app.get('/api/models', async (req) => {
    const { provider, q, configuredOnly } = req.query as { provider?: string; q?: string; configuredOnly?: string };
    let list = listModels({ provider, q });
    if (configuredOnly === '1') {
      const configured = new Set(listProviders().filter((p) => p.configured).map((p) => p.id));
      list = list.filter((m) => configured.has(m.provider));
    }
    return { models: list, total: list.length, default: getDefaultModel() };
  });

  app.put('/api/models/default', async (req, reply) => {
    const { provider, model } = (req.body ?? {}) as { provider?: string; model?: string };
    if (!provider || !model) return reply.code(400).send({ error: 'provider and model are required' });
    const m = models.getModel(provider, model);
    if (!m) return reply.code(404).send({ error: 'That model is not in the catalog' });
    setDefaultModel(provider, model);
    return { ok: true, default: { provider, model } };
  });

  // ---- Conversations ----
  app.get('/api/conversations', async (req) => {
    const { q, archived } = req.query as { q?: string; archived?: string };
    const rows = db.prepare('SELECT * FROM conversations ORDER BY updated_at DESC').all() as any[];
    const filtered = rows
      .filter((c) => (archived === '1' ? c.archived === 1 : true))
      .filter((c) => !q || c.title.toLowerCase().includes(q.toLowerCase()));
    return filtered.map((c) => ({
      id: c.id,
      title: c.title,
      agentId: c.agent_id,
      projectId: c.project_id,
      provider: c.provider,
      model: c.model,
      pinned: Boolean(c.pinned),
      archived: Boolean(c.archived),
      createdAt: c.created_at,
      updatedAt: c.updated_at,
      messageCount: (db.prepare('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ?').get(c.id) as any).n,
    }));
  });

  app.post('/api/conversations', async (req) => {
    const body = (req.body ?? {}) as any;
    const info = db
      .prepare(
        'INSERT INTO conversations (title, agent_id, project_id, provider, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(body.title || 'New conversation', body.agentId ?? null, body.projectId ?? null, body.provider ?? null, body.model ?? null, now(), now());
    const id = Number(info.lastInsertRowid);
    if (body.projectId) {
      db.prepare('INSERT OR IGNORE INTO project_conversations (project_id, conversation_id) VALUES (?, ?)').run(body.projectId, id);
    }
    return { id };
  });

  app.get('/api/conversations/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const c = getConversation(id);
    if (!c) return reply.code(404).send({ error: 'Conversation not found' });
    const messages = (db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id').all(id) as any[]).map(mapMessage);
    return {
      conversation: {
        id: c.id,
        title: c.title,
        agentId: c.agent_id,
        projectId: c.project_id,
        provider: c.provider,
        model: c.model,
        pinned: Boolean(c.pinned),
        archived: Boolean(c.archived),
        createdAt: c.created_at,
        updatedAt: c.updated_at,
      },
      messages,
    };
  });

  app.patch('/api/conversations/:id', async (req) => {
    const id = Number((req.params as any).id);
    const c = getConversation(id);
    if (!c) return { ok: false, error: 'Conversation not found' };
    const b = (req.body ?? {}) as any;
    db.prepare(
      `UPDATE conversations SET title = ?, archived = ?, pinned = ?, agent_id = ?, provider = ?, model = ?, project_id = ?, updated_at = ? WHERE id = ?`,
    ).run(
      b.title ?? c.title,
      b.archived === undefined ? c.archived : b.archived ? 1 : 0,
      b.pinned === undefined ? c.pinned : b.pinned ? 1 : 0,
      b.agentId === undefined ? c.agent_id : b.agentId,
      b.provider === undefined ? c.provider : b.provider,
      b.model === undefined ? c.model : b.model,
      b.projectId === undefined ? c.project_id : b.projectId,
      now(),
      id,
    );
    if (b.projectId) {
      db.prepare('INSERT OR IGNORE INTO project_conversations (project_id, conversation_id) VALUES (?, ?)').run(b.projectId, id);
    }
    return { ok: true };
  });

  app.delete('/api/conversations/:id', async (req) => {
    const id = Number((req.params as any).id);
    db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
    return { ok: true };
  });

  app.get('/api/conversations/:id/export', async (req, reply) => {
    const id = Number((req.params as any).id);
    const c = getConversation(id);
    if (!c) return reply.code(404).send({ error: 'Conversation not found' });
    const messages = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id').all(id) as any[];
    const md = [
      `# ${c.title}`,
      '',
      `_Exported from TRON AI on ${new Date().toISOString()}_`,
      '',
      ...messages.map((m) => `## ${m.role === 'user' ? 'You' : 'TRON AI'}\n\n${m.text}\n`),
    ].join('\n');
    reply.header('content-type', 'text/markdown; charset=utf-8');
    reply.header('content-disposition', `attachment; filename="conversation-${id}.md"`);
    return md;
  });

  // ---- Chat (streaming SSE) ----
  app.post('/api/chat', async (req, reply) => {
    const body = (req.body ?? {}) as {
      conversationId?: number;
      agentId?: number | null;
      provider?: string | null;
      model?: string | null;
      content?: string;
    };
    const content = (body.content ?? '').trim();
    if (!content) return reply.code(400).send({ error: 'Message content is required' });

    const configuredAny = listProviders().some((p) => p.configured);
    if (!configuredAny && !getDefaultModel()) {
      return reply.code(400).send({
        error: 'No AI provider is configured yet. Open AI Providers, add an API key for one provider, then choose a default model.',
      });
    }

    let conversation = body.conversationId ? getConversation(body.conversationId) : null;
    if (!conversation) {
      const info = db
        .prepare('INSERT INTO conversations (title, agent_id, provider, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(content.slice(0, 60) + (content.length > 60 ? '…' : ''), body.agentId ?? null, body.provider ?? null, body.model ?? null, now(), now());
      conversation = getConversation(Number(info.lastInsertRowid));
    }
    const convId: number = conversation.id;

    // Reject before streaming when nothing is configured, with a helpful message.
    const provider = body.provider ?? conversation.provider;
    const modelId = body.model ?? conversation.model;
    const history = (
      db.prepare('SELECT role, text, meta, created_at FROM messages WHERE conversation_id = ? ORDER BY id').all(convId) as any[]
    ).map((r) => ({ ...r, meta: r.meta }));

    const userInfo = db
      .prepare('INSERT INTO messages (conversation_id, role, text, created_at) VALUES (?, ?, ?, ?)')
      .run(convId, 'user', content, now());
    db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now(), convId);

    const send = startSse(reply);
    send({ type: 'meta', conversationId: convId, userMessageId: Number(userInfo.lastInsertRowid) });

    const controller = new AbortController();
    req.raw.on('close', () => controller.abort());

    try {
      const result = await runAgent({
        prompt: content,
        provider,
        model: modelId,
        agentId: body.agentId ?? conversation.agent_id,
        history: historyFromMessages(history),
        onEvent: send,
        signal: controller.signal,
      });
      const meta = {
        provider: result.provider,
        model: result.model,
        usage: result.usage,
        api: (result.assistantMessage as any)?.api ?? null,
        stopReason: (result.assistantMessage as any)?.stopReason ?? 'stop',
        toolCalls: result.toolCalls,
        latencyMs: result.latencyMs,
      };
      const info = db
        .prepare('INSERT INTO messages (conversation_id, role, text, meta, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(convId, 'assistant', result.text, JSON.stringify(meta), now());
      db.prepare('UPDATE conversations SET updated_at = ?, provider = ?, model = ? WHERE id = ?').run(now(), result.provider, result.model, convId);
      send({ type: 'saved', assistantMessageId: Number(info.lastInsertRowid), meta });
      send({ type: 'end' });
    } catch (err: any) {
      send({ type: 'error', text: err?.message ?? String(err) });
      send({ type: 'end' });
    }
    reply.raw.end();
  });

  // ---- Regenerate the last assistant reply ----
  app.post('/api/conversations/:id/regenerate', async (req, reply) => {
    const id = Number((req.params as any).id);
    const c = getConversation(id);
    if (!c) return reply.code(404).send({ error: 'Conversation not found' });
    const last = db.prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1").get(id) as any;
    if (!last) return reply.code(400).send({ error: 'Nothing to regenerate' });
    if (last.role === 'assistant') db.prepare('DELETE FROM messages WHERE id = ?').run(last.id);
    const messages = db.prepare('SELECT role, text, meta, created_at FROM messages WHERE conversation_id = ? ORDER BY id').all(id) as any[];
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return reply.code(400).send({ error: 'No user message to regenerate from' });
    const history = messages.slice(0, messages.lastIndexOf(lastUser));

    const send = startSse(reply);
    send({ type: 'meta', conversationId: id, regenerated: true });
    const controller = new AbortController();
    req.raw.on('close', () => controller.abort());
    try {
      const result = await runAgent({
        prompt: lastUser.text,
        provider: c.provider,
        model: c.model,
        agentId: c.agent_id,
        history: historyFromMessages(history),
        onEvent: send,
        signal: controller.signal,
      });
      const meta = { provider: result.provider, model: result.model, usage: result.usage, api: (result.assistantMessage as any)?.api ?? null, toolCalls: result.toolCalls, latencyMs: result.latencyMs };
      const info = db
        .prepare('INSERT INTO messages (conversation_id, role, text, meta, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, 'assistant', result.text, JSON.stringify(meta), now());
      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now(), id);
      send({ type: 'saved', assistantMessageId: Number(info.lastInsertRowid), meta });
      send({ type: 'end' });
    } catch (err: any) {
      send({ type: 'error', text: err?.message ?? String(err) });
      send({ type: 'end' });
    }
    reply.raw.end();
  });

  // ---- Edit a user message: update it and drop everything after it ----
  app.patch('/api/messages/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const { text } = (req.body ?? {}) as { text?: string };
    const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as any;
    if (!msg) return reply.code(404).send({ error: 'Message not found' });
    if (!text?.trim()) return reply.code(400).send({ error: 'Text is required' });
    db.prepare('UPDATE messages SET text = ? WHERE id = ?').run(text.trim(), id);
    db.prepare('DELETE FROM messages WHERE conversation_id = ? AND id > ?').run(msg.conversation_id, id);
    return { ok: true, conversationId: msg.conversation_id };
  });

  // ---- Agents (lightweight read for chat selectors) ----
  app.get('/api/agents/summary', async () => {
    const rows = db.prepare('SELECT id, name, description, provider, model, enabled, builtin FROM agents ORDER BY id').all() as any[];
    return rows.map((a) => ({ id: a.id, name: a.name, description: a.description, provider: a.provider, model: a.model, enabled: Boolean(a.enabled), builtin: Boolean(a.builtin) }));
  });

  // ---- Run an agent without a conversation (used by the agent detail page) ----
  app.post('/api/agents/:id/run', async (req, reply) => {
    const id = Number((req.params as any).id);
    const agent = getAgent(id);
    if (!agent) return reply.code(404).send({ error: 'Agent not found' });
    const { prompt } = (req.body ?? {}) as { prompt?: string };
    if (!prompt?.trim()) return reply.code(400).send({ error: 'Prompt is required' });
    const startedAt = now();
    const t0 = Date.now();
    const info = db
      .prepare('INSERT INTO agent_runs (agent_id, provider, model, status, prompt, started_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, agent.provider, agent.model, 'running', prompt, startedAt);
    const runId = Number(info.lastInsertRowid);
    try {
      const result = await runAgent({ prompt, agentId: id, provider: agent.provider, model: agent.model });
      db.prepare(
        'UPDATE agent_runs SET status = ?, output = ?, finished_at = ?, latency_ms = ?, tokens_in = ?, tokens_out = ?, cost = ?, provider = ?, model = ? WHERE id = ?',
      ).run('success', result.text, now(), result.latencyMs, result.usage.input, result.usage.output, result.usage.cost, result.provider, result.model, runId);
      return { ok: true, runId, output: result.text, usage: result.usage, provider: result.provider, model: result.model, latencyMs: Date.now() - t0 };
    } catch (err: any) {
      db.prepare('UPDATE agent_runs SET status = ?, error = ?, finished_at = ?, latency_ms = ? WHERE id = ?').run('error', err?.message ?? String(err), now(), Date.now() - t0, runId);
      return reply.code(500).send({ error: err?.message ?? String(err) });
    }
  });
}
