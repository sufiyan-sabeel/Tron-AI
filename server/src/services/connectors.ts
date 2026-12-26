import { db, now, audit } from '../db.js';
import { encrypt, decrypt, randomToken } from '../crypto.js';
import { env } from '../env.js';

export type ConnectorApp = 'github' | 'google-drive' | 'gmail' | 'google-calendar' | 'discord';

export interface ConnectorDef {
  app: ConnectorApp;
  name: string;
  category: 'Development' | 'Storage' | 'Communication' | 'Calendar';
  description: string;
  /** Shown to the user BEFORE they connect, so nobody is surprised by a bill. */
  pricing: string;
  cost: 'free';
  auth: 'oauth' | 'token';
  scopes: string[];
  docsUrl: string;
  envKeys?: string[];
}

export const CONNECTORS: ConnectorDef[] = [
  {
    app: 'github',
    name: 'GitHub',
    category: 'Development',
    description: 'Repositories, branches, commits, issues, pull requests, workflow runs and activity. Read-only unless you explicitly confirm a write.',
    pricing: 'Free for public and private repositories. The authenticated REST API allows 5,000 requests per hour per user.',
    cost: 'free',
    auth: 'oauth',
    scopes: ['read:user', 'repo', 'read:org', 'workflow'],
    docsUrl: 'https://docs.github.com/en/rest',
    envKeys: ['GITHUB_OAUTH_CLIENT_ID', 'GITHUB_OAUTH_CLIENT_SECRET'],
  },
  {
    app: 'google-drive',
    name: 'Google Drive',
    category: 'Storage',
    description: 'List and search files in your Drive. Read-only scope.',
    pricing: 'Free with any Google account. 15 GB is shared across Drive, Gmail and Photos; Google One storage is paid and not required.',
    cost: 'free',
    auth: 'oauth',
    scopes: ['https://www.googleapis.com/auth/drive.readonly'],
    docsUrl: 'https://developers.google.com/drive/api/reference/rest/v3',
    envKeys: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET'],
  },
  {
    app: 'gmail',
    name: 'Gmail',
    category: 'Communication',
    description: 'Read your recent mail and search messages. Read-only: TRON AI never sends or deletes mail.',
    pricing: 'Free with a Google account. The Gmail API has a free daily quota; read-only access stays well inside it.',
    cost: 'free',
    auth: 'oauth',
    scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
    docsUrl: 'https://developers.google.com/gmail/api/reference/rest',
    envKeys: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET'],
  },
  {
    app: 'google-calendar',
    name: 'Google Calendar',
    category: 'Calendar',
    description: 'Read upcoming events from your primary calendar.',
    pricing: 'Free with a Google account.',
    cost: 'free',
    auth: 'oauth',
    scopes: ['https://www.googleapis.com/auth/calendar.readonly'],
    docsUrl: 'https://developers.google.com/calendar/api/v3/reference',
    envKeys: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET'],
  },
  {
    app: 'discord',
    name: 'Discord',
    category: 'Communication',
    description: 'See your Discord account and the servers you belong to.',
    pricing: 'Free. OAuth2 access and bot accounts cost nothing.',
    cost: 'free',
    auth: 'oauth',
    scopes: ['identify', 'guilds'],
    docsUrl: 'https://discord.com/developers/docs/reference',
    envKeys: ['DISCORD_OAUTH_CLIENT_ID', 'DISCORD_OAUTH_CLIENT_SECRET'],
  },
];

export interface ConnectorRow {
  app: string;
  status: string;
  account: string | null;
  scopes: string;
  token_cipher: string | null;
  meta: string;
  connected_at: string | null;
  updated_at: string;
}

export interface TokenBundle {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  tokenType?: string;
  extra?: Record<string, unknown>;
}

export function getConnector(app: string): ConnectorRow | undefined {
  return db.prepare('SELECT * FROM connectors WHERE app = ?').get(app) as ConnectorRow | undefined;
}

