import { db, now, audit, notify } from '../db.js';
import { decrypt, encrypt } from '../crypto.js';

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  enabled: boolean;
}

export interface McpServerRow {
  id: number;
  name: string;
  url: string;
  transport: string;
  auth_type: string;
  auth_cipher: string | null;
  enabled: number;
  status: string;
  last_checked_at: string | null;
  last_error: string | null;
  tools: string;
  created_at: string;
  updated_at: string;
}

const PROTOCOL_VERSION = '2025-03-26';

function headersFor(row: McpServerRow): Record<string, string> {
  const h: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  };
  if (row.auth_type === 'bearer' && row.auth_cipher) h.authorization = `Bearer ${decrypt(row.auth_cipher)}`;
  return h;
}

/** Parse a JSON-RPC response that may arrive as plain JSON or as an SSE stream. */
async function parseRpc(res: Response, id: number): Promise<any> {
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('text/event-stream') && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let sessionId: string | null = null;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';
      for (const evt of events) {
        const dataLines = evt
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim());
        if (!dataLines.length) continue;
        try {
          const msg = JSON.parse(dataLines.join('\n'));
          if (msg.id === id) {
            sessionId = msg?.result?.sessionId ?? sessionId;
            return msg;
          }
        } catch {
          /* ignore malformed keep-alive frames */
        }
      }
    }
    throw new Error('MCP server closed the stream without a response');
  }
  return res.json();
}

/** One JSON-RPC round trip against a remote MCP server (Streamable HTTP transport). */
export async function mcpRpc(
  row: McpServerRow,
  method: string,
  params: Record<string, unknown> = {},
  sessionId?: string,
): Promise<{ result?: any; error?: string; sessionId?: string }> {
  const id = Math.floor(Math.random() * 1e9);
  const headers = headersFor(row);
  if (sessionId) headers['mcp-session-id'] = sessionId;
  const res = await fetch(row.url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    signal: AbortSignal.timeout(30_000),
  });
  const newSession = res.headers.get('mcp-session-id') ?? sessionId;
  if (res.status === 202 || res.status === 204) return { sessionId: newSession };
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    return { error: `HTTP ${res.status}: ${text.slice(0, 300)}`, sessionId: newSession };
  }
  const msg = await parseRpc(res, id);
  if (msg.error) return { error: msg.error.message ?? JSON.stringify(msg.error), sessionId: newSession };
  return { result: msg.result, sessionId: newSession };
}

async function initialize(row: McpServerRow): Promise<{ sessionId?: string; error?: string }> {
  const init = await mcpRpc(row, 'initialize', {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: 'tron-ai', version: '0.1.0' },
  });
  if (init.error) return { error: init.error };
  // notifications/initialized has no id and expects no body
  await fetch(row.url, {
    method: 'POST',
    headers: {
      ...headersFor(row),
      ...(init.sessionId ? { 'mcp-session-id': init.sessionId } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => undefined);
  return { sessionId: init.sessionId };
}

export function getServer(id: number): McpServerRow | undefined {
  return db.prepare('SELECT * FROM mcp_servers WHERE id = ?').get(id) as McpServerRow | undefined;
}

export function listServers() {
  return (db.prepare('SELECT * FROM mcp_servers ORDER BY id').all() as McpServerRow[]).map((r) => ({
    id: r.id,
    name: r.name,
    url: r.url,
    transport: r.transport,
    authType: r.auth_type,
    enabled: Boolean(r.enabled),
    status: r.status,
    lastCheckedAt: r.last_checked_at,
    lastError: r.last_error,
    tools: JSON.parse(r.tools || '[]') as McpTool[],
    createdAt: r.created_at,
  }));
}

export function addServer(input: { name: string; url: string; token?: string; authType?: 'none' | 'bearer' }) {
  if (!/^https?:\/\//.test(input.url)) throw new Error('MCP server URL must start with http:// or https://');
  const authType = input.token ? (input.authType ?? 'bearer') : 'none';
  const info = db
    .prepare(
      `INSERT INTO mcp_servers (name, url, transport, auth_type, auth_cipher, created_at, updated_at)
       VALUES (?, ?, 'http', ?, ?, ?, ?)`,
    )
    .run(input.name.trim(), input.url.trim(), authType, input.token ? encrypt(input.token) : null, now(), now());
  audit('mcp.add', String(info.lastInsertRowid), { url: input.url });
  return Number(info.lastInsertRowid);
}

export function removeServer(id: number) {
  db.prepare('DELETE FROM mcp_servers WHERE id = ?').run(id);
  audit('mcp.remove', String(id));
}

export function setServerEnabled(id: number, enabled: boolean) {
  db.prepare('UPDATE mcp_servers SET enabled = ?, updated_at = ? WHERE id = ?').run(enabled ? 1 : 0, now(), id);
}

export function setToolEnabled(serverId: number, toolName: string, enabled: boolean) {
  const row = getServer(serverId);
  if (!row) throw new Error('MCP server not found');
  const tools = JSON.parse(row.tools || '[]') as McpTool[];
  const t = tools.find((x) => x.name === toolName);
  if (!t) throw new Error('Tool not found on this server');
  t.enabled = enabled;
  db.prepare('UPDATE mcp_servers SET tools = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(tools), now(), serverId);
}

/** Connect, initialise, discover tools and persist the result. */
export async function connectServer(id: number): Promise<{ ok: boolean; tools?: McpTool[]; error?: string }> {
  const row = getServer(id);
  if (!row) throw new Error('MCP server not found');
  try {
    const init = await initialize(row);
    if (init.error) throw new Error(init.error);
    const list = await mcpRpc(row, 'tools/list', {}, init.sessionId);
    if (list.error) throw new Error(list.error);
    const prev = JSON.parse(row.tools || '[]') as McpTool[];
    const tools: McpTool[] = (list.result?.tools ?? []).map((t: any) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
      enabled: prev.find((p) => p.name === t.name)?.enabled ?? true,
    }));
    db.prepare(
      'UPDATE mcp_servers SET status = ?, tools = ?, last_checked_at = ?, last_error = NULL, updated_at = ? WHERE id = ?',
    ).run('connected', JSON.stringify(tools), now(), now(), id);
    audit('mcp.connect', String(id), { toolCount: tools.length });
    return { ok: true, tools };
  } catch (err: any) {
    const message = err?.message ?? String(err);
    db.prepare('UPDATE mcp_servers SET status = ?, last_checked_at = ?, last_error = ?, updated_at = ? WHERE id = ?').run(
      'error',
      now(),
      message,
      now(),
      id,
    );
    notify(`MCP server "${row.name}" failed`, message, 'error');
    return { ok: false, error: message };
  }
}

/** Call a tool on a connected server. */
export async function callTool(serverId: number, toolName: string, args: Record<string, unknown>) {
  const row = getServer(serverId);
  if (!row) throw new Error('MCP server not found');
  if (!row.enabled) throw new Error('MCP server is disabled');
  const init = await initialize(row);
  if (init.error) throw new Error(init.error);
  const res = await mcpRpc(row, 'tools/call', { name: toolName, arguments: args }, init.sessionId);
  if (res.error) throw new Error(res.error);
  return res.result;
}

export function disconnectServer(id: number) {
  db.prepare('UPDATE mcp_servers SET status = ?, tools = ?, updated_at = ? WHERE id = ?').run('disconnected', '[]', now(), id);
  audit('mcp.disconnect', String(id));
}
