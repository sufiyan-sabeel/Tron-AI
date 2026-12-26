/**
 * TRON AI — standalone (on-device) API.
 *
 * When the app runs without a server (Android standalone build, or `?local=1`), this module replaces
 * `window.fetch` for every `/api/*` call. It answers from localStorage and calls the AI provider
 * directly from the device, so the whole interface works with no backend.
 *
 * Responses use the same JSON shapes as the TRON AI server, so the UI code is unchanged.
 */
import catalog from './catalog.json';
import { load, save, nextId, iso, seedLocalData, DEFAULT_SETTINGS, MEMORY_CATEGORIES } from './localStore';
import { streamModel, discoverModels, testProvider, setTimeouts, type ChatMsg, type ProviderConfig } from './localChat';
import { secureGet, secureSet, secureRemove } from './localSecure';

type Ctx = { params: string[]; query: URLSearchParams; body: any; signal?: AbortSignal };
type Handler = (ctx: Ctx) => Promise<Response> | Response;

interface RouteDef {
  method: string;
  regex: RegExp;
  keys: string[];
  handler: Handler;
}

const routes: RouteDef[] = [];

function route(method: string, pattern: string, handler: Handler): void {
  const keys: string[] = [];
  const regex = new RegExp(
    '^' +
      pattern.replace(/:([a-zA-Z]+)/g, (_m, k) => {
        keys.push(k);
        return '([^/]+)';
      }) +
      '$',
  );
  routes.push({ method, regex, keys, handler });
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}
function bad(message: string, status = 400): Response {
  return json({ error: message }, status);
}
function text(body: string, type = 'text/plain; charset=utf-8'): Response {
  return new Response(body, { status: 200, headers: { 'content-type': type } });
}

// ------------------------------------------------------------------ catalog helpers

interface CatalogModel {
  p: string;
  id: string;
  n: string;
  api: string;
  b: string;
  cw: number;
  mt: number;
  r: number;
  i: number;
  ci: number;
  co: number;
}

const CATALOG_MODELS = catalog.models as CatalogModel[];
const CATALOG_PROVIDERS = catalog.providers as { id: string; name: string }[];

interface CustomProvider {
  id: string;
  name: string;
  baseUrl: string;
  note?: string;
}

interface CustomModel {
  provider: string;
  id: string;
  name: string;
}

/** Provider ids that have a stored API key. The keys themselves live in secure storage, not in localStorage. */
function keyProviders(): string[] {
  return load<string[]>('keyProviders', []);
}
function getKey(provider: string): string | null {
  return secureGet(`ai.key.${provider}`);
}
function keys(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of keyProviders()) {
    const v = getKey(p);
    if (v) out[p] = v;
  }
  return out;
}
function setKey(provider: string, value: string): void {
  const list = keyProviders();
  if (!list.includes(provider)) {
    list.push(provider);
    save('keyProviders', list);
  }
  secureSet(`ai.key.${provider}`, value);
}
function removeKey(provider: string): void {
  save('keyProviders', keyProviders().filter((p) => p !== provider));
  secureRemove(`ai.key.${provider}`);
}
function customProviders(): CustomProvider[] {
  return load<CustomProvider[]>('customProviders', []);
}
function customModels(): CustomModel[] {
  return load<CustomModel[]>('customModels', []);
}
function defaultModel(): { provider: string; model: string } | null {
  return load<{ provider: string; model: string } | null>('defaultModel', null);
}

function modelView(m: CatalogModel) {
  return {
    provider: m.p,
    id: m.id,
    name: m.n,
    contextWindow: m.cw,
    maxTokens: m.mt,
    reasoning: Boolean(m.r),
    input: m.i === 2 ? ['text', 'image'] : ['text'],
    cost: { input: m.ci, output: m.co, cacheRead: 0, cacheWrite: 0 },
    api: m.api,
  };
}

function allModels(provider?: string): CatalogModel[] {
  const extra: CatalogModel[] = customModels().map((m) => ({
    p: m.provider,
    id: m.id,
    n: m.name || m.id,
    api: 'openai-completions',
    b: customProviders().find((c) => c.id === m.provider)?.baseUrl ?? '',
    cw: 0,
    mt: 0,
    r: 0,
    i: 1,
    ci: 0,
    co: 0,
  }));
  const list = [...CATALOG_MODELS, ...extra];
  return provider ? list.filter((m) => m.p === provider) : list;
}

function findModel(provider: string, id: string): CatalogModel | undefined {
  return allModels(provider).find((m) => m.id === id);
}

function configured(provider: string): boolean {
  const k = keys()[provider];
  if (k) return true;
  const c = customProviders().find((x) => x.id === provider);
  return Boolean(c && /localhost|127\.0\.0\.1/.test(c.baseUrl));
}

function providerConfig(provider: string, modelId: string): ProviderConfig {
  const m = findModel(provider, modelId);
  if (!m) throw new Error(`Unknown model ${provider}/${modelId}`);
  return { provider, api: m.api, baseUrl: m.b, apiKey: keys()[provider] ?? '' };
}

// ------------------------------------------------------------------ auth / settings / about

route('GET', '/api/auth/status', () => json({ authenticated: true, expiresAt: null, local: true }));
route('POST', '/api/auth/login', () => json({ ok: true }));
route('POST', '/api/auth/logout', () => json({ ok: true }));
route('POST', '/api/auth/password', () => bad('The standalone app has no login — there is no server-side password.', 400));
route('GET', '/api/auth/sessions', () => json([{ id: 'on-device', createdAt: iso(), expiresAt: iso(86400000 * 365), userAgent: 'TRON AI standalone' }]));
route('DELETE', '/api/auth/sessions/:prefix', () => json({ removed: 0 }));

function settings(): Record<string, any> {
  const stored = load<Record<string, any>>('settings', {});
  const merged: Record<string, any> = {};
  for (const [section, defaults] of Object.entries(DEFAULT_SETTINGS)) merged[section] = { ...defaults, ...(stored[section] ?? {}) };
  const d = defaultModel();
  if (d) merged.ai = { ...merged.ai, defaultProvider: d.provider, defaultModel: d.model };
  return merged;
}

route('GET', '/api/settings', () => json(settings()));
route('PATCH', '/api/settings', ({ body }) => {
  if (!body?.section || typeof body.value !== 'object') return bad('section and value are required');
  if (!(body.section in DEFAULT_SETTINGS)) return bad('Unknown settings section');
  const stored = load<Record<string, any>>('settings', {});
  stored[body.section] = { ...(stored[body.section] ?? {}), ...body.value };
  save('settings', stored);
  return json({ ok: true, section: stored[body.section] });
});

route('GET', '/api/about', () =>
  json({
    name: 'TRON AI',
    tagline: 'Intelligence, Unified.',
    productLine: 'Your Personal AI Operating System',
    creator: 'Umaiz Sufiyan',
    version: '0.3.1',
    build: { node: 'Android standalone', platform: navigator.platform || 'android', startedAt: Math.round(performance.now() / 1000) },
    architecture: [
      'Standalone build: the full interface runs inside the app, no server required',
      'Data: on-device storage (localStorage) — conversations, agents, memory, projects, knowledge',
      'AI providers: direct calls from the device to OpenAI-compatible and Anthropic endpoints',
      'Model catalog: bundled Pi model catalog (43 providers, 1762 models)',
    ],
    acknowledgements: [
      { name: 'OpenUltron', author: 'codeWithNitish01', license: 'Apache-2.0', url: 'https://github.com/codeWithNitish01/OpenUltron', note: 'Original assistant architecture that TRON AI is based on.' },
      { name: 'Antiagy', author: 'Umaiz Sufiyan', license: 'GPL-3.0', url: 'https://github.com/sufiyan-sabeel/Antiagy', note: 'Provider presets and connection patterns.' },
      { name: 'Pi', author: 'earendil-works', license: 'MIT', url: 'https://github.com/earendil-works/pi', note: 'Model catalog data (@earendil-works/pi-ai).' },
    ],
    license: 'Apache-2.0',
    repository: 'https://github.com/sufiyan-sabeel/Tron-AI',
    docs: 'README.md',
  }),
);

// ------------------------------------------------------------------ notifications / audit / search

interface NotificationRow {
  id: number;
  title: string;
  body: string;
  level: string;
  read: boolean;
  createdAt: string;
}
function notifications(): NotificationRow[] {
  return load<NotificationRow[]>('notifications', []);
}
function notify(title: string, body = '', level = 'info'): void {
  const list = notifications();
  list.unshift({ id: nextId('notifications'), title, body, level, read: false, createdAt: iso() });
  save('notifications', list.slice(0, 100));
}

route('GET', '/api/notifications', () => json(notifications()));
route('POST', '/api/notifications/:id/read', ({ params }) => {
  save('notifications', notifications().map((n) => (n.id === Number(params[0]) ? { ...n, read: true } : n)));
  return json({ ok: true });
});
route('POST', '/api/notifications/read-all', () => {
  save('notifications', notifications().map((n) => ({ ...n, read: true })));
  return json({ ok: true });
});
route('GET', '/api/audit', ({ query }) => {
  const limit = Math.min(Number(query.get('limit') ?? 100), 300);
  return json(load<any[]>('audit', []).slice(-limit).reverse());
});
function audit(action: string, target?: string, detail?: unknown): void {
  const list = load<any[]>('audit', []);
  list.push({ id: nextId('audit'), actor: 'on-device', action, target: target ?? null, detail: detail ? JSON.stringify(detail) : null, createdAt: iso() });
  save('audit', list.slice(-300));
}

route('GET', '/api/search', ({ query }) => {
  const q = (query.get('q') ?? '').trim().toLowerCase();
  if (!q) return json({ conversations: [], projects: [], agents: [], memories: [], documents: [] });
  const has = (s: string) => s.toLowerCase().includes(q);
  return json({
    conversations: load<any[]>('conversations', []).filter((c) => has(c.title)).slice(0, 10).map((c) => ({ id: c.id, title: c.title, updated_at: c.updatedAt })),
    projects: load<any[]>('projects', []).filter((p) => has(p.name) || has(p.description ?? '')).slice(0, 10),
    agents: load<any[]>('agents', []).filter((a) => has(a.name) || has(a.description ?? '')).slice(0, 10),
    memories: load<any[]>('memories', []).filter((m) => has(m.title) || has(m.content ?? '')).slice(0, 10),
    documents: load<any[]>('knowledgeDocuments', []).filter((d) => has(d.name)).slice(0, 10),
  });
});

