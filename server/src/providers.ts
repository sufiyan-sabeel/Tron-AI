import {
  createModels,
  createProvider,
  envApiKeyAuth,
  type Credential,
  type CredentialInfo,
  type CredentialStore,
  type MutableModels,
} from '@earendil-works/pi-ai';
import { builtinProviders } from '@earendil-works/pi-ai/providers/all';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { db, getSetting, setSetting, now, audit } from './db.js';
import { encrypt, decrypt } from './crypto.js';

/**
 * Credential store: API keys live encrypted in the `credentials` table and are
 * resolved by pi-ai at request time. Nothing here is ever returned to a client.
 */
class DbCredentialStore implements CredentialStore {
  async read(providerId: string): Promise<Credential | undefined> {
    const row = db.prepare('SELECT ciphertext FROM credentials WHERE provider = ?').get(providerId) as
      | { ciphertext: string }
      | undefined;
    if (!row) return undefined;
    return { type: 'api_key', key: decrypt(row.ciphertext) };
  }
  async list(): Promise<readonly CredentialInfo[]> {
    const rows = db.prepare('SELECT provider FROM credentials').all() as { provider: string }[];
    return rows.map((r) => ({ providerId: r.provider, type: 'api_key' as const }));
  }
  async modify(
    providerId: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>,
  ): Promise<Credential | undefined> {
    const current = await this.read(providerId);
    const next = await fn(current);
    if (next && next.type === 'api_key' && next.key) {
      db.prepare(
        `INSERT INTO credentials (provider, ciphertext, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(provider) DO UPDATE SET ciphertext = excluded.ciphertext, updated_at = excluded.updated_at`,
      ).run(providerId, encrypt(next.key), now());
    }
    return next;
  }
  async delete(providerId: string): Promise<void> {
    db.prepare('DELETE FROM credentials WHERE provider = ?').run(providerId);
  }
}

export const credentialStore = new DbCredentialStore();

export const models: MutableModels = createModels({ credentials: credentialStore });

for (const p of builtinProviders()) models.setProvider(p);

export interface CustomProviderConfig {
  id: string;
  name: string;
  baseUrl: string;
  /** Optional note about pricing / limits shown in the UI before connecting. */
  note?: string;
}

const BUILTIN_IDS = new Set(models.getProviders().map((p) => p.id));

/** OpenAI-compatible endpoints the user adds themselves (Ollama, LM Studio, vLLM, a gateway...). */
export function registerCustomProviders(): void {
  const custom = getSetting<CustomProviderConfig[]>('providers.custom', []);
  for (const c of custom) {
    if (BUILTIN_IDS.has(c.id)) continue;
    try {
      models.setProvider(
        createProvider({
          id: c.id,
          name: c.name,
          baseUrl: c.baseUrl,
          auth: { apiKey: envApiKeyAuth(`${c.name} API key`, []) },
          models: [],
          fetchModels: (async ({ signal }: any) => {
            const keyRow = db.prepare('SELECT ciphertext FROM credentials WHERE provider = ?').get(c.id) as
              | { ciphertext: string }
              | undefined;
            const res = await fetch(`${c.baseUrl.replace(/\/$/, '')}/models`, {
              headers: keyRow ? { Authorization: `Bearer ${decrypt(keyRow.ciphertext)}` } : {},
              signal,
            });
            if (!res.ok) throw new Error(`Model discovery failed: HTTP ${res.status}`);
            const body = (await res.json()) as { data?: { id: string }[] };
            const list = Array.isArray(body.data) ? body.data : [];
            return list.slice(0, 500).map((m: any) => ({
              id: m.id,
              name: m.id,
              api: 'openai-completions',
              provider: c.id,
              baseUrl: c.baseUrl,
              reasoning: false,
              input: ['text'],
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
              contextWindow: 0,
              maxTokens: 0,
            }));
          }) as any,
          api: openAICompletionsApi(),
        }),
      );
    } catch (err) {
      console.error(`Failed to register custom provider ${c.id}:`, err);
    }
  }
}

export function listCustomProviders(): CustomProviderConfig[] {
  return getSetting<CustomProviderConfig[]>('providers.custom', []);
}

