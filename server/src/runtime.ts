import { Agent, type AgentEvent, type AgentMessage, type AgentTool } from '@earendil-works/pi-agent-core';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { models, resolveModel } from './providers.js';
import { db, now, recordUsage } from './db.js';
import { searchKnowledge, knowledgeStats } from './services/knowledge.js';
import { memoryContext } from './services/memory.js';
import { getServer, callTool } from './services/mcp.js';

export interface RunEvent {
  type: 'status' | 'text_delta' | 'thinking_delta' | 'tool_start' | 'tool_end' | 'error' | 'done';
  delta?: string;
  toolName?: string;
  toolCallId?: string;
  detail?: unknown;
  text?: string;
  usage?: { input: number; output: number; cost: number };
  provider?: string;
  model?: string;
}

export interface RunResult {
  text: string;
  thinking: string;
  toolCalls: { name: string; ok: boolean }[];
  usage: { input: number; output: number; cost: number };
  provider: string;
  model: string;
  latencyMs: number;
  assistantMessage: AssistantMessage | null;
}

export interface RunInput {
  prompt: string;
  provider?: string | null;
  model?: string | null;
  agentId?: number | null;
  /** Messages replayed to the model before the new prompt. */
  history?: AgentMessage[];
  onEvent?: (e: RunEvent) => void;
  signal?: AbortSignal;
}

const DEFAULT_SYSTEM_PROMPT =
  'You are TRON AI, a precise and helpful personal AI assistant. Answer clearly, use Markdown, and say so when you are unsure.';

export interface AgentRow {
  id: number;
  name: string;
  description: string;
  system_prompt: string;
  provider: string | null;
  model: string | null;
  runtime: string;
  enabled: number;
  builtin: number;
  skills: string;
  mcp_tools: string;
  memory_access: number;
  permissions: string;
}

export function getAgent(id: number): AgentRow | undefined {
  return db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as AgentRow | undefined;
}

export function buildSystemPrompt(agent: AgentRow | undefined): string {
  const parts: string[] = [];
  parts.push(agent?.system_prompt?.trim() || DEFAULT_SYSTEM_PROMPT);
  if (agent) {
    parts.push(`\n\nYour agent profile: ${agent.name}. ${agent.description}`);
    if (agent.memory_access) {
      const mem = memoryContext();
      if (mem) parts.push(mem);
    }
    const skillIds: string[] = JSON.parse(agent.skills || '[]');
    if (skillIds.length) {
      const rows = db
        .prepare(`SELECT name, instructions FROM skills WHERE enabled = 1 AND name IN (${skillIds.map(() => '?').join(',')})`)
        .all(...skillIds) as { name: string; instructions: string }[];
      if (rows.length) {
        parts.push('\n\n<skills>\n' + rows.map((r) => `## ${r.name}\n${r.instructions}`).join('\n\n') + '\n</skills>');
      }
    }
  }
  const pluginRows = db.prepare('SELECT name, config FROM plugins WHERE installed = 1 AND enabled = 1').all() as {
    name: string;
    config: string;
  }[];
  const pluginInstructions = pluginRows
    .map((p) => {
      try {
        return (JSON.parse(p.config || '{}').instructions as string) || '';
      } catch {
        return '';
      }
    })
    .filter(Boolean);
  if (pluginInstructions.length) {
    parts.push('\n\n<plugins>\n' + pluginInstructions.join('\n') + '\n</plugins>');
  }
  parts.push(`\n\nCurrent date and time: ${new Date().toISOString()}.`);
  return parts.join('');
}

/** Build the tool loadout for an agent: knowledge search plus explicitly assigned MCP tools. */
export function buildTools(agent: AgentRow | undefined): AgentTool<any>[] {
  const tools: AgentTool<any>[] = [];
  if (knowledgeStats().indexed > 0) {
    tools.push({
      name: 'knowledge_search',
      label: 'Knowledge search',
      description:
        'Search the user\'s indexed knowledge base. Returns the most relevant passages with their document names so you can cite them.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What to search for' },
          limit: { type: 'number', description: 'How many passages to return (default 4)' },
        },
        required: ['query'],
      },
      execute: async (_id, params: any) => {
        const hits = searchKnowledge(String(params.query), { limit: Number(params.limit) || 4 });
        if (!hits.length) return { content: [{ type: 'text', text: 'No relevant passages found.' }], details: { hits: [] } };
        const text = hits
          .map((h, i) => `[${i + 1}] ${h.documentName} (chunk ${h.chunkIndex + 1}, score ${h.score.toFixed(2)})\n${h.text}`)
          .join('\n\n---\n\n');
        return { content: [{ type: 'text', text }], details: { hits: hits.map((h) => ({ doc: h.documentName, score: h.score })) } };
      },
    });
  }

  const perms = JSON.parse(agent?.permissions || '{}') as { externalActions?: boolean };
  const assigned: string[] = JSON.parse(agent?.mcp_tools || '[]');
  for (const ref of assigned) {
    const [serverIdStr, toolName] = ref.split(':');
    const serverId = Number(serverIdStr);
    const server = getServer(serverId);
    if (!server || !server.enabled) continue;
    const serverTools = JSON.parse(server.tools || '[]') as { name: string; description?: string; inputSchema?: any; enabled: boolean }[];
    const t = serverTools.find((x) => x.name === toolName);
    if (!t || !t.enabled) continue;
    tools.push({
      name: `mcp_${server.id}_${t.name.replace(/[^a-zA-Z0-9_]/g, '_')}`,
      label: `${server.name}: ${t.name}`,
      description: t.description ?? `Tool ${t.name} from MCP server ${server.name}`,
      parameters: t.inputSchema ?? { type: 'object', properties: {} },
      execute: async (_id, params: any) => {
        if (!perms.externalActions) {
          return {
            content: [{ type: 'text', text: 'Blocked: this agent is not permitted to perform external actions. Ask the user to enable external actions for this agent in its permissions.' }],
            details: { blocked: true },
            isError: true,
          };
        }
        try {
          const result = await callTool(serverId, t.name, params ?? {});
          const text = (result?.content ?? [])
            .map((c: any) => (c.type === 'text' ? c.text : `[${c.type} content]`))
            .join('\n');
          return { content: [{ type: 'text', text: text || JSON.stringify(result).slice(0, 4000) }], details: { result } };
        } catch (err: any) {
          return { content: [{ type: 'text', text: `Tool failed: ${err?.message ?? err}` }], details: {}, isError: true };
        }
      },
    });
  }
  return tools;
}