// ------------------------------------------------------------------ dashboard / analytics

const DEFAULT_PANELS = [
  'aiActivity', 'connectedProviders', 'availableModels', 'activeAgents', 'scheduledTasks', 'memory', 'mcpConnections',
  'pluginStatus', 'githubActivity', 'projectsOverview', 'knowledgeBase', 'usageAnalytics', 'recentConversations',
  'recentExecutions', 'systemHealth',
];

route('GET', '/api/dashboard/layout', () => {
  const panels = load<{ id: string; enabled: boolean }[] | null>('dashboardLayout', null);
  return json({ panels: panels ?? DEFAULT_PANELS.map((id) => ({ id, enabled: true })), updatedAt: panels ? iso() : null });
});
route('PUT', '/api/dashboard/layout', ({ body }) => {
  if (!Array.isArray(body?.panels)) return bad('panels must be an array');
  const known = new Set(DEFAULT_PANELS);
  const clean = body.panels.filter((p: any) => known.has(p.id)).map((p: any) => ({ id: p.id, enabled: Boolean(p.enabled) }));
  save('dashboardLayout', clean);
  return json({ ok: true, panels: clean });
});

function storageBytes(): number {
  try {
    let bytes = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) ?? '';
      bytes += k.length + (localStorage.getItem(k) ?? '').length;
    }
    return bytes;
  } catch {
    return 0;
  }
}

route('GET', '/api/dashboard', () => {
  const provs = providerViews();
  const conf = provs.filter((p) => p.configured);
  const agents = load<any[]>('agents', []);
  const schedules = load<any[]>('schedules', []);
  const mcp = load<any[]>('mcpServers', []);
  const plugins = load<any[]>('plugins', []);
  const projects = load<any[]>('projects', []);
  const tasks = load<any[]>('projectTasks', []);
  const usage = load<any[]>('usage', []);
  const convs = load<any[]>('conversations', []);
  const runs = load<any[]>('agentRuns', []);
  const kb = knowledgeStats();
  const mem = memoryStats();
  const github = load<any>('github', null);

  const byDay: Record<string, any> = {};
  for (const u of usage) {
    const day = (u.createdAt ?? '').slice(0, 10);
    if (!day) continue;
    byDay[day] = byDay[day] ?? { day, calls: 0, tokens_in: 0, tokens_out: 0, cost: 0, errors: 0 };
    byDay[day].calls += 1;
    byDay[day].tokens_in += u.tokensIn ?? 0;
    byDay[day].tokens_out += u.tokensOut ?? 0;
    byDay[day].cost += u.cost ?? 0;
    if (u.ok === false) byDay[day].errors += 1;
  }
  const days = Object.values(byDay).sort((a, b) => a.day.localeCompare(b.day)).slice(-7);

  return json({
    aiActivity: usage.slice(-15).reverse().map((u) => ({ kind: u.kind, provider: u.provider, model: u.model, ok: u.ok !== false, latencyMs: u.latencyMs ?? null, tokensIn: u.tokensIn ?? 0, tokensOut: u.tokensOut ?? 0, createdAt: u.createdAt })),
    connectedProviders: { count: conf.length, total: provs.length, list: conf.slice(0, 8).map((p) => ({ id: p.id, name: p.name, modelCount: p.modelCount })) },
    availableModels: { count: conf.reduce((s, p) => s + p.modelCount, 0) },
    activeAgents: { enabled: agents.filter((a) => a.enabled).length, total: agents.length, list: agents.filter((a) => a.enabled).slice(0, 6).map((a) => ({ id: a.id, name: a.name })) },
    scheduledTasks: {
      enabled: schedules.filter((s) => s.enabled).length,
      total: schedules.length,
      next: schedules.filter((s) => s.enabled && s.nextRunAt).sort((a, b) => String(a.nextRunAt).localeCompare(String(b.nextRunAt))).slice(0, 5).map((s) => ({ id: s.id, name: s.name, nextRunAt: s.nextRunAt })),
    },
    memory: mem,
    mcpConnections: { total: mcp.length, connected: mcp.filter((m) => m.status === 'connected').length, list: mcp.slice(0, 6).map((m) => ({ id: m.id, name: m.name, status: m.status, toolCount: (m.tools ?? []).length })) },
    pluginStatus: { installed: plugins.filter((p) => p.installed).length, enabled: plugins.filter((p) => p.enabled).length },
    githubActivity: github && secureGet('github.token') ? { connected: true, repos: (github.repos ?? []).slice(0, 5).map((r: any) => ({ fullName: r.fullName, pushedAt: r.pushedAt, openIssues: r.openIssues })) } : { connected: false, repos: [] },
    projectsOverview: {
      active: projects.filter((p) => p.status === 'active').length,
      archived: projects.filter((p) => p.status === 'archived').length,
      tasks: {
        todo: tasks.filter((t) => t.status === 'todo').length,
        inProgress: tasks.filter((t) => t.status === 'in_progress').length,
        done: tasks.filter((t) => t.status === 'done').length,
      },
    },
    knowledgeBase: kb,
    usageAnalytics: days,
    recentConversations: [...convs].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 5).map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt, provider: c.provider, model: c.model })),
    recentExecutions: runs.slice(-5).reverse().map((r) => ({ id: r.id, agentId: r.agentId, provider: r.provider, model: r.model, status: r.status, startedAt: r.startedAt, latencyMs: r.latencyMs, tokensIn: r.tokensIn ?? 0, tokensOut: r.tokensOut ?? 0 })),
    systemHealth: { status: 'ok', uptimeSeconds: Math.round(performance.now() / 1000), node: 'on-device', dbSizeBytes: storageBytes(), memoryRssBytes: (performance as any).memory?.usedJSHeapSize ?? 0, time: iso() },
  });
});

route('GET', '/api/analytics', ({ query }) => {
  const days = Math.min(Math.max(Number(query.get('days') ?? 30), 1), 365);
  const since = Date.now() - days * 86400000;
  const usage = load<any[]>('usage', []).filter((u) => Date.parse(u.createdAt) >= since);
  const byDay: Record<string, any> = {};
  const byProvider: Record<string, any> = {};
  const byModel: Record<string, any> = {};
  const byKind: Record<string, number> = {};
  for (const u of usage) {
    const day = u.createdAt.slice(0, 10);
    byDay[day] = byDay[day] ?? { day, calls: 0, tokens_in: 0, tokens_out: 0, cost: 0, errors: 0 };
    byDay[day].calls++; byDay[day].tokens_in += u.tokensIn ?? 0; byDay[day].tokens_out += u.tokensOut ?? 0; byDay[day].cost += u.cost ?? 0;
    if (u.ok === false) byDay[day].errors++;
    const p = u.provider ?? 'unknown';
    byProvider[p] = byProvider[p] ?? { provider: p, calls: 0, tokens_in: 0, tokens_out: 0, cost: 0 };
    byProvider[p].calls++; byProvider[p].tokens_in += u.tokensIn ?? 0; byProvider[p].tokens_out += u.tokensOut ?? 0; byProvider[p].cost += u.cost ?? 0;
    const key = `${u.provider ?? 'unknown'}/${u.model ?? 'unknown'}`;
    byModel[key] = byModel[key] ?? { model: u.model ?? 'unknown', provider: p, calls: 0, tokens_in: 0, tokens_out: 0, cost: 0 };
    byModel[key].calls++; byModel[key].tokens_in += u.tokensIn ?? 0; byModel[key].tokens_out += u.tokensOut ?? 0; byModel[key].cost += u.cost ?? 0;
    byKind[u.kind ?? 'chat'] = (byKind[u.kind ?? 'chat'] ?? 0) + 1;
  }
  const latencies = usage.map((u) => u.latencyMs).filter((x) => typeof x === 'number');
  return json({
    rangeDays: days,
    totals: {
      calls: usage.length,
      tokensIn: usage.reduce((s, u) => s + (u.tokensIn ?? 0), 0),
      tokensOut: usage.reduce((s, u) => s + (u.tokensOut ?? 0), 0),
      cost: usage.reduce((s, u) => s + (u.cost ?? 0), 0),
      avgLatencyMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
      errors: usage.filter((u) => u.ok === false).length,
      conversations: load<any[]>('conversations', []).length,
      messages: load<any[]>('messages', []).length,
      agentExecutions: load<any[]>('agentRuns', []).length,
      scheduleRuns: load<any[]>('scheduleRuns', []).length,
      toolCalls: 0,
    },
    byDay: Object.values(byDay).sort((a, b) => a.day.localeCompare(b.day)),
    byProvider: Object.values(byProvider).sort((a, b) => b.calls - a.calls),
    byModel: Object.values(byModel).sort((a, b) => b.calls - a.calls).slice(0, 20),
    byKind: Object.entries(byKind).map(([kind, calls]) => ({ kind, calls })),
  });
});

// ------------------------------------------------------------------ providers & models

function providerViews() {
  const custom = customProviders();
  const base = CATALOG_PROVIDERS.map((p) => ({ id: p.id, name: p.name, builtin: true }));
  for (const c of custom) base.push({ id: c.id, name: c.name, builtin: false } as any);
  return base.map((p: any) => ({
    id: p.id,
    name: p.name,
    configured: configured(p.id),
    builtin: p.builtin,
    modelCount: allModels(p.id).length,
    baseUrl: custom.find((c) => c.id === p.id)?.baseUrl,
    note: custom.find((c) => c.id === p.id)?.note,
  }));
}

route('GET', '/api/providers', () => json({ providers: providerViews(), custom: customProviders() }));

route('POST', '/api/providers/:id/key', ({ params, body }) => {
  const id = params[0];
  const apiKey = (body?.apiKey ?? '').trim();
  if (apiKey.length < 8) return bad('A valid API key is required');
  setKey(id, apiKey);
  audit('provider.key.set', id);
  return json({ ok: true });
});

route('DELETE', '/api/providers/:id/key', ({ params }) => {
  removeKey(params[0]);
  audit('provider.key.remove', params[0]);
  return json({ ok: true });
});

