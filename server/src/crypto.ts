import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { env, ensureDataDir } from './env.js';

/**
 * Credential encryption.
 *
 * Every secret (AI provider API keys, connector OAuth tokens, MCP auth headers) is
 * encrypted with AES-256-GCM before it touches the database. The key lives in
 * TRON_MASTER_KEY, or in `<dataDir>/master.key` (chmod 600) when the environment
 * variable is not set. Secrets never leave the server: API responses only ever
 * report `configured: true/false`.
 */

function loadMasterKey(): Buffer {
  if (env.masterKey) {
    const buf = /^[0-9a-f]{64}$/i.test(env.masterKey)
      ? Buffer.from(env.masterKey, 'hex')
      : Buffer.from(env.masterKey, 'base64');
    if (buf.length !== 32) throw new Error('TRON_MASTER_KEY must be 32 bytes (hex or base64)');
    return buf;
  }
  ensureDataDir();
  const file = path.join(env.dataDir, 'master.key');
  if (fs.existsSync(file)) return Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
  const key = crypto.randomBytes(32);
  fs.writeFileSync(file, key.toString('hex'), { mode: 0o600 });
  return key;
}

const key = loadMasterKey();

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join('.');
}

export function decrypt(payload: string): string {
  const [version, ivB64, tagB64, ctB64] = payload.split('.');
  if (version !== 'v1') throw new Error('Unsupported ciphertext version');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
}

/** Mask a secret for display: never returns more than the last 4 characters. */
export function mask(secret: string): string {
  if (secret.length <= 4) return '••••';
  return `••••${secret.slice(-4)}`;
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}