export function getToken(app: string): TokenBundle | null {
  const row = getConnector(app);
  if (!row || row.status !== 'connected' || !row.token_cipher) return null;
  try {
    return JSON.parse(decrypt(row.token_cipher)) as TokenBundle;
  } catch {
    return null;
  }
}

export function saveToken(app: string, token: TokenBundle, meta: { account?: string; scopes?: string[]; extra?: Record<string, unknown> } = {}) {
  const existing = getConnector(app);
  const merged: TokenBundle = {
    ...token,
    refreshToken: token.refreshToken ?? (existing?.token_cipher ? safeToken(app)?.refreshToken : undefined),
  };
  db.prepare(
    `INSERT INTO connectors (app, status, account, scopes, token_cipher, meta, connected_at, updated_at)
     VALUES (?, 'connected', ?, ?, ?, ?, ?, ?)
     ON CONFLICT(app) DO UPDATE SET status = 'connected', account = excluded.account, scopes = excluded.scopes,
       token_cipher = excluded.token_cipher, meta = excluded.meta, connected_at = excluded.connected_at, updated_at = excluded.updated_at`,
  ).run(
    app,
    meta.account ?? existing?.account ?? null,
    JSON.stringify(meta.scopes ?? (existing ? JSON.parse(existing.scopes) : [])),
    encrypt(JSON.stringify(merged)),
    JSON.stringify(meta.extra ?? {}),
    now(),
    now(),
  );
  audit('connector.connect', app, { account: meta.account });
}

function safeToken(app: string): TokenBundle | null {
  try {
    const row = getConnector(app);
    return row?.token_cipher ? (JSON.parse(decrypt(row.token_cipher)) as TokenBundle) : null;
  } catch {
    return null;
  }
}

export function disconnect(app: string) {
  db.prepare(
    `UPDATE connectors SET status = 'disconnected', token_cipher = NULL, account = NULL, updated_at = ? WHERE app = ?`,
  ).run(now(), app);
  audit('connector.disconnect', app);
}

export function listConnectors() {
  return CONNECTORS.map((def) => {
    const row = getConnector(def.app);
    const token = getToken(def.app);
    return {
      ...def,
      status: row?.status === 'connected' && token ? 'connected' : 'disconnected',
      account: row?.account ?? null,
      connectedAt: row?.connected_at ?? null,
      scopesGranted: row ? JSON.parse(row.scopes) : [],
      /** Whether the server has the OAuth app credentials needed to run the flow. */
      oauthConfigured: hasOAuthEnv(def.app),
    };
  });
}

function envKey(k: string): string | null {
  const map: Record<string, string> = {
    GITHUB_OAUTH_CLIENT_ID: env.github.clientId,
    GITHUB_OAUTH_CLIENT_SECRET: env.github.clientSecret,
    GOOGLE_OAUTH_CLIENT_ID: env.google.clientId,
    GOOGLE_OAUTH_CLIENT_SECRET: env.google.clientSecret,
    DISCORD_OAUTH_CLIENT_ID: env.discord.clientId,
    DISCORD_OAUTH_CLIENT_SECRET: env.discord.clientSecret,
  };
  return map[k] ?? '';
}

export function hasOAuthEnv(app: ConnectorApp): boolean {
  const def = CONNECTORS.find((c) => c.app === app);
  if (!def?.envKeys) return false;
  return def.envKeys.every((k) => Boolean(envKey(k)));
}

// ---- OAuth state (single-process, short-lived) ----
const pendingStates = new Map<string, { app: ConnectorApp; createdAt: number; redirectTo?: string }>();

export function createOAuthState(app: ConnectorApp, redirectTo?: string): string {
  const state = randomToken(16);
  pendingStates.set(state, { app, createdAt: Date.now(), redirectTo });
  // expire old states
  for (const [k, v] of pendingStates) if (Date.now() - v.createdAt > 15 * 60 * 1000) pendingStates.delete(k);
  return state;
}

export function consumeOAuthState(state: string): { app: ConnectorApp; redirectTo?: string } | null {
  const found = pendingStates.get(state);
  if (!found) return null;
  pendingStates.delete(state);
  if (Date.now() - found.createdAt > 15 * 60 * 1000) return null;
  return { app: found.app, redirectTo: found.redirectTo };
}