route('POST', '/api/providers/:id/test', async ({ params }) => {
  const id = params[0];
  const key = keys()[id] ?? '';
  const c = customProviders().find((x) => x.id === id);
  let baseUrl = c?.baseUrl;
  if (!baseUrl) {
    const first = allModels(id).find((m) => m.b);
    baseUrl = first?.b;
  }
  if (!baseUrl) return json({ ok: false, error: 'No endpoint URL known for this provider' });
  const res = await testProvider(baseUrl, key);
  return json(res.ok ? { ok: true, source: 'stored key' } : { ok: false, error: res.error });
});

route('POST', '/api/providers/custom', ({ body }) => {
  const id = String(body?.id ?? '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
  if (!id) return bad('Provider id is required');
  if (CATALOG_PROVIDERS.some((p) => p.id === id)) return bad('That id is used by a built-in provider');
  if (!/^https?:\/\//.test(String(body?.baseUrl ?? ''))) return bad('Base URL must start with http:// or https://');
  const list = customProviders().filter((p) => p.id !== id);
  list.push({ id, name: String(body.name ?? id).trim() || id, baseUrl: String(body.baseUrl).replace(/\/$/, ''), note: body.note });
  save('customProviders', list);
  return json({ ok: true, provider: { id, name: body.name, baseUrl: body.baseUrl } });
});

route('DELETE', '/api/providers/custom/:id', ({ params }) => {
  save('customProviders', customProviders().filter((p) => p.id !== params[0]));
  save('customModels', customModels().filter((m) => m.provider !== params[0]));
  removeKey(params[0]);
  return json({ ok: true });
});

route('POST', '/api/providers/custom/:id/refresh', async ({ params }) => {
  const c = customProviders().find((x) => x.id === params[0]);
  if (!c) return json({ ok: false, error: 'Unknown custom provider' });
  try {
    const ids = await discoverModels(c.baseUrl, keys()[c.id] ?? '');
    const others = customModels().filter((m) => m.provider !== c.id);
    save('customModels', [...others, ...ids.slice(0, 500).map((id) => ({ provider: c.id, id, name: id }))]);
    return json({ ok: true, modelCount: ids.length, errors: [] });
  } catch (err: any) {
    return json({ ok: false, error: err?.message ?? String(err), modelCount: 0, errors: [] });
  }
});

route('GET', '/api/models', ({ query }) => {
  const provider = query.get('provider') ?? '';
  const q = (query.get('q') ?? '').toLowerCase();
  const configuredOnly = query.get('configuredOnly') === '1';
  let list = allModels(provider || undefined).filter((m) => !q || m.id.toLowerCase().includes(q) || m.n.toLowerCase().includes(q));
  if (configuredOnly) list = list.filter((m) => configured(m.p));
  return json({ models: list.map(modelView), total: list.length, default: defaultModel() });
});

route('PUT', '/api/models/default', ({ body }) => {
  const { provider, model } = body ?? {};
  if (!provider || !model) return bad('provider and model are required');
  if (!findModel(provider, model)) return bad('That model is not in the catalog', 404);
  save('defaultModel', { provider, model });
  audit('ai.defaultModel', `${provider}/${model}`);
  return json({ ok: true, default: { provider, model } });
});

// ------------------------------------------------------------------ conversations

interface ConversationRow {
  id: number;
  title: string;
  agentId: number | null;
  projectId: number | null;
  provider: string | null;
  model: string | null;
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

function conversations(): ConversationRow[] {
  return load<ConversationRow[]>('conversations', []);
}
function messages(): any[] {
  return load<any[]>('messages', []);
}
function convView(c: ConversationRow, messageCount?: number) {
  return { ...c, messageCount: messageCount ?? messages().filter((m) => m.conversationId === c.id).length };
}

route('GET', '/api/conversations', ({ query }) => {
  const q = (query.get('q') ?? '').toLowerCase();
  const archived = query.get('archived') === '1';
  return json(
    conversations()
      .filter((c) => (archived ? c.archived : true))
      .filter((c) => !q || c.title.toLowerCase().includes(q))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .map((c) => convView(c)),
  );
});

route('POST', '/api/conversations', ({ body }) => {
  const list = conversations();
  const row: ConversationRow = {
    id: nextId('conversations'),
    title: body?.title || 'New conversation',
    agentId: body?.agentId ?? null,
    projectId: body?.projectId ?? null,
    provider: body?.provider ?? null,
    model: body?.model ?? null,
    pinned: false,
    archived: false,
    createdAt: iso(),
    updatedAt: iso(),
  };
  list.push(row);
  save('conversations', list);
  if (row.projectId) linkConversation(row.projectId, row.id);
  return json({ id: row.id });
});

route('GET', '/api/conversations/:id', ({ params }) => {
  const id = Number(params[0]);
  const c = conversations().find((x) => x.id === id);
  if (!c) return bad('Conversation not found', 404);
  return json({ conversation: c, messages: messages().filter((m) => m.conversationId === id).sort((a, b) => a.id - b.id) });
});

route('PATCH', '/api/conversations/:id', ({ params, body }) => {
  const id = Number(params[0]);
  const list = conversations();
  const c = list.find((x) => x.id === id);
  if (!c) return json({ ok: false, error: 'Conversation not found' });
  Object.assign(c, {
    title: body?.title ?? c.title,
    archived: body?.archived === undefined ? c.archived : Boolean(body.archived),
    pinned: body?.pinned === undefined ? c.pinned : Boolean(body.pinned),
    agentId: body?.agentId === undefined ? c.agentId : body.agentId,
    provider: body?.provider === undefined ? c.provider : body.provider,
    model: body?.model === undefined ? c.model : body.model,
    projectId: body?.projectId === undefined ? c.projectId : body.projectId,
    updatedAt: iso(),
  });
  save('conversations', list);
  if (body?.projectId) linkConversation(Number(body.projectId), id);
  return json({ ok: true });
});

route('DELETE', '/api/conversations/:id', ({ params }) => {
  const id = Number(params[0]);
  save('conversations', conversations().filter((c) => c.id !== id));
  save('messages', messages().filter((m) => m.conversationId !== id));
  return json({ ok: true });
});

route('GET', '/api/conversations/:id/export', ({ params }) => {
  const id = Number(params[0]);
  const c = conversations().find((x) => x.id === id);
  if (!c) return bad('Conversation not found', 404);
  const list = messages().filter((m) => m.conversationId === id).sort((a, b) => a.id - b.id);
  const md = [
    `# ${c.title}`,
    '',
    `_Exported from TRON AI on ${new Date().toISOString()}_`,
    '',
    ...list.map((m) => `## ${m.role === 'user' ? 'You' : 'TRON AI'}\n\n${m.text}\n`),
  ].join('\n');
  return text(md, 'text/markdown; charset=utf-8');
});

route('PATCH', '/api/messages/:id', ({ params, body }) => {
  const id = Number(params[0]);
  const list = messages();
  const msg = list.find((m) => m.id === id);
  if (!msg) return bad('Message not found', 404);
  if (!body?.text?.trim()) return bad('Text is required');
  msg.text = String(body.text).trim();
  save('messages', list.filter((m) => !(m.conversationId === msg.conversationId && m.id > id)));
  return json({ ok: true, conversationId: msg.conversationId });
});

// ------------------------------------------------------------------ chat (streaming)

function recordUsage(u: { kind: string; provider?: string; model?: string; agentId?: number | null; tokensIn?: number; tokensOut?: number; cost?: number; latencyMs?: number; ok?: boolean; detail?: string | null }) {
  const list = load<any[]>('usage', []);
  list.push({ id: nextId('usage'), ...u, createdAt: iso() });
  save('usage', list.slice(-500));
}

function costFor(provider: string, modelId: string, input: number, output: number): number {
  const m = findModel(provider, modelId);
  if (!m) return 0;
  return (input * m.ci + output * m.co) / 1_000_000;
}

function systemPromptFor(agentId: number | null, userText: string): string {
  const agents = load<any[]>('agents', []);
  const agent = agentId ? agents.find((a) => a.id === agentId) : null;
  const parts: string[] = [];
  parts.push(agent?.systemPrompt?.trim() || 'You are TRON AI, a precise and helpful personal AI assistant. Answer clearly, use Markdown, and say so when you are unsure.');
  if (agent) {
    parts.push(`\n\nYour agent profile: ${agent.name}. ${agent.description}`);
    if (agent.memoryAccess) {
      const memories = load<any[]>('memories', []).filter((m) => m.enabled).slice(-20);
      if (memories.length) parts.push('\n\n<memory>\nFacts the user asked you to remember:\n' + memories.map((m) => `- [${m.category}] ${m.title}${m.content ? `: ${m.content}` : ''}`).join('\n') + '\n</memory>');
    }
    const skills = load<any[]>('skills', []).filter((s) => s.enabled && (agent.skills ?? []).includes(s.name));
    if (skills.length) parts.push('\n\n<skills>\n' + skills.map((s) => `## ${s.name}\n${s.instructions}`).join('\n\n') + '\n</skills>');
  }
  const plugins = load<any[]>('plugins', []).filter((p) => p.installed && p.enabled);
  if (plugins.length) parts.push('\n\n<plugins>\n' + plugins.map((p) => p.instructions).join('\n') + '\n</plugins>');

  // Retrieval-augmented context from the on-device knowledge base.
  const hits = searchKnowledge(userText, 4);
  if (hits.length) {
    parts.push(
      '\n\n<knowledge>\nRelevant passages from the user\'s knowledge base. Cite the document name when you use them:\n' +
        hits.map((h, i) => `[${i + 1}] ${h.documentName} (chunk ${h.chunkIndex + 1})\n${h.text}`).join('\n\n---\n\n') +
        '\n</knowledge>',
    );
  }
  parts.push(`\n\nCurrent date and time: ${new Date().toISOString()}.`);
  return parts.join('');
}

function sseResponse(run: (send: (e: any) => void, signal: AbortSignal) => Promise<void>, outerSignal?: AbortSignal): Response {
  const encoder = new TextEncoder();
  const controller = new AbortController();
  outerSignal?.addEventListener('abort', () => controller.abort());
  const stream = new ReadableStream({
    start(streamController) {
      const send = (e: any) => {
        try {
          streamController.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          /* stream closed */
        }
      };
      run(send, controller.signal)
        .catch((err: any) => send({ type: 'error', text: err?.message ?? String(err) }))
        .finally(() => {
          send({ type: 'end' });
          try {
            streamController.close();
          } catch {
            /* already closed */
          }
        });
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

async function runChatTurn(opts: {
  conversation: ConversationRow;
  prompt: string;
  agentId: number | null;
  provider: string | null;
  model: string | null;
  history: ChatMsg[];
  send: (e: any) => void;
  signal: AbortSignal;
}): Promise<void> {
  const { conversation, prompt, send, signal } = opts;
  const d = defaultModel();
  const provider = opts.provider ?? conversation.provider ?? d?.provider ?? null;
  const model = opts.model ?? conversation.model ?? d?.model ?? null;
  if (!provider || !model) {
    throw new Error('No AI model is configured yet. Open AI Providers, add an API key for one provider, then choose a default model.');
  }
  const cfg = providerConfig(provider, model);
  const started = Date.now();
  const messages: ChatMsg[] = [{ role: 'system', content: systemPromptFor(opts.agentId, prompt) }, ...opts.history, { role: 'user', content: prompt }];

  let text = '';
  try {
    const res = await streamModel(cfg, model, messages, (delta) => {
      text += delta;
      send({ type: 'text_delta', delta });
    }, signal);
    const cost = costFor(provider, model, res.input, res.output);
    const meta = { provider, model, usage: { input: res.input, output: res.output, cost }, api: cfg.api, stopReason: res.cancelled ? 'aborted' : 'stop', toolCalls: [], latencyMs: Date.now() - started };
    const list = messages;
    void list;
    const msgList = load<any[]>('messages', []);
    const assistantId = nextId('messages');
    msgList.push({ id: assistantId, conversationId: conversation.id, role: 'assistant', text: res.text || text, meta, createdAt: iso() });
    save('messages', msgList);
    const convList = conversations();
    const conv = convList.find((c) => c.id === conversation.id);
    if (conv) {
      conv.updatedAt = iso();
      conv.provider = provider;
      conv.model = model;
      save('conversations', convList);
    }
    recordUsage({ kind: 'chat', provider, model, agentId: opts.agentId, tokensIn: res.input, tokensOut: res.output, cost, latencyMs: Date.now() - started, ok: true });
    send({ type: 'saved', assistantMessageId: assistantId, meta });
  } catch (err: any) {
    recordUsage({ kind: 'chat', provider, model, agentId: opts.agentId, latencyMs: Date.now() - started, ok: false, detail: err?.message });
    send({ type: 'error', text: err?.message ?? String(err) });
  }
}

route('POST', '/api/chat', ({ body, signal }) => {
  const content = String(body?.content ?? '').trim();
  if (!content) return bad('Message content is required');
  const d = defaultModel();
  const configuredAny = providerViews().some((p) => p.configured);
  if (!configuredAny && !d) return bad('No AI provider is configured yet. Open AI Providers, add an API key for one provider, then choose a default model.');

  let conversation: ConversationRow | undefined;
  if (body?.conversationId) conversation = conversations().find((c) => c.id === Number(body.conversationId));
  if (!conversation) {
    const list = conversations();
    conversation = {
      id: nextId('conversations'),
      title: content.slice(0, 60) + (content.length > 60 ? '…' : ''),
      agentId: body?.agentId ?? null,
      projectId: null,
      provider: body?.provider ?? null,
      model: body?.model ?? null,
      pinned: false,
      archived: false,
      createdAt: iso(),
      updatedAt: iso(),
    };
    list.push(conversation);
    save('conversations', list);
  }
  const convId = conversation.id;
  const history = messages().filter((m) => m.conversationId === convId).sort((a, b) => a.id - b.id).map((m) => ({ role: m.role, content: m.text })) as ChatMsg[];
  const msgList = messages();
  const userId = nextId('messages');
  msgList.push({ id: userId, conversationId: convId, role: 'user', text: content, meta: null, createdAt: iso() });
  save('messages', msgList);

  return sseResponse(async (send, innerSignal) => {
    send({ type: 'meta', conversationId: convId, userMessageId: userId });
    await runChatTurn({
      conversation: conversation!,
      prompt: content,
      agentId: body?.agentId ?? conversation!.agentId ?? null,
      provider: body?.provider ?? null,
      model: body?.model ?? null,
      history,
      send,
      signal: innerSignal,
    });
  }, signal);
});

route('POST', '/api/conversations/:id/regenerate', ({ params, signal }) => {
  const id = Number(params[0]);
  const conversation = conversations().find((c) => c.id === id);
  if (!conversation) return bad('Conversation not found', 404);
  let list = messages().filter((m) => m.conversationId === id).sort((a, b) => a.id - b.id);
  if (!list.length) return bad('Nothing to regenerate');
  if (list[list.length - 1].role === 'assistant') list = list.slice(0, -1);
  const lastUser = [...list].reverse().find((m) => m.role === 'user');
  if (!lastUser) return bad('No user message to regenerate from');
  const history = list.slice(0, list.indexOf(lastUser)).map((m) => ({ role: m.role, content: m.text })) as ChatMsg[];
  save('messages', messages().filter((m) => m.conversationId !== id || m.id <= lastUser.id));

  return sseResponse(async (send, innerSignal) => {
    send({ type: 'meta', conversationId: id, regenerated: true });
    await runChatTurn({ conversation, prompt: lastUser.text, agentId: conversation.agentId, provider: conversation.provider, model: conversation.model, history, send, signal: innerSignal });
  }, signal);
});

// ------------------------------------------------------------------ agents

function agentView(a: any, runCount = 0) {
  return { ...a, runCount };
}

route('GET', '/api/agents/summary', () =>
  json(load<any[]>('agents', []).map((a) => ({ id: a.id, name: a.name, description: a.description, provider: a.provider, model: a.model, enabled: a.enabled, builtin: a.builtin }))),
);

route('GET', '/api/agents', () => {
  const runs = load<any[]>('agentRuns', []);
  return json(load<any[]>('agents', []).map((a) => agentView(a, runs.filter((r) => r.agentId === a.id).length)));
});

route('POST', '/api/agents', ({ body }) => {
  if (!body?.name?.trim()) return bad('Agent name is required');
  const list = load<any[]>('agents', []);
  const row = {
    id: nextId('agents'),
    name: body.name.trim(),
    description: body.description ?? '',
    systemPrompt: body.systemPrompt ?? '',
    provider: body.provider ?? null,
    model: body.model ?? null,
    runtime: body.runtime ?? 'on-device',
    enabled: body.enabled !== false,
    builtin: false,
    skills: body.skills ?? [],
    mcpTools: body.mcpTools ?? [],
    memoryAccess: body.memoryAccess !== false,
    permissions: body.permissions ?? { externalActions: false },
    createdAt: iso(),
    updatedAt: iso(),
  };
  list.push(row);
  save('agents', list);
  audit('agent.create', String(row.id), { name: row.name });
  return json({ id: row.id });
});

route('GET', '/api/agents/:id', ({ params }) => {
  const id = Number(params[0]);
  const a = load<any[]>('agents', []).find((x) => x.id === id);
  if (!a) return bad('Agent not found', 404);
  const runs = load<any[]>('agentRuns', []).filter((r) => r.agentId === id).slice(-25).reverse();
  const projects = load<any[]>('projectAgents', []).filter((pa) => pa.agentId === id).map((pa) => {
    const p = load<any[]>('projects', []).find((x) => x.id === pa.projectId);
    return p ? { id: p.id, name: p.name } : null;
  }).filter(Boolean);
  return json({ agent: agentView(a, runs.length), runs, projects });
});

route('PATCH', '/api/agents/:id', ({ params, body }) => {
  const id = Number(params[0]);
  const list = load<any[]>('agents', []);
  const a = list.find((x) => x.id === id);
  if (!a) return json({ ok: false, error: 'Agent not found' });
  Object.assign(a, body ?? {}, { id, updatedAt: iso() });
  save('agents', list);
  return json({ ok: true, agent: a });
});

route('DELETE', '/api/agents/:id', ({ params }) => {
  const id = Number(params[0]);
  save('agents', load<any[]>('agents', []).filter((a) => a.id !== id));
  return json({ ok: true });
});

route('POST', '/api/agents/:id/duplicate', ({ params }) => {
  const id = Number(params[0]);
  const list = load<any[]>('agents', []);
  const a = list.find((x) => x.id === id);
  if (!a) return json({ ok: false, error: 'Agent not found' });
  const copy = { ...a, id: nextId('agents'), name: `${a.name} copy`, builtin: false, createdAt: iso(), updatedAt: iso() };
  list.push(copy);
  save('agents', list);
  return json({ id: copy.id });
});

route('POST', '/api/agents/:id/run', async ({ params, body }) => {
  const id = Number(params[0]);
  const agent = load<any[]>('agents', []).find((x) => x.id === id);
  if (!agent) return bad('Agent not found', 404);
  const prompt = String(body?.prompt ?? '').trim();
  if (!prompt) return bad('Prompt is required');
  const started = Date.now();
  const d = defaultModel();
  const provider = agent.provider ?? d?.provider;
  const model = agent.model ?? d?.model;
  try {
    const cfg = providerConfig(provider, model);
    const res = await streamModel(cfg, model, [{ role: 'system', content: systemPromptFor(id, prompt) }, { role: 'user', content: prompt }], () => undefined);
    const cost = costFor(provider, model, res.input, res.output);
    const runs = load<any[]>('agentRuns', []);
    const runId = nextId('agentRuns');
    runs.push({ id: runId, agentId: id, provider, model, status: 'success', prompt, output: res.text, startedAt: iso(-(Date.now() - started)), finishedAt: iso(), latencyMs: Date.now() - started, tokensIn: res.input, tokensOut: res.output, cost });
    save('agentRuns', runs.slice(-200));
    recordUsage({ kind: 'agent', provider, model, agentId: id, tokensIn: res.input, tokensOut: res.output, cost, latencyMs: Date.now() - started, ok: true });
    return json({ ok: true, runId, output: res.text, usage: { input: res.input, output: res.output, cost }, provider, model, latencyMs: Date.now() - started });
  } catch (err: any) {
    return bad(err?.message ?? String(err), 500);
  }
});

// ------------------------------------------------------------------ memory

function memoryStats() {
  const list = load<any[]>('memories', []);
  const byCategory: Record<string, number> = {};
  for (const m of list) byCategory[m.category] = (byCategory[m.category] ?? 0) + 1;
  return { total: list.length, enabled: list.filter((m) => m.enabled).length, byCategory };
}

const SECRET_PATTERNS = [/sk-[a-zA-Z0-9]{16,}/, /ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/, /AIza[0-9A-Za-z_-]{30,}/, /\b(api[_-]?key|password|passwd|secret|token)\s*[:=]\s*\S{6,}/i];
function containsSecret(text: string): boolean {
  return SECRET_PATTERNS.some((p) => p.test(text));
}

route('GET', '/api/memory', ({ query }) => {
  const category = query.get('category') ?? '';
  const q = (query.get('q') ?? '').toLowerCase();
  const list = load<any[]>('memories', [])
    .filter((m) => !category || m.category === category)
    .filter((m) => !q || m.title.toLowerCase().includes(q) || (m.content ?? '').toLowerCase().includes(q))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return json({ memories: list, categories: MEMORY_CATEGORIES, stats: memoryStats() });
});

route('POST', '/api/memory', ({ body }) => {
  if (!body?.title?.trim()) return bad('Title is required');
  if (containsSecret(`${body.title} ${body.description ?? ''} ${body.content ?? ''}`)) {
    return bad('This looks like it contains a secret (API key, password or token). Secrets are never stored as memories.');
  }
  const list = load<any[]>('memories', []);
  const row = {
    id: nextId('memories'),
    title: String(body.title).trim(),
    description: body.description ?? '',
    category: MEMORY_CATEGORIES.includes(body.category) ? body.category : 'saved_knowledge',
    content: body.content ?? '',
    source: body.source ?? 'manual',
    enabled: true,
    createdAt: iso(),
    updatedAt: iso(),
  };
  list.push(row);
  save('memories', list);
  return json({ id: row.id });
});

route('PATCH', '/api/memory/:id', ({ params, body }) => {
  const id = Number(params[0]);
  const list = load<any[]>('memories', []);
  const m = list.find((x) => x.id === id);
  if (!m) return bad('Memory not found', 404);
  if (containsSecret(`${body?.title ?? m.title} ${body?.description ?? m.description} ${body?.content ?? m.content}`)) {
    return bad('This looks like it contains a secret (API key, password or token). Secrets are never stored as memories.');
  }
  Object.assign(m, body ?? {}, { id, updatedAt: iso() });
  save('memories', list);
  return json({ ok: true });
});

route('DELETE', '/api/memory/:id', ({ params }) => {
  save('memories', load<any[]>('memories', []).filter((m) => m.id !== Number(params[0])));
  return json({ ok: true });
});

route('GET', '/api/memory/export', () => json(load<any[]>('memories', [])));

// ------------------------------------------------------------------ schedules

function computeNextRun(kind: string, cron: string | null, runAt: string | null): string | null {
  const now = Date.now();
  if (kind === 'once') {
    if (!runAt) return null;
    const t = Date.parse(runAt);
    return t > now ? new Date(t).toISOString() : null;
  }
  if (kind === 'daily' || kind === 'weekly') {
    const d = new Date();
    d.setHours(9, 0, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    if (kind === 'weekly') {
      while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
    }
    return d.toISOString();
  }
  // custom cron: only the "every N minutes" pattern is supported on-device
  const every = /^\*\/(\d+)\s+\*\s+\*\s+\*\s+\*$/.exec(cron ?? '');
  if (every) return new Date(now + Number(every[1]) * 60000).toISOString();
  return null;
}

route('GET', '/api/schedules', () => json(load<any[]>('schedules', []).slice().reverse()));

route('POST', '/api/schedules', ({ body }) => {
  if (!body?.name?.trim()) return bad('Task name is required');
  const kind = body.kind ?? 'daily';
  if (kind === 'custom' && !/^\*\/(\d+)\s+\*\s+\*\s+\*\s+\*$/.test(body.cron ?? '')) {
    return bad('On-device scheduling supports daily, weekly, one-time, and “*/N * * * *” custom intervals.');
  }
  const list = load<any[]>('schedules', []);
  const row = {
    id: nextId('schedules'),
    name: String(body.name).trim(),
    description: body.description ?? '',
    agentId: body.agentId ?? null,
    provider: body.provider ?? null,
    model: body.model ?? null,
    kind,
    cron: body.cron ?? null,
    runAt: body.runAt ?? null,
    timezone: body.timezone ?? 'Asia/Kolkata',
    enabled: true,
    requiresConfirmation: Boolean(body.requiresConfirmation),
    lastRunAt: null,
    nextRunAt: computeNextRun(kind, body.cron ?? null, body.runAt ?? null),
    createdAt: iso(),
    updatedAt: iso(),
  };
  list.push(row);
  save('schedules', list);
  return json({ id: row.id, schedule: row });
});

route('PATCH', '/api/schedules/:id', ({ params, body }) => {
  const id = Number(params[0]);
  const list = load<any[]>('schedules', []);
  const s = list.find((x) => x.id === id);
  if (!s) return bad('Schedule not found', 404);
  Object.assign(s, body ?? {}, { id, updatedAt: iso() });
  s.nextRunAt = s.enabled ? computeNextRun(s.kind, s.cron, s.runAt) : null;
  save('schedules', list);
  return json({ ok: true, schedule: s });
});

route('DELETE', '/api/schedules/:id', ({ params }) => {
  save('schedules', load<any[]>('schedules', []).filter((s) => s.id !== Number(params[0])));
  return json({ ok: true });
});

route('GET', '/api/schedules/:id/runs', ({ params }) =>
  json(load<any[]>('scheduleRuns', []).filter((r) => r.scheduleId === Number(params[0])).slice().reverse()),
);

route('POST', '/api/schedules/:id/run', async ({ params }) => {
  const id = Number(params[0]);
  const list = load<any[]>('schedules', []);
  const s = list.find((x) => x.id === id);
  if (!s) return bad('Schedule not found', 404);
  const d = defaultModel();
  const provider = s.provider ?? d?.provider;
  const model = s.model ?? d?.model;
  const runs = load<any[]>('scheduleRuns', []);
  const runId = nextId('scheduleRuns');
  const startedAt = iso();
  try {
    const cfg = providerConfig(provider, model);
    const res = await streamModel(cfg, model, [{ role: 'system', content: systemPromptFor(s.agentId, s.description || s.name) }, { role: 'user', content: s.description || s.name }], () => undefined);
    runs.push({ id: runId, scheduleId: id, startedAt, finishedAt: iso(), status: 'success', output: res.text, error: null });
    save('scheduleRuns', runs.slice(-200));
    s.lastRunAt = iso();
    s.nextRunAt = s.enabled ? computeNextRun(s.kind, s.cron, s.runAt) : null;
    save('schedules', list);
    notify(`Scheduled task "${s.name}" finished`, res.text.slice(0, 200));
    recordUsage({ kind: 'schedule', provider, model, tokensIn: res.input, tokensOut: res.output, ok: true });
    return json({ ok: true, output: res.text });
  } catch (err: any) {
    runs.push({ id: runId, scheduleId: id, startedAt, finishedAt: iso(), status: 'error', output: null, error: err?.message ?? String(err) });
    save('scheduleRuns', runs.slice(-200));
    notify(`Scheduled task "${s.name}" failed`, err?.message ?? String(err), 'error');
    return json({ ok: false, error: err?.message ?? String(err) });
  }
});

// ------------------------------------------------------------------ skills & plugins

route('GET', '/api/skills', () => json(load<any[]>('skills', []).slice().sort((a, b) => Number(b.installed) - Number(a.installed) || a.name.localeCompare(b.name))));

route('POST', '/api/skills', ({ body }) => {
  if (!body?.name?.trim()) return bad('Skill name is required');
  const list = load<any[]>('skills', []);
  const name = String(body.name).trim().toLowerCase().replace(/\s+/g, '-');
  if (list.some((s) => s.name === name)) return bad('A skill with that name already exists');
  const row = { id: nextId('skills'), name, description: body.description ?? '', version: body.version ?? '0.1.0', source: 'local', permissions: body.permissions ?? [], runtimes: ['on-device'], instructions: body.instructions ?? '', installed: true, enabled: true, createdAt: iso() };
  list.push(row);
  save('skills', list);
  return json({ id: row.id });
});

route('PATCH', '/api/skills/:id', ({ params, body }) => {
  const id = Number(params[0]);
  const list = load<any[]>('skills', []);
  const s = list.find((x) => x.id === id);
  if (!s) return json({ ok: false, error: 'Skill not found' });
  Object.assign(s, body ?? {}, { id });
  save('skills', list);
  return json({ ok: true });
});

route('DELETE', '/api/skills/:id', ({ params }) => {
  save('skills', load<any[]>('skills', []).filter((s) => s.id !== Number(params[0])));
  return json({ ok: true });
});

route('GET', '/api/plugins', () => json(load<any[]>('plugins', [])));

route('POST', '/api/plugins/:id/install', ({ params }) => {
  const list = load<any[]>('plugins', []);
  const p = list.find((x) => x.id === Number(params[0]));
  if (p) { p.installed = true; p.enabled = true; p.updatedAt = iso(); save('plugins', list); }
  return json({ ok: true });
});
route('POST', '/api/plugins/:id/uninstall', ({ params }) => {
  const list = load<any[]>('plugins', []);
  const p = list.find((x) => x.id === Number(params[0]));
  if (p) { p.installed = false; p.enabled = false; p.updatedAt = iso(); save('plugins', list); }
  return json({ ok: true });
});
route('PATCH', '/api/plugins/:id', ({ params, body }) => {
  const list = load<any[]>('plugins', []);
  const p = list.find((x) => x.id === Number(params[0]));
  if (!p) return json({ ok: false, error: 'Plugin not found' });
  Object.assign(p, body ?? {}, { id: p.id, updatedAt: iso() });
  save('plugins', list);
  return json({ ok: true });
});

// ------------------------------------------------------------------ MCP (direct, on-device)

route('GET', '/api/mcp', () => json(load<any[]>('mcpServers', [])));

route('POST', '/api/mcp', ({ body }) => {
  if (!body?.name?.trim() || !body?.url?.trim()) return bad('name and url are required');
  if (!/^https?:\/\//.test(body.url)) return bad('MCP server URL must start with http:// or https://');
  const list = load<any[]>('mcpServers', []);
  const id = nextId('mcpServers');
  const row = { id, name: body.name.trim(), url: body.url.trim(), transport: 'http', authType: body.token ? 'bearer' : 'none', hasToken: Boolean(body.token), enabled: true, status: 'unknown', lastCheckedAt: null, lastError: null, tools: [], createdAt: iso() };
  list.push(row);
  save('mcpServers', list);
  if (body.token) secureSet(`mcp.token.${id}`, String(body.token));
  return json({ id: row.id });
});

route('DELETE', '/api/mcp/:id', ({ params }) => {
  save('mcpServers', load<any[]>('mcpServers', []).filter((s) => s.id !== Number(params[0])));
  secureRemove(`mcp.token.${params[0]}`);
  return json({ ok: true });
});

route('PATCH', '/api/mcp/:id', ({ params, body }) => {
  const list = load<any[]>('mcpServers', []);
  const s = list.find((x) => x.id === Number(params[0]));
  if (!s) return json({ ok: false, error: 'MCP server not found' });
  if (body?.enabled !== undefined) s.enabled = Boolean(body.enabled);
  if (body?.tool && body?.toolEnabled !== undefined) {
    const t = (s.tools ?? []).find((x: any) => x.name === body.tool);
    if (t) t.enabled = Boolean(body.toolEnabled);
  }
  save('mcpServers', list);
  return json({ ok: true });
});

async function mcpRpc(server: any, method: string, params: Record<string, unknown>, sessionId?: string): Promise<any> {
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  const token = secureGet(`mcp.token.${server.id}`);
  if (token) headers.authorization = `Bearer ${token}`;
  if (sessionId) headers['mcp-session-id'] = sessionId;
  const id = Math.floor(Math.random() * 1e9);
  const res = await fetch(server.url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
  const newSession = res.headers.get('mcp-session-id') ?? sessionId;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('text/event-stream')) {
    const raw = await res.text();
    for (const frame of raw.split('\n\n')) {
      const data = frame.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
      if (!data) continue;
      try {
        const msg = JSON.parse(data);
        if (msg.id === id) return { msg, sessionId: newSession };
      } catch { /* ignore */ }
    }
    throw new Error('MCP server closed the stream without a response');
  }
  return { msg: await res.json(), sessionId: newSession };
}

async function mcpCall(server: any, method: string, params: Record<string, unknown> = {}) {
  const init = await mcpRpc(server, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'tron-ai-android', version: '0.3.0' } });
  if (init.msg?.error) throw new Error(init.msg.error.message ?? 'MCP initialize failed');
  const out = await mcpRpc(server, method, params, init.sessionId);
  if (out.msg?.error) throw new Error(out.msg.error.message ?? 'MCP error');
  return out.msg.result;
}

route('POST', '/api/mcp/:id/connect', async ({ params }) => {
  const list = load<any[]>('mcpServers', []);
  const s = list.find((x) => x.id === Number(params[0]));
  if (!s) return bad('MCP server not found', 404);
  try {
    const result = await mcpCall(s, 'tools/list');
    const previous = s.tools ?? [];
    s.tools = (result?.tools ?? []).map((t: any) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, enabled: previous.find((p: any) => p.name === t.name)?.enabled ?? true }));
    s.status = 'connected';
    s.lastCheckedAt = iso();
    s.lastError = null;
    save('mcpServers', list);
    return json({ ok: true, tools: s.tools });
  } catch (err: any) {
    s.status = 'error';
    s.lastCheckedAt = iso();
    s.lastError = err?.message ?? String(err);
    save('mcpServers', list);
    return json({ ok: false, error: s.lastError });
  }
});

route('POST', '/api/mcp/:id/disconnect', ({ params }) => {
  const list = load<any[]>('mcpServers', []);
  const s = list.find((x) => x.id === Number(params[0]));
  if (s) { s.status = 'disconnected'; s.tools = []; save('mcpServers', list); }
  return json({ ok: true });
});

route('POST', '/api/mcp/:id/tools/:tool/call', async ({ params, body }) => {
  const server = load<any[]>('mcpServers', []).find((x) => x.id === Number(params[0]));
  if (!server) return bad('MCP server not found', 404);
  try {
    const result = await mcpCall(server, 'tools/call', { name: params[1], arguments: body?.arguments ?? {} });
    return json({ ok: true, result });
  } catch (err: any) {
    return bad(err?.message ?? String(err), 400);
  }
});

// ------------------------------------------------------------------ connectors & GitHub (direct)

const CONNECTOR_DEFS = [
  { app: 'github', name: 'GitHub', category: 'Development', description: 'Repositories, branches, commits, issues, pull requests, workflow runs and activity. Read-only.', pricing: 'Free for public and private repositories. The authenticated REST API allows 5,000 requests per hour per user.', cost: 'free', auth: 'token', scopes: [], docsUrl: 'https://docs.github.com/en/rest', envKeys: [] },
  { app: 'google-drive', name: 'Google Drive', category: 'Storage', description: 'List and search files in your Drive. Read-only scope.', pricing: 'Free with any Google account. 15 GB shared across Drive, Gmail and Photos.', cost: 'free', auth: 'oauth', scopes: [], docsUrl: 'https://developers.google.com/drive/api/reference/rest/v3', envKeys: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET'] },
  { app: 'gmail', name: 'Gmail', category: 'Communication', description: 'Read your recent mail and search messages. Read-only.', pricing: 'Free with a Google account. The Gmail API has a free daily quota.', cost: 'free', auth: 'oauth', scopes: [], docsUrl: 'https://developers.google.com/gmail/api/reference/rest', envKeys: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET'] },
  { app: 'google-calendar', name: 'Google Calendar', category: 'Calendar', description: 'Read upcoming events from your primary calendar.', pricing: 'Free with a Google account.', cost: 'free', auth: 'oauth', scopes: [], docsUrl: 'https://developers.google.com/calendar/api/v3/reference', envKeys: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET'] },
  { app: 'discord', name: 'Discord', category: 'Communication', description: 'See your Discord account and servers.', pricing: 'Free. OAuth2 access and bot accounts cost nothing.', cost: 'free', auth: 'oauth', scopes: [], docsUrl: 'https://discord.com/developers/docs/reference', envKeys: ['DISCORD_OAUTH_CLIENT_ID', 'DISCORD_OAUTH_CLIENT_SECRET'] },
];

route('GET', '/api/connectors', () => {
  const gh = load<any>('github', null);
  const connected = Boolean(gh && secureGet('github.token'));
  return json(
    CONNECTOR_DEFS.map((c) => ({
      ...c,
      status: c.app === 'github' && connected ? 'connected' : 'disconnected',
      account: c.app === 'github' ? gh?.login ?? null : null,
      connectedAt: c.app === 'github' ? gh?.connectedAt ?? null : null,
      scopesGranted: [],
      oauthConfigured: false,
    })),
  );
});

route('POST', '/api/connectors/:app/oauth/start', () => bad('Google and Discord sign-in needs the TRON AI server (OAuth redirect). On the phone you can connect GitHub with a personal access token.', 400));

route('POST', '/api/connectors/github/token', async ({ body }) => {
  const token = String(body?.token ?? '').trim();
  if (!token) return bad('Token is required');
  try {
    const res = await fetch('https://api.github.com/user', { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' } });
    if (!res.ok) return bad(`GitHub rejected the token (HTTP ${res.status})`);
    const user = await res.json();
    secureSet('github.token', token);
    save('github', { login: user.login, connectedAt: iso(), repos: [] });
    return json({ ok: true, account: user.login });
  } catch (err: any) {
    return bad(err?.message ?? String(err));
  }
});

route('POST', '/api/connectors/:app/disconnect', ({ params }) => {
  if (params[0] === 'github') {
    save('github', null);
    secureRemove('github.token');
  }
  return json({ ok: true });
});

async function ghFetch(path: string): Promise<any> {
  const token = secureGet('github.token');
  if (!token) throw new Error('GitHub is not connected. Connect it in Connectors.');
  const res = await fetch(`https://api.github.com${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.message ?? `GitHub API error (HTTP ${res.status})`);
  }
  return res.json();
}

route('GET', '/api/github/account', async () => {
  try {
    const u = await ghFetch('/user');
    return json({ login: u.login, name: u.name, avatarUrl: u.avatar_url });
  } catch (err: any) {
    return bad(err.message, 400);
  }
});

const mapRepo = (r: any) => ({ id: r.id, name: r.name, fullName: r.full_name, description: r.description, private: r.private, defaultBranch: r.default_branch, language: r.language, stars: r.stargazers_count ?? 0, openIssues: r.open_issues_count ?? 0, pushedAt: r.pushed_at, updatedAt: r.updated_at, htmlUrl: r.html_url });

route('GET', '/api/github/repos', async ({ query }) => {
  try {
    const q = query.get('q');
    if (q) {
      const res = await ghFetch(`/search/repositories?q=${encodeURIComponent(q)}&sort=updated&per_page=30`);
      return json({ repos: (res.items ?? []).map(mapRepo) });
    }
    const repos = await ghFetch('/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member');
    const gh = load<any>('github', null);
    if (gh) { gh.repos = repos.slice(0, 20).map((r: any) => ({ fullName: r.full_name, pushedAt: r.pushed_at, openIssues: r.open_issues_count })); save('github', gh); }
    return json({ repos: repos.map(mapRepo) });
  } catch (err: any) {
    return bad(err.message, 400);
  }
});

route('GET', '/api/github/repos/:owner/:repo', async ({ params }) => {
  try {
    const r = await ghFetch(`/repos/${params[0]}/${params[1]}`);
    return json({ repo: { ...mapRepo(r), forks: r.forks_count, watchers: r.subscribers_count, license: r.license?.spdx_id ?? null, visibility: r.visibility, createdAt: r.created_at, cloneUrl: r.clone_url, topics: r.topics ?? [] } });
  } catch (err: any) {
    return bad(err.message, 400);
  }
});

route('GET', '/api/github/repos/:owner/:repo/:section', async ({ params }) => {
  const base = `/repos/${params[0]}/${params[1]}`;
  try {
    switch (params[2]) {
      case 'branches': {
        const rows = await ghFetch(`${base}/branches?per_page=50`);
        return json({ branches: rows.map((b: any) => ({ name: b.name, protected: b.protected, sha: b.commit?.sha?.slice(0, 7) })) });
      }
      case 'commits': {
        const rows = await ghFetch(`${base}/commits?per_page=30`);
        return json({ commits: rows.map((c: any) => ({ sha: c.sha.slice(0, 7), message: (c.commit?.message ?? '').split('\n')[0], author: c.commit?.author?.name ?? c.author?.login ?? 'unknown', date: c.commit?.author?.date ?? null, url: c.html_url })) });
      }
      case 'issues': {
        const rows = await ghFetch(`${base}/issues?state=all&per_page=40`);
        return json({ issues: rows.filter((i: any) => !i.pull_request).map((i: any) => ({ number: i.number, title: i.title, state: i.state, author: i.user?.login ?? 'unknown', labels: (i.labels ?? []).map((l: any) => (typeof l === 'string' ? l : l.name)), createdAt: i.created_at, comments: i.comments, url: i.html_url })) });
      }
      case 'pulls': {
        const rows = await ghFetch(`${base}/pulls?state=all&per_page=30`);
        return json({ pulls: rows.map((p: any) => ({ number: p.number, title: p.title, state: p.state, draft: p.draft, merged: Boolean(p.merged_at), author: p.user?.login ?? 'unknown', head: p.head?.ref, base: p.base?.ref, createdAt: p.created_at, updatedAt: p.updated_at, url: p.html_url })) });
      }
      case 'workflows': {
        const res = await ghFetch(`${base}/actions/runs?per_page=15`).catch(() => ({ workflow_runs: [] }));
        return json({ workflows: (res.workflow_runs ?? []).map((w: any) => ({ id: w.id, name: w.name, status: w.status, conclusion: w.conclusion, branch: w.head_branch, event: w.event, createdAt: w.created_at, updatedAt: w.updated_at, url: w.html_url })) });
      }
      case 'activity': {
        const rows = await ghFetch(`${base}/events?per_page=30`);
        return json({ activity: rows.map((e: any) => ({ id: e.id, type: e.type, actor: e.actor?.login ?? 'unknown', createdAt: e.created_at, detail: e.payload?.ref ?? e.payload?.action ?? e.payload?.issue?.title ?? '' })) });
      }
      default:
        return bad('Unknown GitHub section', 404);
    }
  } catch (err: any) {
    return bad(err.message, 400);
  }
});

route('GET', '/api/connectors/:provider/files', () => bad('Google Drive needs the TRON AI server', 400));
route('GET', '/api/connectors/gmail/messages', () => bad('Gmail needs the TRON AI server', 400));
route('GET', '/api/connectors/google-calendar/events', () => bad('Google Calendar needs the TRON AI server', 400));
route('GET', '/api/connectors/discord/me', () => bad('Discord needs the TRON AI server', 400));

// ------------------------------------------------------------------ projects

function projectView(p: any) {
  const tasks = load<any[]>('projectTasks', []).filter((t) => t.projectId === p.id);
  const done = tasks.filter((t) => t.status === 'done').length;
  return {
    ...p,
    taskCounts: { total: tasks.length, done, todo: tasks.filter((t) => t.status === 'todo').length, inProgress: tasks.filter((t) => t.status === 'in_progress').length },
    progress: tasks.length ? Math.round((done / tasks.length) * 100) : 0,
  };
}

route('GET', '/api/projects', ({ query }) => {
  const status = query.get('status');
  return json(load<any[]>('projects', []).filter((p) => !status || p.status === status).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).map(projectView));
});

route('POST', '/api/projects', ({ body }) => {
  if (!body?.name?.trim()) return bad('Project name is required');
  const list = load<any[]>('projects', []);
  const row = { id: nextId('projects'), name: body.name.trim(), description: body.description ?? '', status: 'active', color: body.color ?? '#D94B4B', repoFullName: body.repoFullName ?? null, repoId: null, dueDate: body.dueDate ?? null, createdAt: iso(), updatedAt: iso() };
  list.push(row);
  save('projects', list);
  return json({ id: row.id });
});

route('GET', '/api/projects/:id', ({ params }) => {
  const id = Number(params[0]);
  const p = load<any[]>('projects', []).find((x) => x.id === id);
  if (!p) return bad('Project not found', 404);
  return json({
    project: projectView(p),
    tasks: load<any[]>('projectTasks', []).filter((t) => t.projectId === id),
    milestones: load<any[]>('projectMilestones', []).filter((m) => m.projectId === id),
    files: load<any[]>('projectFiles', []).filter((f) => f.projectId === id),
    agents: load<any[]>('projectAgents', []).filter((pa) => pa.projectId === id).map((pa) => load<any[]>('agents', []).find((a) => a.id === pa.agentId)).filter(Boolean).map((a) => ({ id: a.id, name: a.name, description: a.description })),
    conversations: load<any[]>('projectConversations', []).filter((pc) => pc.projectId === id).map((pc) => { const c = conversations().find((x) => x.id === pc.conversationId); return c ? { id: c.id, title: c.title, updated_at: c.updatedAt } : null; }).filter(Boolean),
  });
});

route('PATCH', '/api/projects/:id', ({ params, body }) => {
  const id = Number(params[0]);
  const list = load<any[]>('projects', []);
  const p = list.find((x) => x.id === id);
  if (!p) return json({ ok: false, error: 'Project not found' });
  Object.assign(p, body ?? {}, { id, updatedAt: iso() });
  save('projects', list);
  return json({ ok: true });
});

route('DELETE', '/api/projects/:id', ({ params }) => {
  const id = Number(params[0]);
  save('projects', load<any[]>('projects', []).filter((p) => p.id !== id));
  save('projectTasks', load<any[]>('projectTasks', []).filter((t) => t.projectId !== id));
  save('projectMilestones', load<any[]>('projectMilestones', []).filter((m) => m.projectId !== id));
  save('projectFiles', load<any[]>('projectFiles', []).filter((f) => f.projectId !== id));
  save('projectAgents', load<any[]>('projectAgents', []).filter((a) => a.projectId !== id));
  save('projectConversations', load<any[]>('projectConversations', []).filter((c) => c.projectId !== id));
  return json({ ok: true });
});

function linkConversation(projectId: number, conversationId: number): void {
  const links = load<any[]>('projectConversations', []);
  if (!links.some((l) => l.projectId === projectId && l.conversationId === conversationId)) {
    links.push({ projectId, conversationId });
    save('projectConversations', links);
  }
}

route('POST', '/api/projects/:id/tasks', ({ params, body }) => {
  const projectId = Number(params[0]);
  if (!body?.title?.trim()) return bad('Task title is required');
  const list = load<any[]>('projectTasks', []);
  const row = { id: nextId('projectTasks'), projectId, title: body.title.trim(), description: body.description ?? '', status: body.status ?? 'todo', priority: body.priority ?? 'medium', dueDate: body.dueDate ?? null, milestoneId: body.milestoneId ?? null, createdAt: iso(), completedAt: null };
  list.push(row);
  save('projectTasks', list);
  return json({ id: row.id });
});

route('PATCH', '/api/projects/:id/tasks/:taskId', ({ params, body }) => {
  const list = load<any[]>('projectTasks', []);
  const t = list.find((x) => x.id === Number(params[1]) && x.projectId === Number(params[0]));
  if (!t) return json({ ok: false, error: 'Task not found' });
  Object.assign(t, body ?? {}, { id: t.id });
  t.completedAt = t.status === 'done' ? t.completedAt ?? iso() : null;
  save('projectTasks', list);
  return json({ ok: true });
});

route('DELETE', '/api/projects/:id/tasks/:taskId', ({ params }) => {
  save('projectTasks', load<any[]>('projectTasks', []).filter((t) => t.id !== Number(params[1])));
  return json({ ok: true });
});

route('POST', '/api/projects/:id/milestones', ({ params, body }) => {
  if (!body?.title?.trim()) return bad('Milestone title is required');
  const list = load<any[]>('projectMilestones', []);
  const row = { id: nextId('projectMilestones'), projectId: Number(params[0]), title: body.title.trim(), dueDate: body.dueDate ?? null, status: 'open', createdAt: iso() };
  list.push(row);
  save('projectMilestones', list);
  return json({ id: row.id });
});

route('PATCH', '/api/projects/:id/milestones/:milestoneId', ({ params, body }) => {
  const list = load<any[]>('projectMilestones', []);
  const m = list.find((x) => x.id === Number(params[1]));
  if (!m) return json({ ok: false, error: 'Milestone not found' });
  Object.assign(m, body ?? {}, { id: m.id });
  save('projectMilestones', list);
  return json({ ok: true });
});

route('DELETE', '/api/projects/:id/milestones/:milestoneId', ({ params }) => {
  save('projectMilestones', load<any[]>('projectMilestones', []).filter((m) => m.id !== Number(params[1])));
  return json({ ok: true });
});

route('POST', '/api/projects/:id/files', ({ params, body }) => {
  if (!body?.name?.trim()) return bad('File name is required');
  const list = load<any[]>('projectFiles', []);
  const row = { id: nextId('projectFiles'), projectId: Number(params[0]), name: body.name.trim(), url: body.url ?? null, note: body.note ?? null, createdAt: iso() };
  list.push(row);
  save('projectFiles', list);
  return json({ id: row.id });
});

route('DELETE', '/api/projects/:id/files/:fileId', ({ params }) => {
  save('projectFiles', load<any[]>('projectFiles', []).filter((f) => f.id !== Number(params[1])));
  return json({ ok: true });
});

route('POST', '/api/projects/:id/agents', ({ params, body }) => {
  if (!body?.agentId) return json({ ok: false, error: 'agentId is required' });
  const links = load<any[]>('projectAgents', []);
  if (!links.some((l) => l.projectId === Number(params[0]) && l.agentId === Number(body.agentId))) {
    links.push({ projectId: Number(params[0]), agentId: Number(body.agentId) });
    save('projectAgents', links);
  }
  return json({ ok: true });
});

route('DELETE', '/api/projects/:id/agents/:agentId', ({ params }) => {
  save('projectAgents', load<any[]>('projectAgents', []).filter((l) => !(l.projectId === Number(params[0]) && l.agentId === Number(params[1]))));
  return json({ ok: true });
});

route('POST', '/api/projects/:id/conversations', ({ params, body }) => {
  if (!body?.conversationId) return json({ ok: false, error: 'conversationId is required' });
  linkConversation(Number(params[0]), Number(body.conversationId));
  return json({ ok: true });
});

route('DELETE', '/api/projects/:id/conversations/:conversationId', ({ params }) => {
  save('projectConversations', load<any[]>('projectConversations', []).filter((l) => !(l.projectId === Number(params[0]) && l.conversationId === Number(params[1]))));
  return json({ ok: true });
});

// ------------------------------------------------------------------ knowledge base (on-device)

const DIM = 512;

function embed(text: string): number[] {
  const vec = new Array<number>(DIM).fill(0);
  const tokens = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter((t) => t.length > 1);
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    let h = 2166136261;
    for (let c = 0; c < tok.length; c++) { h ^= tok.charCodeAt(c); h = Math.imul(h, 16777619); }
    vec[Math.abs(h) % DIM] += 1;
    if (i > 0) {
      const bg = `${tokens[i - 1]}_${tok}`;
      let hb = 2166136261;
      for (let c = 0; c < bg.length; c++) { hb ^= bg.charCodeAt(c); hb = Math.imul(hb, 16777619); }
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

function chunkText(text: string, size = 900, overlap = 150): string[] {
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

interface KnowledgeHit { documentId: number; documentName: string; collectionId: number; chunkIndex: number; text: string; score: number }

function searchKnowledge(query: string, limit = 5): KnowledgeHit[] {
  const docs = load<any[]>('knowledgeDocuments', []).filter((d) => d.status === 'indexed');
  if (!docs.length) return [];
  const qvec = embed(query);
  const chunks = load<any[]>('knowledgeChunks', []);
  const hits: KnowledgeHit[] = [];
  for (const c of chunks) {
    const doc = docs.find((d) => d.id === c.documentId);
    if (!doc || !Array.isArray(c.embedding) || !c.embedding.length) continue;
    const score = cosine(qvec, c.embedding);
    if (score > 0.02) hits.push({ documentId: doc.id, documentName: doc.name, collectionId: doc.collectionId, chunkIndex: c.chunkIndex, text: c.text, score });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

function knowledgeStats() {
  const docs = load<any[]>('knowledgeDocuments', []);
  return {
    collections: load<any[]>('knowledgeCollections', []).length,
    documents: docs.length,
    indexed: docs.filter((d) => d.status === 'indexed').length,
    failed: docs.filter((d) => d.status === 'error').length,
    pending: docs.filter((d) => d.status === 'pending').length,
    chunks: load<any[]>('knowledgeChunks', []).length,
  };
}

function indexDocument(documentId: number, text: string): void {
  const docs = load<any[]>('knowledgeDocuments', []);
  const doc = docs.find((d) => d.id === documentId);
  if (!doc) return;
  const chunks = chunkText(text);
  const all = load<any[]>('knowledgeChunks', []).filter((c) => c.documentId !== documentId);
  chunks.forEach((c, i) => all.push({ documentId, chunkIndex: i, text: c, embedding: embed(c) }));
  save('knowledgeChunks', all);
  doc.status = chunks.length ? 'indexed' : 'error';
  doc.error = chunks.length ? null : 'Document has no extractable text';
  doc.chunkCount = chunks.length;
  doc.indexedAt = iso();
  save('knowledgeDocuments', docs);
}

route('GET', '/api/knowledge', ({ query }) => {
  const collectionId = query.get('collectionId');
  const docs = load<any[]>('knowledgeDocuments', []).filter((d) => !collectionId || d.collectionId === Number(collectionId));
  return json({
    collections: load<any[]>('knowledgeCollections', []).map((c) => ({ ...c, documentCount: load<any[]>('knowledgeDocuments', []).filter((d) => d.collectionId === c.id).length })),
    documents: docs.slice().reverse(),
    stats: knowledgeStats(),
  });
});

route('POST', '/api/knowledge/collections', ({ body }) => {
  if (!body?.name?.trim()) return bad('Collection name is required');
  const list = load<any[]>('knowledgeCollections', []);
  const row = { id: nextId('knowledgeCollections'), name: body.name.trim(), description: body.description ?? '', createdAt: iso() };
  list.push(row);
  save('knowledgeCollections', list);
  return json({ id: row.id });
});

route('DELETE', '/api/knowledge/collections/:id', ({ params }) => {
  const id = Number(params[0]);
  save('knowledgeCollections', load<any[]>('knowledgeCollections', []).filter((c) => c.id !== id));
  const docIds = load<any[]>('knowledgeDocuments', []).filter((d) => d.collectionId === id).map((d) => d.id);
  save('knowledgeDocuments', load<any[]>('knowledgeDocuments', []).filter((d) => d.collectionId !== id));
  save('knowledgeChunks', load<any[]>('knowledgeChunks', []).filter((c) => !docIds.includes(c.documentId)));
  return json({ ok: true });
});

route('POST', '/api/knowledge/documents', ({ body }) => {
  if (!body?.collectionId || !body?.name || typeof body.text !== 'string' || !body.text.trim()) return bad('collectionId, name and text are required');
  const docs = load<any[]>('knowledgeDocuments', []);
  const row = { id: nextId('knowledgeDocuments'), collectionId: Number(body.collectionId), name: String(body.name), mime: body.mime ?? 'text/plain', size: body.text.length, status: 'pending', error: null, chunkCount: 0, createdAt: iso(), indexedAt: null };
  docs.push(row);
  save('knowledgeDocuments', docs);
  indexDocument(row.id, body.text);
  const after = load<any[]>('knowledgeDocuments', []).find((d) => d.id === row.id);
  return json({ id: row.id, status: after?.status, error: after?.error, chunkCount: after?.chunkCount });
});

route('DELETE', '/api/knowledge/documents/:id', ({ params }) => {
  const id = Number(params[0]);
  save('knowledgeDocuments', load<any[]>('knowledgeDocuments', []).filter((d) => d.id !== id));
  save('knowledgeChunks', load<any[]>('knowledgeChunks', []).filter((c) => c.documentId !== id));
  return json({ ok: true });
});

route('POST', '/api/knowledge/documents/:id/reindex', ({ params }) => {
  const id = Number(params[0]);
  const doc = load<any[]>('knowledgeDocuments', []).find((d) => d.id === id);
  if (!doc) return bad('Document not found', 404);
  const text = load<any[]>('knowledgeChunks', []).filter((c) => c.documentId === id).map((c) => c.text).join('\n');
  indexDocument(id, text);
  const after = load<any[]>('knowledgeDocuments', []).find((d) => d.id === id);
  return json({ ok: after?.status === 'indexed', status: after?.status, error: after?.error, chunkCount: after?.chunkCount });
});

route('POST', '/api/knowledge/search', ({ body }) => json({ hits: body?.query ? searchKnowledge(String(body.query), Number(body.limit) || 5) : [] }));

// ------------------------------------------------------------------ backup & restore

/** Collections included in a backup. API keys, the GitHub token and MCP tokens are never exported. */
const BACKUP_KEYS = [
  'conversations', 'messages', 'agents', 'memories', 'schedules', 'scheduleRuns', 'skills', 'plugins', 'projects',
  'projectTasks', 'projectMilestones', 'projectFiles', 'projectAgents', 'projectConversations',
  'knowledgeCollections', 'knowledgeDocuments', 'knowledgeChunks', 'notifications', 'usage', 'audit',
  'dashboardLayout', 'customProviders', 'customModels', 'mcpServers', 'github', 'settings', 'defaultModel', 'keyProviders',
];

route('GET', '/api/backup', () => {
  const data: Record<string, unknown> = {};
  for (const key of BACKUP_KEYS) {
    const value = load<unknown>(key, null);
    if (value !== null) data[key] = value;
  }
  return json({ app: 'TRON AI', version: '0.3.1', exportedAt: iso(), note: 'API keys, GitHub token and MCP tokens are not included.', data });
});

route('POST', '/api/backup/restore', ({ body }) => {
  const data = body?.data;
  if (!data || typeof data !== 'object') return bad('A backup file with a "data" object is required');
  const unknown = Object.keys(data).filter((k) => !BACKUP_KEYS.includes(k));
  if (unknown.length) return bad(`Unknown backup sections: ${unknown.join(', ')}`);
  let restored = 0;
  for (const key of BACKUP_KEYS) {
    if (key in data) {
      save(key, (data as any)[key]);
      restored++;
    }
  }
  if (!load<boolean>('seeded', false)) save('seeded', true);
  audit('backup.restore', undefined, { sections: restored });
  return json({ ok: true, restored });
});

// ------------------------------------------------------------------ fetch interceptor

let installed = false;

export function installLocalApi(): void {
  if (installed) return;
  installed = true;
  seedLocalData();
  (window as any).__TRON_LOCAL__ = true;
  // test hook: lets the automated tests shorten the provider timeouts
  (window as any).__TRON_SET_TIMEOUTS__ = setTimeouts;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    let path: string;
    let query: URLSearchParams;
    try {
      const parsed = new URL(rawUrl, location.href);
      path = parsed.pathname;
      query = new URLSearchParams(parsed.search);
    } catch {
      return originalFetch(input as any, init);
    }
    if (!path.startsWith('/api/')) return originalFetch(input as any, init);

    const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase();
    const cleanPath = path;

    let body: any = undefined;
    if (typeof init?.body === 'string' && init.body) {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }

    for (const r of routes) {
      if (r.method !== method) continue;
      const match = r.regex.exec(cleanPath);
      if (!match) continue;
      const params = match.slice(1).map((p) => decodeURIComponent(p));
      try {
        return await r.handler({ params, query, body, signal: init?.signal ?? undefined });
      } catch (err: any) {
        console.error('Local API error', method, cleanPath, err);
        return bad(err?.message ?? String(err), 500);
      }
    }
    return json({ error: `No on-device handler for ${method} ${cleanPath}` }, 404);
  };
}
