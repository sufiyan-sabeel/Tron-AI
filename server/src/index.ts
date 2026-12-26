import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { env } from './env.js';
import { db } from './db.js';
import { initAuth, sessionFromRequest } from './auth.js';
import { seedBuiltins } from './seed.js';
import { registerCustomProviders, models } from './providers.js';
import { startScheduler } from './services/scheduler.js';
import { coreRoutes, APP_VERSION } from './routes/core.js';
import { aiRoutes } from './routes/ai.js';
import { agentRoutes } from './routes/agents.js';
import { integrationRoutes } from './routes/integrations.js';

const PUBLIC_PATHS = new Set(['/api/auth/login', '/api/health', '/api/auth/status']);

export async function buildApp() {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' }, bodyLimit: 20 * 1024 * 1024 });

  await app.register(cookie);

  app.addHook('preHandler', async (req, reply) => {
    const url = req.url.split('?')[0];
    if (!url.startsWith('/api/')) return;
    if (PUBLIC_PATHS.has(url)) return;
    // OAuth callbacks arrive as top-level browser navigations from the provider.
    if (/^\/api\/connectors\/[^/]+\/oauth\/callback$/.test(url)) return;

    const session = sessionFromRequest(req);
    if (!session) return reply.code(401).send({ error: 'Not authenticated' });

    // CSRF: state-changing requests must carry the custom header, which a
    // cross-site HTML form cannot set and a cross-origin fetch cannot send
    // without a CORS preflight (which this server never allows).
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (req.headers['x-tron-csrf'] !== '1') {
        return reply.code(403).send({ error: 'Missing CSRF header' });
      }
    }
  });

  app.get('/api/health', async () => ({ ok: true, version: APP_VERSION, time: new Date().toISOString() }));

  app.get('/api/auth/status', async (req) => {
    const session = sessionFromRequest(req);
    return { authenticated: Boolean(session), expiresAt: session?.expiresAt ?? null };
  });

  await app.register(coreRoutes);
  await app.register(aiRoutes);
  await app.register(agentRoutes);
  await app.register(integrationRoutes);

  app.setErrorHandler((err, _req, reply) => {
    app.log.error(err);
    const status = (err as any).statusCode && (err as any).statusCode >= 400 ? (err as any).statusCode : 500;
    reply.code(status).send({ error: status === 500 ? 'Internal server error' : (err as Error).message });
  });

  // Static web client (production build) with SPA fallback.
  if (fs.existsSync(env.webDist)) {
    await app.register(fastifyStatic, { root: env.webDist, prefix: '/', wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}

async function main() {
  seedBuiltins();
  registerCustomProviders();
  const generated = initAuth();
  const app = await buildApp();
  startScheduler();

  const modelCount = models.getModels().length;
  await app.listen({ port: env.port, host: env.host });
  app.log.info(`TRON AI ${APP_VERSION} listening on http://${env.host}:${env.port}`);
  app.log.info(`Model catalog: ${models.getProviders().length} providers, ${modelCount} chat models`);
  if (generated) {
    app.log.warn(`First run: an admin password was generated and saved to ${path.join(env.dataDir, 'initial-password.txt')}`);
  }
  const shutdown = async () => {
    await app.close();
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isEntry = process.argv[1] && (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'));
if (isEntry) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
