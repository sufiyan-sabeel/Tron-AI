import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEnv, realFetch } from './helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');

// ------------------------------------------------------------------ fake provider + MCP server

let server;
let base;
const mcpAuth = [];

function startServer() {
  return new Promise((resolve) => {
    server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const bodyText = Buffer.concat(chunks).toString('utf8');
        let body = {};
        try {
          body = bodyText ? JSON.parse(bodyText) : {};
        } catch {
          body = {};
        }

        // --- OpenAI-compatible models
        if (req.method === 'GET' && req.url === '/v1/models') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ data: [{ id: 'ok-model' }, { id: 'slow-model' }, { id: 'error-model' }, { id: 'hang-model' }] }));
          return;
        }
        if (req.method === 'POST' && req.url === '/v1/chat/completions') {
          const model = body.model;
          if (model === 'error-model') {
            res.writeHead(401, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: { message: 'Invalid API key provided' } }));
            return;
          }
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          const send = (delta, extra = {}) => res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: delta } }], ...extra })}\n\n`);
          if (model === 'hang-model') {
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'partial' } }] })}\n\n`);
            // never finish: the client must time out
            return;
          }
          if (model === 'slow-model') {
            let i = 0;
            const timer = setInterval(() => {
              if (res.destroyed || i >= 40) {
                clearInterval(timer);
                if (!res.destroyed) {
                  res.write('data: [DONE]\n\n');
                  res.end();
                }
                return;
              }
              send(`chunk${i++} `);
            }, 50);
            res.on('close', () => clearInterval(timer));
            return;
          }
          send('Hello');
          send(' world');
          send('!');
          res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 11, completion_tokens: 3 } })}\n\n`);
          res.write('data: [DONE]\n\n');
          res.end();
          return;
        }

        // --- Anthropic messages
        if (req.method === 'POST' && req.url === '/v1/messages') {
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          res.write(`event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 7, output_tokens: 0 } } })}\n\n`);
          res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Claude ' } })}\n\n`);
          res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'says hi' } })}\n\n`);
          res.write(`event: message_delta\ndata: ${JSON.stringify({ type: 'message_delta', usage: { output_tokens: 4 } })}\n\n`);
          res.end();
          return;
        }

        // --- MCP JSON-RPC
        if (req.method === 'POST' && req.url === '/mcp') {
          mcpAuth.push(req.headers.authorization ?? '');
          const msg = body;
          const reply = (result) => {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
          };
          if (msg.method === 'initialize') return reply({ protocolVersion: '2025-03-26', capabilities: {}, serverInfo: { name: 'fake-mcp', version: '1.0' } });
          if (msg.method === 'notifications/initialized') {
            res.writeHead(202);
            return res.end();
          }
          if (msg.method === 'tools/list') return reply({ tools: [{ name: 'echo', description: 'Echo the arguments', inputSchema: { type: 'object' } }] });
          if (msg.method === 'tools/call') return reply({ content: [{ type: 'text', text: `echo:${JSON.stringify(msg.params.arguments)}` }] });
          res.writeHead(400);
          return res.end('unknown method');
        }

        res.writeHead(404);
        res.end('not found');
      });
    });
    server.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
}

/** Route the app's external calls: providers -> fake server, github -> fake API, everything else -> real network. */
function externalFetch(url, init) {
  if (url.startsWith('http://127.0.0.1') && url.includes('/v1/') || url.includes('/mcp')) {
    return realFetch(url, init);
  }
  if (url.startsWith('https://api.anthropic.com')) {
    return realFetch(url.replace('https://api.anthropic.com', base), init);
  }
  if (url.startsWith('https://api.github.com/user/repos')) {
    return Promise.resolve(
      new Response(JSON.stringify([{ id: 1, name: 'tron-ai', full_name: 'tester/tron-ai', description: 'demo', private: false, default_branch: 'main', language: 'TypeScript', stargazers_count: 3, open_issues_count: 1, pushed_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', html_url: 'https://github.com/tester/tron-ai' }]), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
  }
  if (url.startsWith('https://api.github.com/user')) {
    return Promise.resolve(new Response(JSON.stringify({ login: 'tester', name: 'Test User' }), { status: 200, headers: { 'content-type': 'application/json' } }));
  }
  return realFetch(url, init);
}

before(async () => {
  await startServer();
});

after(() => {
  server?.close();
});

// ------------------------------------------------------------------ tests

test('auth, settings and about work without a server', async () => {
  const { json } = await createEnv({ externalFetch });
  const status = await json('GET', '/api/auth/status');
  assert.equal(status.data.authenticated, true);
  const about = await json('GET', '/api/about');
  assert.equal(about.data.name, 'TRON AI');
  assert.match(about.data.version, /^0\.3\./);

  const patched = await json('PATCH', '/api/settings', { section: 'appearance', value: { theme: 'light' } });
  assert.equal(patched.status, 200);
  const settings = await json('GET', '/api/settings');
  assert.equal(settings.data.appearance.theme, 'light');
  assert.equal(settings.data.appearance.accent, '#D94B4B');
});

test('built-in agents, skills and plugins are seeded', async () => {
  const { json } = await createEnv({ externalFetch });
  const agents = await json('GET', '/api/agents');
  assert.equal(agents.data.length, 7);
  const skills = await json('GET', '/api/skills');
  assert.ok(skills.data.length >= 5);
  const plugins = await json('GET', '/api/plugins');
  assert.ok(plugins.data.length >= 3);
});

test('agents: create, duplicate, patch, delete', async () => {
  const { json } = await createEnv({ externalFetch });
  const created = await json('POST', '/api/agents', { name: 'Audit bot', description: 'checks things', systemPrompt: 'Be strict.' });
  const id = created.data.id;
  const dup = await json('POST', `/api/agents/${id}/duplicate`);
  assert.notEqual(dup.data.id, id);
  const patched = await json('PATCH', `/api/agents/${id}`, { enabled: false });
  assert.equal(patched.data.agent.enabled, false);
  await json('DELETE', `/api/agents/${id}`);
  const after = await json('GET', `/api/agents/${id}`);
  assert.equal(after.status, 404);
});

test('memory: CRUD and secret rejection', async () => {
  const { json } = await createEnv({ externalFetch });
  const created = await json('POST', '/api/memory', { title: 'Prefers dark UI', category: 'personal_preferences', content: 'Graphite' });
  assert.equal(created.status, 200);
  const secret = await json('POST', '/api/memory', { title: 'key', content: 'sk-abcdefghijklmnopqrstuvwxyz123456' });
  assert.equal(secret.status, 400);
  const list = await json('GET', '/api/memory');
  assert.equal(list.data.memories.length, 1);
  assert.equal(list.data.stats.total, 1);
  await json('DELETE', `/api/memory/${created.data.id}`);
  assert.equal((await json('GET', '/api/memory')).data.memories.length, 0);
});

test('knowledge: index a document and search it', async () => {
  const { json } = await createEnv({ externalFetch });
  const col = await json('POST', '/api/knowledge/collections', { name: 'Docs' });
  const doc = await json('POST', '/api/knowledge/documents', {
    collectionId: col.data.id,
    name: 'notes.txt',
    text: 'TRON AI is a personal AI operating system created by Umaiz Sufiyan. It runs standalone on Android.',
  });
  assert.equal(doc.data.status, 'indexed');
  assert.ok(doc.data.chunkCount >= 1);
  const search = await json('POST', '/api/knowledge/search', { query: 'who created TRON AI' });
  assert.ok(search.data.hits.length >= 1);
  assert.equal(search.data.hits[0].documentName, 'notes.txt');
  const stats = await json('GET', '/api/knowledge');
  assert.equal(stats.data.stats.indexed, 1);
});

test('projects: tasks, milestones, files, progress', async () => {
  const { json } = await createEnv({ externalFetch });
  const project = await json('POST', '/api/projects', { name: 'Audit' });
  const id = project.data.id;
  await json('POST', `/api/projects/${id}/tasks`, { title: 'Check storage' });
  const tasks = (await json('GET', `/api/projects/${id}`)).data.tasks;
  assert.equal(tasks.length, 1);
  await json('PATCH', `/api/projects/${id}/tasks/${tasks[0].id}`, { status: 'done' });
  const detail = await json('GET', `/api/projects/${id}`);
  assert.equal(detail.data.project.progress, 100);
  await json('POST', `/api/projects/${id}/milestones`, { title: 'M1' });
  await json('POST', `/api/projects/${id}/files`, { name: 'spec.md', url: 'https://example.com/spec' });
  const after = await json('GET', `/api/projects/${id}`);
  assert.equal(after.data.milestones.length, 1);
  assert.equal(after.data.files.length, 1);
});

test('chat: streams from an OpenAI-compatible provider and persists the answer', async () => {
  const { json, sse } = await createEnv({ externalFetch });
  // register a custom OpenAI-compatible endpoint pointing at the fake server
  await json('POST', '/api/providers/custom', { id: 'fake', name: 'Fake', baseUrl: `${base}/v1` });
  await json('POST', '/api/providers/fake/key', { apiKey: 'sk-test-key-12345678' });
  const refresh = await json('POST', '/api/providers/custom/fake/refresh');
  assert.equal(refresh.data.ok, true);
  assert.ok(refresh.data.modelCount >= 3);
  await json('PUT', '/api/models/default', { provider: 'fake', model: 'ok-model' });

  const { events } = await sse('/api/chat', { content: 'Hi there' });
  const types = events.map((e) => e.type);
  assert.ok(types.includes('meta'));
  assert.ok(types.includes('text_delta'));
  assert.ok(types.includes('saved'));
  assert.equal(types[types.length - 1], 'end');
  const text = events.filter((e) => e.type === 'text_delta').map((e) => e.delta).join('');
  assert.equal(text, 'Hello world!');

  const convId = events.find((e) => e.type === 'meta').conversationId;
  const conv = await json('GET', `/api/conversations/${convId}`);
  assert.equal(conv.data.messages.length, 2);
  assert.equal(conv.data.messages[1].role, 'assistant');
  assert.equal(conv.data.messages[1].text, 'Hello world!');
  assert.equal(conv.data.messages[1].meta.usage.output, 3);
  const analytics = await json('GET', '/api/analytics?days=30');
  assert.equal(analytics.data.totals.calls, 1);
});

test('chat: provider errors are reported as an error event, not a crash', async () => {
  const { json, sse } = await createEnv({ externalFetch });
  await json('POST', '/api/providers/custom', { id: 'fake', name: 'Fake', baseUrl: `${base}/v1` });
  await json('POST', '/api/providers/fake/key', { apiKey: 'sk-test-key-12345678' });
  await json('POST', '/api/providers/custom/fake/refresh');
  await json('PUT', '/api/models/default', { provider: 'fake', model: 'error-model' });
  const { events } = await sse('/api/chat', { content: 'fail please' });
  const err = events.find((e) => e.type === 'error');
  assert.ok(err, 'an error event should be sent');
  assert.match(err.text, /Invalid API key|401/);
  assert.equal(events[events.length - 1].type, 'end');
});

test('chat: cancelling stops the stream and keeps the partial text', async () => {
  const { json, sse } = await createEnv({ externalFetch });
  await json('POST', '/api/providers/custom', { id: 'fake', name: 'Fake', baseUrl: `${base}/v1` });
  await json('POST', '/api/providers/fake/key', { apiKey: 'sk-test-key-12345678' });
  await json('POST', '/api/providers/custom/fake/refresh');
  await json('PUT', '/api/models/default', { provider: 'fake', model: 'slow-model' });

  const controller = new AbortController();
  setTimeout(() => controller.abort(), 220);
  const { events } = await sse('/api/chat', { content: 'go slow' }, { signal: controller.signal });
  const saved = events.find((e) => e.type === 'saved');
  assert.ok(saved, 'partial answer should be saved');
  assert.equal(saved.meta.stopReason, 'aborted');
  assert.ok(saved.meta.usage);
  assert.equal(events[events.length - 1].type, 'end');
  const convId = events.find((e) => e.type === 'meta').conversationId;
  const conv = await json('GET', `/api/conversations/${convId}`);
  assert.ok(conv.data.messages[1].text.length > 0);
});

test('chat: an idle provider times out with a clear error', async () => {
  const env = await createEnv({ externalFetch });
  env.window.__TRON_SET_TIMEOUTS__({ idle: 300 });
  await env.json('POST', '/api/providers/custom', { id: 'fake', name: 'Fake', baseUrl: `${base}/v1` });
  await env.json('POST', '/api/providers/fake/key', { apiKey: 'sk-test-key-12345678' });
  await env.json('POST', '/api/providers/custom/fake/refresh');
  await env.json('PUT', '/api/models/default', { provider: 'fake', model: 'hang-model' });
  const started = Date.now();
  const { events } = await env.sse('/api/chat', { content: 'hang' });
  assert.ok(Date.now() - started < 5000, 'stream must time out quickly');
  const err = events.find((e) => e.type === 'error');
  assert.ok(err, 'an error event should be sent');
  assert.match(err.text, /stopped responding/);
  assert.equal(events[events.length - 1].type, 'end');
});

test('chat: Anthropic provider streams through the Messages API', async () => {
  const { json, sse } = await createEnv({ externalFetch });
  const catalog = JSON.parse(fs.readFileSync(path.join(repo, 'web/src/local/catalog.json'), 'utf8'));
  const model = catalog.models.find((m) => m.p === 'anthropic' && m.api === 'anthropic-messages');
  assert.ok(model, 'anthropic model in catalog');
  await json('POST', '/api/providers/anthropic/key', { apiKey: 'sk-ant-test-12345678' });
  await json('PUT', '/api/models/default', { provider: 'anthropic', model: model.id });
  const { events } = await sse('/api/chat', { content: 'hello claude' });
  const text = events.filter((e) => e.type === 'text_delta').map((e) => e.delta).join('');
  assert.equal(text, 'Claude says hi');
  const saved = events.find((e) => e.type === 'saved');
  assert.equal(saved.meta.usage.input, 7);
  assert.equal(saved.meta.usage.output, 4);
});

test('provider switching: a conversation can use a different model per message', async () => {
  const { json, sse } = await createEnv({ externalFetch });
  await json('POST', '/api/providers/custom', { id: 'fake', name: 'Fake', baseUrl: `${base}/v1` });
  await json('POST', '/api/providers/fake/key', { apiKey: 'sk-test-key-12345678' });
  await json('POST', '/api/providers/custom/fake/refresh');
  await json('PUT', '/api/models/default', { provider: 'fake', model: 'ok-model' });
  const first = await sse('/api/chat', { content: 'one' });
  const convId = first.events.find((e) => e.type === 'meta').conversationId;
  const second = await sse('/api/chat', { content: 'two', conversationId: convId, provider: 'fake', model: 'ok-model' });
  assert.equal(second.events[second.events.length - 1].type, 'end');
  const conv = await json('GET', `/api/conversations/${convId}`);
  assert.equal(conv.data.messages.length, 4);
  assert.equal(conv.data.conversation.model, 'ok-model');
});

test('secrets: API keys, GitHub token and MCP token use the secure bridge, not localStorage', async () => {
  const secure = new Map();
  const bridge = {
    available: () => true,
    get: (n) => secure.get(n) ?? null,
    set: (n, v) => {
      secure.set(n, v);
      return true;
    },
    remove: (n) => {
      secure.delete(n);
      return true;
    },
  };
  const { json, storage } = await createEnv({ externalFetch, secureBridge: bridge });
  await json('POST', '/api/providers/custom', { id: 'fake', name: 'Fake', baseUrl: `${base}/v1` });
  await json('POST', '/api/providers/fake/key', { apiKey: 'sk-super-secret-key-999' });
  assert.equal(secure.get('ai.key.fake'), 'sk-super-secret-key-999');
  for (const value of storage.map.values()) assert.ok(!value.includes('sk-super-secret-key-999'), 'plaintext key must not be in localStorage');
  const providers = await json('GET', '/api/providers');
  assert.equal(providers.data.providers.find((p) => p.id === 'fake').configured, true);
  // removing the key clears the secure entry
  await json('DELETE', '/api/providers/fake/key');
  assert.equal(secure.has('ai.key.fake'), false);
});

test('github: personal access token connects and repo data loads', async () => {
  const secure = new Map();
  const bridge = {
    available: () => true,
    get: (n) => secure.get(n) ?? null,
    set: (n, v) => (secure.set(n, v), true),
    remove: (n) => (secure.delete(n), true),
  };
  const { json, storage } = await createEnv({ externalFetch, secureBridge: bridge });
  const connected = await json('POST', '/api/connectors/github/token', { token: 'ghp_testtoken1234567890' });
  assert.equal(connected.data.account, 'tester');
  assert.equal(secure.get('github.token'), 'ghp_testtoken1234567890');
  for (const value of storage.map.values()) assert.ok(!value.includes('ghp_testtoken1234567890'));
  const repos = await json('GET', '/api/github/repos');
  assert.equal(repos.data.repos.length, 1);
  assert.equal(repos.data.repos[0].fullName, 'tester/tron-ai');
  const account = await json('GET', '/api/github/account');
  assert.equal(account.data.login, 'tester');
  const connectors = await json('GET', '/api/connectors');
  assert.equal(connectors.data.find((c) => c.app === 'github').status, 'connected');
  await json('POST', '/api/connectors/github/disconnect');
  assert.equal(secure.has('github.token'), false);
});

test('mcp: connect, list tools, call a tool with a bearer token', async () => {
  const secure = new Map();
  const bridge = {
    available: () => true,
    get: (n) => secure.get(n) ?? null,
    set: (n, v) => (secure.set(n, v), true),
    remove: (n) => (secure.delete(n), true),
  };
  const { json } = await createEnv({ externalFetch, secureBridge: bridge });
  const created = await json('POST', '/api/mcp', { name: 'Fake MCP', url: `${base}/mcp`, token: 'mcp-secret-token' });
  const id = created.data.id;
  assert.equal(secure.get(`mcp.token.${id}`), 'mcp-secret-token');
  const connected = await json('POST', `/api/mcp/${id}/connect`);
  assert.equal(connected.data.ok, true);
  assert.equal(connected.data.tools.length, 1);
  assert.equal(connected.data.tools[0].name, 'echo');
  const called = await json('POST', `/api/mcp/${id}/tools/echo/call`, { arguments: { hello: 'world' } });
  assert.equal(called.data.ok, true);
  assert.match(JSON.stringify(called.data.result), /echo:/);
  assert.equal(mcpAuth[mcpAuth.length - 1], 'Bearer mcp-secret-token');
});

test('backup: export excludes secrets, restore brings data back', async () => {
  const first = await createEnv({ externalFetch });
  await first.json('POST', '/api/memory', { title: 'Remember me', content: 'x' });
  await first.json('POST', '/api/projects', { name: 'Backup project' });
  await first.json('POST', '/api/providers/custom', { id: 'fake', name: 'Fake', baseUrl: `${base}/v1` });
  await first.json('POST', '/api/providers/fake/key', { apiKey: 'sk-super-secret-key-999' });
  const backup = await first.json('GET', '/api/backup');
  assert.equal(backup.data.data.projects.length, 1);
  const serialized = JSON.stringify(backup.data);
  assert.ok(!serialized.includes('sk-super-secret-key-999'), 'API keys must not be in a backup');

  const second = await createEnv({ externalFetch });
  const restored = await second.json('POST', '/api/backup/restore', backup.data);
  assert.equal(restored.data.ok, true);
  const memories = await second.json('GET', '/api/memory');
  assert.equal(memories.data.memories[0].title, 'Remember me');
  const projects = await second.json('GET', '/api/projects');
  assert.equal(projects.data[0].name, 'Backup project');
  const bad = await second.json('POST', '/api/backup/restore', { data: { notAThing: 1 } });
  assert.equal(bad.status, 400);
});

test('dashboard and analytics respond with the shapes the UI expects', async () => {
  const { json } = await createEnv({ externalFetch });
  const dash = await json('GET', '/api/dashboard');
  for (const key of ['aiActivity', 'connectedProviders', 'availableModels', 'activeAgents', 'scheduledTasks', 'memory', 'mcpConnections', 'pluginStatus', 'githubActivity', 'projectsOverview', 'knowledgeBase', 'usageAnalytics', 'recentConversations', 'recentExecutions', 'systemHealth']) {
    assert.ok(key in dash.data, `dashboard.${key} missing`);
  }
  const layout = await json('GET', '/api/dashboard/layout');
  assert.equal(layout.data.panels.length, 15);
  const analytics = await json('GET', '/api/analytics?days=7');
  assert.equal(analytics.data.rangeDays, 7);
  assert.ok('totals' in analytics.data && 'byDay' in analytics.data && 'byProvider' in analytics.data);
});

test('every /api endpoint used by the UI has an on-device handler', async () => {
  const webDir = path.join(repo, 'web/src');
  const localSrc = fs.readFileSync(path.join(webDir, 'local/localApi.ts'), 'utf8');
  const files = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?)$/.test(entry.name)) files.push(p);
    }
  })(webDir);
  const used = new Set();
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/['"`](\/api\/[A-Za-z0-9_\-/${}.:?=&]+)['"`]/g)) used.add(m[1]);
  }
  const declared = [...localSrc.matchAll(/route\('(GET|POST|PATCH|PUT|DELETE)',\s*'([^']+)'/g)].map((m) => new RegExp('^' + m[2].replace(/:([a-zA-Z]+)/g, '([^/]+)') + '$'));
  const missing = [];
  for (const u of used) {
    const clean = u.split('?')[0].replace(/\$\{[^}]+\}/g, 'X').replace(/\/$/, '');
    if (!clean.startsWith('/api/')) continue;
    if (!declared.some((r) => r.test(clean))) missing.push(u);
  }
  assert.deepEqual(missing, []);
});