export function addCustomProvider(input: { id: string; name: string; baseUrl: string; note?: string }) {
  const id = input.id.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
  if (!id) throw new Error('Provider id is required');
  if (BUILTIN_IDS.has(id)) throw new Error('That id is used by a built-in provider');
  if (!/^https?:\/\//.test(input.baseUrl)) throw new Error('Base URL must start with http:// or https://');
  const list = listCustomProviders().filter((p) => p.id !== id);
  list.push({ id, name: input.name.trim() || id, baseUrl: input.baseUrl.replace(/\/$/, ''), note: input.note });
  setSetting('providers.custom', list);
  registerCustomProviders();
  audit('provider.custom.add', id, { baseUrl: input.baseUrl });
  return { id, name: input.name, baseUrl: input.baseUrl };
}

export function removeCustomProvider(id: string) {
  setSetting(
    'providers.custom',
    listCustomProviders().filter((p) => p.id !== id),
  );
  db.prepare('DELETE FROM credentials WHERE provider = ?').run(id);
  audit('provider.custom.remove', id);
}

export function isConfigured(providerId: string): boolean {
  const row = db.prepare('SELECT 1 AS x FROM credentials WHERE provider = ?').get(providerId);
  if (row) return true;
  // Environment variables (e.g. OPENAI_API_KEY) are also a valid configuration.
  return Object.keys(process.env).some((k) => k.endsWith('_API_KEY') && k.toLowerCase().includes(providerId.toLowerCase()));
}

export function setProviderKey(providerId: string, apiKey: string) {
  db.prepare(
    `INSERT INTO credentials (provider, ciphertext, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(provider) DO UPDATE SET ciphertext = excluded.ciphertext, updated_at = excluded.updated_at`,
  ).run(providerId, encrypt(apiKey), now());
  audit('provider.key.set', providerId);
}

export function removeProviderKey(providerId: string) {
  db.prepare('DELETE FROM credentials WHERE provider = ?').run(providerId);
  audit('provider.key.remove', providerId);
}

export interface ProviderView {
  id: string;
  name: string;
  configured: boolean;
  builtin: boolean;
  modelCount: number;
  baseUrl?: string;
  note?: string;
}

export function listProviders(): ProviderView[] {
  const custom = listCustomProviders();
  return models.getProviders().map((p) => {
    const c = custom.find((x) => x.id === p.id);
    return {
      id: p.id,
      name: p.name ?? p.id,
      configured: isConfigured(p.id),
      builtin: BUILTIN_IDS.has(p.id),
      modelCount: models.getModels(p.id).length,
      baseUrl: (p as any).baseUrl,
      note: c?.note,
    };
  });
}

export interface ModelView {
  provider: string;
  id: string;
  name: string;
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
  input: string[];
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  api: string;
}

export function listModels(filter: { provider?: string; q?: string } = {}): ModelView[] {
  const all = filter.provider ? models.getModels(filter.provider) : models.getModels();
  const q = (filter.q || '').toLowerCase();
  return all
    .filter((m) => !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
    .map((m) => ({
      provider: m.provider,
      id: m.id,
      name: m.name,
      contextWindow: m.contextWindow,
      maxTokens: m.maxTokens,
      reasoning: m.reasoning,
      input: m.input,
      cost: m.cost,
      api: m.api,
    }));
}

export async function testProvider(providerId: string): Promise<{ ok: boolean; source?: string; error?: string }> {
  try {
    const check = await models.checkAuth(providerId);
    if (!check) return { ok: false, error: 'No credential found for this provider' };
    const auth = await models.getAuth(providerId);
    return { ok: Boolean(auth), source: auth?.source ?? check.source };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}

/** Default provider/model stored in settings; used when a conversation has none. */
export function getDefaultModel(): { provider: string; model: string } | null {
  return getSetting<{ provider: string; model: string } | null>('ai.defaultModel', null);
}

export function setDefaultModel(provider: string, model: string): void {
  setSetting('ai.defaultModel', { provider, model });
  audit('ai.defaultModel', `${provider}/${model}`);
}

export function resolveModel(provider: string | null | undefined, modelId: string | null | undefined) {
  if (provider && modelId) {
    const m = models.getModel(provider, modelId);
    if (m) return m;
  }
  const d = getDefaultModel();
  if (d) {
    const m = models.getModel(d.provider, d.model);
    if (m) return m;
  }
  return null;
}