/** Convert stored chat history rows into pi AgentMessage objects for replay. */
export function historyFromMessages(rows: { role: string; text: string; meta: string | null }[]): AgentMessage[] {
  const out: AgentMessage[] = [];
  for (const r of rows) {
    if (r.role === 'user') {
      out.push({ role: 'user', content: r.text, timestamp: Date.parse((r as any).created_at ?? now()) || Date.now() });
    } else if (r.role === 'assistant' && r.text.trim()) {
      let meta: any = null;
      try {
        meta = r.meta ? JSON.parse(r.meta) : null;
      } catch {
        meta = null;
      }
      out.push({
        role: 'assistant',
        content: [{ type: 'text', text: r.text }],
        api: meta?.api ?? 'openai-completions',
        provider: meta?.provider ?? 'openai',
        model: meta?.model ?? 'unknown',
        usage: meta?.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: 'stop',
        timestamp: Date.parse((r as any).created_at ?? now()) || Date.now(),
      } as AgentMessage);
    }
  }
  return out;
}

export async function runAgent(input: RunInput): Promise<RunResult> {
  const started = Date.now();
  const agentRow = input.agentId ? getAgent(input.agentId) : undefined;
  const model =
    resolveModel(input.provider ?? agentRow?.provider, input.model ?? agentRow?.model) ??
    resolveModel(null, null);
  if (!model) {
    throw new Error('No AI model is configured. Add a provider API key in AI Providers, then pick a default model in Models.');
  }

  const emit = (e: RunEvent) => input.onEvent?.(e);
  emit({ type: 'status', text: `Running on ${model.provider}/${model.id}` });

  const tools = buildTools(agentRow);
  const agent = new Agent({
    initialState: {
      systemPrompt: buildSystemPrompt(agentRow),
      model,
      tools,
      messages: input.history ?? [],
    },
    streamFn: (m, context, options) => models.streamSimple(m as any, context as any, options as any),
    getApiKey: async (provider: string) => {
      const row = db.prepare('SELECT 1 AS x FROM credentials WHERE provider = ?').get(provider);
      return row ? undefined : undefined;
    },
  });

  let text = '';
  let thinking = '';
  const toolCalls: { name: string; ok: boolean }[] = [];
  const state: { assistantMessage: AssistantMessage | null } = { assistantMessage: null };

  agent.subscribe(async (event: AgentEvent) => {
    if (event.type === 'message_update') {
      const ae = event.assistantMessageEvent as any;
      if (ae.type === 'text_delta') {
        text += ae.delta;
        emit({ type: 'text_delta', delta: ae.delta });
      } else if (ae.type === 'thinking_delta') {
        thinking += ae.delta;
        emit({ type: 'thinking_delta', delta: ae.delta });
      }
    } else if (event.type === 'message_end') {
      const msg = event.message as any;
      if (msg.role === 'assistant') state.assistantMessage = msg as AssistantMessage;
    } else if (event.type === 'tool_execution_start') {
      emit({ type: 'tool_start', toolName: event.toolName, toolCallId: event.toolCallId, detail: event.args });
    } else if (event.type === 'tool_execution_end') {
      const isError = Boolean((event as any).isError);
      toolCalls.push({ name: event.toolName, ok: !isError });
      emit({ type: 'tool_end', toolName: event.toolName, toolCallId: event.toolCallId, detail: { isError } });
    }
  });

  const onAbort = () => agent.abort();
  input.signal?.addEventListener('abort', onAbort);

  try {
    await agent.prompt(input.prompt);
  } finally {
    input.signal?.removeEventListener('abort', onAbort);
  }

  const assistantMessage = state.assistantMessage;
  const usage = assistantMessage?.usage;
  const result: RunResult = {
    text: text || extractText(assistantMessage),
    thinking,
    toolCalls,
    usage: {
      input: usage?.input ?? 0,
      output: usage?.output ?? 0,
      cost: usage?.cost?.total ?? 0,
    },
    provider: model.provider,
    model: model.id,
    latencyMs: Date.now() - started,
    assistantMessage,
  };

  if (assistantMessage && assistantMessage.stopReason === 'error') {
    emit({ type: 'error', text: assistantMessage.errorMessage ?? 'The model returned an error' });
  }
  recordUsage({
    kind: 'chat',
    provider: result.provider,
    model: result.model,
    agentId: input.agentId ?? null,
    tokensIn: result.usage.input,
    tokensOut: result.usage.output,
    cost: result.usage.cost,
    latencyMs: result.latencyMs,
    ok: assistantMessage?.stopReason !== 'error',
    detail: assistantMessage?.stopReason === 'error' ? assistantMessage.errorMessage : null,
  });
  emit({
    type: 'done',
    text: result.text,
    usage: result.usage,
    provider: result.provider,
    model: result.model,
  });
  return result;
}

function extractText(msg: AssistantMessage | null): string {
  if (!msg) return '';
  return msg.content
    .filter((c): c is any => c.type === 'text')
    .map((c) => c.text)
    .join('');
}
