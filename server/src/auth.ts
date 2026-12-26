import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db, getSetting, setSetting, now } from './db.js';
import { env, ensureDataDir } from './env.js';
import { randomToken, sha256 } from './crypto.js';

const SESSION_COOKIE = 'tron_session';
const SESSION_TTL_DAYS = 30;

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

/** Initialise the admin password on first boot. Returns the generated password once, if any. */
export function initAuth(): string | null {
  const existing = getSetting<{ salt: string; hash: string } | null>('auth.password', null);
  if (existing) return null;
  const password = env.adminPassword || randomToken(12);
  const salt = randomToken(16);
  setSetting('auth.password', { salt, hash: hashPassword(password, salt) });
  if (!env.adminPassword) {
    ensureDataDir();
    const file = path.join(env.dataDir, 'initial-password.txt');
    fs.writeFileSync(file, `${password}\n`, { mode: 0o600 });
    return password;
  }
  return null;
}

export function verifyPassword(password: string): boolean {
  const stored = getSetting<{ salt: string; hash: string } | null>('auth.password', null);
  if (!stored) return false;
  const candidate = Buffer.from(hashPassword(password, stored.salt), 'hex');
  const expected = Buffer.from(stored.hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

export function changePassword(current: string, next: string): boolean {
  if (!verifyPassword(current)) return false;
  const salt = randomToken(16);
  setSetting('auth.password', { salt, hash: hashPassword(next, salt) });
  db.prepare('DELETE FROM sessions').run();
  return true;
}

export function createSession(userAgent: string | undefined): { token: string; expiresAt: string } {
  const token = randomToken(32);
  const expires = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 3600 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?)').run(
    sha256(token),
    now(),
    expires,
    userAgent ?? null,
  );
  return { token, expiresAt: expires };
}

export function sessionFromRequest(req: FastifyRequest): { tokenHash: string; expiresAt: string } | null {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  const hash = sha256(token);
  const row = db.prepare('SELECT token_hash, expires_at FROM sessions WHERE token_hash = ?').get(hash) as
    | { token_hash: string; expires_at: string }
    | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
    return null;
  }
  return { tokenHash: row.token_hash, expiresAt: row.expires_at };
}

export function destroySession(req: FastifyRequest): void {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

export function setSessionCookie(reply: FastifyReply, token: string, expiresAt: string): void {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.publicUrl.startsWith('https://'),
    path: '/',
    expires: new Date(expiresAt),
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

export function listSessions() {
  return db
    .prepare('SELECT token_hash, created_at, expires_at, user_agent FROM sessions ORDER BY created_at DESC')
    .all()
    .map((r: any) => ({
      id: r.token_hash.slice(0, 12),
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      userAgent: r.user_agent,
    }));
}

export function revokeSessionByPrefix(prefix: string): number {
  const rows = db.prepare('SELECT token_hash FROM sessions').all() as { token_hash: string }[];
  let removed = 0;
  for (const r of rows) {
    if (r.token_hash.startsWith(prefix)) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(r.token_hash);
      removed++;
    }
  }
  return removed;
}