export function oauthRedirectUri(app: ConnectorApp): string {
  return `${env.publicUrl.replace(/\/$/, '')}/api/connectors/${app}/oauth/callback`;
}

export function authorizeUrl(app: ConnectorApp, state: string): string | null {
  const redirect = encodeURIComponent(oauthRedirectUri(app));
  if (app === 'github') {
    if (!env.github.clientId) return null;
    return `https://github.com/login/oauth/authorize?client_id=${env.github.clientId}&redirect_uri=${redirect}&scope=${encodeURIComponent('read:user repo read:org workflow')}&state=${state}`;
  }
  if (app === 'discord') {
    if (!env.discord.clientId) return null;
    return `https://discord.com/api/oauth2/authorize?client_id=${env.discord.clientId}&redirect_uri=${redirect}&response_type=code&scope=${encodeURIComponent('identify guilds')}&state=${state}`;
  }
  // Google apps
  const def = CONNECTORS.find((c) => c.app === app);
  if (!env.google.clientId || !def) return null;
  return (
    `https://accounts.google.com/o/oauth2/v2/auth?client_id=${env.google.clientId}&redirect_uri=${redirect}` +
    `&response_type=code&access_type=offline&prompt=consent&include_granted_scopes=true` +
    `&scope=${encodeURIComponent(def.scopes.join(' '))}&state=${state}`
  );
}

export async function exchangeCode(app: ConnectorApp, code: string): Promise<TokenBundle> {
  const redirect = oauthRedirectUri(app);
  if (app === 'github') {
    const res = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        client_id: env.github.clientId,
        client_secret: env.github.clientSecret,
        code,
        redirect_uri: redirect,
      }),
    });
    const body = (await res.json()) as any;
    if (!body.access_token) throw new Error(body.error_description || body.error || 'GitHub did not return an access token');
    return { accessToken: body.access_token, tokenType: body.token_type };
  }
  if (app === 'discord') {
    const body = new URLSearchParams({
      client_id: env.discord.clientId,
      client_secret: env.discord.clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirect,
    });
    const res = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
    const data = (await res.json()) as any;
    if (!data.access_token) throw new Error(data.error_description || 'Discord did not return an access token');
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
      tokenType: data.token_type,
    };
  }
  const body = new URLSearchParams({
    client_id: env.google.clientId,
    client_secret: env.google.clientSecret,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirect,
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = (await res.json()) as any;
  if (!data.access_token) throw new Error(data.error_description || 'Google did not return an access token');
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    tokenType: data.token_type,
  };
}

/** Refresh an expired Google/Discord access token using the stored refresh token. */
export async function refreshTokenIfNeeded(app: ConnectorApp): Promise<TokenBundle | null> {
  const token = getToken(app);
  if (!token) return null;
  if (!token.expiresAt || token.expiresAt > Date.now() + 60_000) return token;
  if (!token.refreshToken) return token;
  let data: any;
  if (app === 'discord') {
    const res = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.discord.clientId,
        client_secret: env.discord.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: token.refreshToken,
      }),
    });
    data = await res.json();
  } else {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: env.google.clientId,
        client_secret: env.google.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: token.refreshToken,
      }),
    });
    data = await res.json();
  }
  if (!data.access_token) return token;
  const next: TokenBundle = {
    ...token,
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? token.refreshToken,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  saveToken(app, next);
  return next;
}

/** Connect a connector with a personal access token (GitHub only). */
export async function connectWithToken(app: ConnectorApp, token: string): Promise<{ account: string }> {
  if (app !== 'github') throw new Error('Token connection is only supported for GitHub');
  const res = await fetch('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (!res.ok) throw new Error(`GitHub rejected the token (HTTP ${res.status})`);
  const user = (await res.json()) as any;
  saveToken(app, { accessToken: token, tokenType: 'bearer' }, { account: user.login, scopes: [] });
  return { account: user.login };
}
