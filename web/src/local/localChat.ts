/**
 * Direct model calls for TRON AI standalone mode.
 *
 * The standalone app has no server, so the WebView talks to the provider itself:
 * OpenAI-compatible chat completions (OpenAI, OpenRouter, DeepSeek, Groq, Mistral, Ollama, LM Studio,
 * custom endpoints, ...) and Anthropic's Messages API. Both are streamed with plain fetch.
 *
 * Robustness:
 *  - a connect timeout (30 s) when the provider does not answer,
 *  - an idle timeout (60 s) when a stream stops sending data,
 *  - cancellation through an AbortSignal: partial text is returned, the caller decides what to keep,
 *  - provider errors are turned into readable ProviderError messages.
 */

export interface ChatMsg {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ProviderConfig {
  provider: string;
  api: string;
  baseUrl: string;
  apiKey: string;
}

export interface CallResult {
  text: string;
  input: number;
  output: number;
  /** True when the stream was cancelled through the AbortSignal. */
  cancelled?: boolean;
}

export class ProviderError extends Error {}

let CONNECT_TIMEOUT_MS = 30_000;
let IDLE_TIMEOUT_MS = 60_000;

/** Test hook: shorten the timeouts so the automated tests do not wait 30–60 seconds. */
export function setTimeouts(opts: { connect?: number; idle?: number }): void {
  if (typeof opts.connect === 'number') CONNECT_TIMEOUT_MS = opts.connect;
  if (typeof opts.idle === 'number') IDLE_TIMEOUT_MS = opts.idle;
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/** fetch with a connect timeout that also honours the caller's AbortSignal. */
async function timedFetch(url: string, init: RequestInit, signal?: AbortSignal, timeoutMs = CONNECT_TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  let timedOut = false;
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onAbort);
  }
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (err: any) {
    if (timedOut) throw new ProviderError(`The provider did not respond within ${Math.round(timeoutMs / 1000)} s.`);
    if (err?.name === 'AbortError') throw new ProviderError('Request cancelled');
    throw new ProviderError(`Network error: ${err?.message ?? err}`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Parse a text/event-stream response, calling onData for every `data:` payload. */
async function readSse(res: Response, onData: (payload: string) => void, signal?: AbortSignal, idleMs = IDLE_TIMEOUT_MS): Promise<{ cancelled: boolean }> {
  if (!res.body) throw new ProviderError('The provider returned no response body');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        return { cancelled: true };
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      let chunk: ReadableStreamReadResult<Uint8Array>;
      const abortError = () => Object.assign(new Error('Aborted'), { name: 'AbortError' });
      try {
        chunk = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new ProviderError(`The provider stopped responding (no data for ${Math.round(idleMs / 1000)} s).`)), idleMs);
          }),
          new Promise<never>((_, reject) => {
            if (!signal) return;
            if (signal.aborted) reject(abortError());
            else signal.addEventListener('abort', () => reject(abortError()), { once: true });
          }),
        ]);
      } catch (err: any) {
        if (err instanceof ProviderError) {
          await reader.cancel().catch(() => undefined);
          throw err;
        }
        if (err?.name === 'AbortError') return { cancelled: true };
        throw new ProviderError(`Stream error: ${err?.message ?? err}`);
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload) onData(payload);
      }
    }
    return { cancelled: false };
  } finally {
    try {
      reader.releaseLock?.();
    } catch {
      /* already released */
    }
  }
}

async function errorText(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const j = JSON.parse(text);
    const msg = j?.error?.message ?? j?.error ?? j?.message;
    if (typeof msg === 'string') return msg;
    if (msg && typeof msg === 'object' && 'message' in msg) return String((msg as any).message);
  } catch {
    /* not json */
  }
  if (res.status === 401) return 'The provider rejected the API key (401). Check the key in AI Providers.';
  if (res.status === 404) return 'The provider does not know this model or endpoint (404).';
  if (res.status === 429) return 'The provider is rate limiting this key (429). Wait a moment and try again.';
  return text.slice(0, 300) || `HTTP ${res.status}`;
}

