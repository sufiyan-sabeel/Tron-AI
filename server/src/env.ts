import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';

const root = process.cwd();

export const env = {
  /** Directory holding the SQLite database and uploaded knowledge files. */
  dataDir: process.env.TRON_DATA_DIR || path.resolve(root, '..', 'data'),
  port: Number(process.env.PORT || 8787),
  host: process.env.HOST || '127.0.0.1',
  /** 32-byte key (hex or base64) used to encrypt credentials at rest. Generated on first run when absent. */
  masterKey: process.env.TRON_MASTER_KEY || '',
  adminPassword: process.env.TRON_ADMIN_PASSWORD || '',
  /** Public base URL of the app, used to build OAuth redirect URIs. */
  publicUrl: process.env.TRON_PUBLIC_URL || `http://localhost:${process.env.PORT || 8787}`,
  github: {
    clientId: process.env.GITHUB_OAUTH_CLIENT_ID || '',
    clientSecret: process.env.GITHUB_OAUTH_CLIENT_SECRET || '',
  },
  google: {
    clientId: process.env.GOOGLE_OAUTH_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET || '',
  },
  discord: {
    clientId: process.env.DISCORD_OAUTH_CLIENT_ID || '',
    clientSecret: process.env.DISCORD_OAUTH_CLIENT_SECRET || '',
  },
  webDist: process.env.TRON_WEB_DIST || path.resolve(root, '..', 'web', 'dist'),
};

export function ensureDataDir(): void {
  fs.mkdirSync(env.dataDir, { recursive: true });
  fs.mkdirSync(path.join(env.dataDir, 'uploads'), { recursive: true });
}