/** OpenAI-compatible /chat/completions with streaming. */
async function callOpenAiCompatible(cfg: ProviderConfig, modelId: string, messages: ChatMsg[], onDelta: (t: string) => void, signal?: AbortSignal): Promise<CallResult> {
  const res = await timedFetch(
    `${trimSlash(cfg.baseUrl)}/chat/completions`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      body: JSON.stringify({ model: modelId, messages, stream: true }),
    },
    signal,
  );
  if (!res.ok) throw new ProviderError(await errorText(res));

  let text = '';
  let input = 0;
  let output = 0;
  const { cancelled } = await readSse(
    res,
    (payload) => {
      if (payload === '[DONE]') return;
      try {
        const chunk = JSON.parse(payload);
        const delta = chunk?.choices?.[0]?.delta;
        const piece = delta?.content;
        if (typeof piece === 'string' && piece) {
          text += piece;
          onDelta(piece);
        }
        if (chunk?.usage) {
          input = chunk.usage.prompt_tokens ?? input;
          output = chunk.usage.completion_tokens ?? output;
        }
      } catch {
        /* ignore malformed chunk */
      }
    },
    signal,
  );
  if (!input && !output) output = Math.ceil(text.length / 4);
  return { text, input, output, cancelled };
}

/** Anthropic Messages API with streaming. */
async function callAnthropic(cfg: ProviderConfig, modelId: string, messages: ChatMsg[], onDelta: (t: string) => void, signal?: AbortSignal): Promise<CallResult> {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const turns = messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content }));
  const res = await timedFetch(
    `${trimSlash(cfg.baseUrl)}/v1/messages`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
        // required for direct browser/WebView calls to Anthropic
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: modelId, max_tokens: 4096, system: system || undefined, messages: turns, stream: true }),
    },
    signal,
  );
  if (!res.ok) throw new ProviderError(await errorText(res));

  let text = '';
  let input = 0;
  let output = 0;
  const { cancelled } = await readSse(
    res,
    (payload) => {
      try {
        const evt = JSON.parse(payload);
        if (evt.type === 'content_block_delta' && evt.delta?.type === 'text_delta' && evt.delta.text) {
          text += evt.delta.text;
          onDelta(evt.delta.text);
        } else if (evt.type === 'message_start' && evt.message?.usage) {
          input = evt.message.usage.input_tokens ?? input;
          output = evt.message.usage.output_tokens ?? output;
        } else if (evt.type === 'message_delta' && evt.usage) {
          output = evt.usage.output_tokens ?? output;
        }
      } catch {
        /* ignore malformed chunk */
      }
    },
    signal,
  );
  if (!input && !output) output = Math.ceil(text.length / 4);
  return { text, input, output, cancelled };
}

export function isOpenAiCompatible(api: string): boolean {
  return api.includes('openai') || api === 'pi-messages';
}

/** Stream a completion from the configured provider. */
export async function streamModel(cfg: ProviderConfig, modelId: string, messages: ChatMsg[], onDelta: (t: string) => void, signal?: AbortSignal): Promise<CallResult> {
  if (isOpenAiCompatible(cfg.api)) return callOpenAiCompatible(cfg, modelId, messages, onDelta, signal);
  if (cfg.api === 'anthropic-messages') return callAnthropic(cfg, modelId, messages, onDelta, signal);
  throw new ProviderError(
    `“${cfg.provider}” (${cfg.api}) is not supported on-device yet. Use an OpenAI-compatible or Anthropic provider, or run the TRON AI server.`,
  );
}

/** List model ids from an OpenAI-compatible endpoint (custom provider discovery / connection test). */
export async function discoverModels(baseUrl: string, apiKey: string): Promise<string[]> {
  const res = await timedFetch(`${trimSlash(baseUrl)}/models`, {
    headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
  });
  if (!res.ok) throw new ProviderError(await errorText(res));
  const body = (await res.json()) as any;
  const list = Array.isArray(body?.data) ? body.data : Array.isArray(body?.models) ? body.models : [];
  return list.map((m: any) => m.id ?? m.name).filter((x: unknown): x is string => typeof x === 'string');
}

/** Cheap connection test: does the endpoint answer with a key? */
export async function testProvider(baseUrl: string, apiKey: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await timedFetch(`${trimSlash(baseUrl)}/models`, {
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
    });
    if (res.ok) return { ok: true };
    return { ok: false, error: await errorText(res) };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}
