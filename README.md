# TRON AI — Intelligence, Unified.

Your Personal AI Operating System. Created by **Umaiz Sufiyan**.

TRON AI is a self-hosted AI assistant platform: chat with any AI provider you have a key for, run agents with tools,
schedule recurring tasks, keep a user-controlled memory, search your own documents, and connect free services
(GitHub, Google Drive, Gmail, Google Calendar, Discord and any remote MCP server) — all in one dark-graphite interface
on desktop and Android browsers.

```
tron-ai/
  server/   Fastify API + agent runtime + scheduler + knowledge base (TypeScript, SQLite via sql.js)
  web/      React 19 + Vite + Tailwind v4 single-page client
  android/  Android client (WebView shell for your server) + APK build workflow
  docs/     Architecture, repository audit, implementation plan, known limitations
```

## Quick start

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run build          # builds the web client and the server

cp server/.env.example server/.env   # then edit if needed
npm start              # http://localhost:8787
```

On first start, if `TRON_ADMIN_PASSWORD` is not set, a random admin password is generated and written to
`data/initial-password.txt` (relative to `TRON_DATA_DIR`, default `../data` from the server folder). Sign in with it and
change it in **Settings → Security**.

> In containers with a low virtual-memory limit, run `ulimit -v unlimited` before `npm run build`. Vite's WASM step
> needs the address space.

### Development

```bash
npm run dev:server     # API on :8787 with watch
npm run dev:web        # Vite on :5173, proxies /api to :8787
```

### Configuration (server/.env)

| Variable | Purpose |
|---|---|
| `PORT` / `HOST` | API listen address (default `8787` / `127.0.0.1`) |
| `TRON_DATA_DIR` | Where the database and key files live (default `../data`) |
| `TRON_ADMIN_PASSWORD` | Admin password used on first run |
| `TRON_MASTER_KEY` | 32-byte key (hex/base64) for credential encryption. Generated into `data/master.key` if absent |
| `TRON_PUBLIC_URL` | Public URL, used to build OAuth redirect URIs (default `http://localhost:8787`) |
| `GITHUB_OAUTH_CLIENT_ID` / `_SECRET` | GitHub OAuth App (optional — a personal access token also works) |
| `GOOGLE_OAUTH_CLIENT_ID` / `_SECRET` | Google OAuth client for Drive, Gmail and Calendar |
| `DISCORD_OAUTH_CLIENT_ID` / `_SECRET` | Discord OAuth2 application |

Redirect URI to register with each provider: `${TRON_PUBLIC_URL}/api/connectors/<app>/oauth/callback`
(app is `github`, `google-drive`, `gmail`, `google-calendar` or `discord`).

## What is in the product

## Android app (standalone — no server)

Release APKs are published on the [Releases](https://github.com/sufiyan-sabeel/Tron-AI/releases) page:

| APK | CPU |
|---|---|
| `tron-ai-android-<version>-arm64-v8a.apk` | 64-bit ARM phones |
| `tron-ai-android-<version>-armeabi-v7a.apk` | 32-bit ARM phones |
| `tron-ai-android-<version>-universal.apk` | arm64 + armv7 + x86_64 |

The Android build is **self-contained**: the full TRON AI interface and a small on-device API run inside the app.
Add a provider API key on the phone and chat — nothing else is needed. Data lives on the device (localStorage).

- The app bundle is built with `npm run build:local --workspace web` and copied to `android/app/src/main/assets/www`.
- In the app, `web/src/local/localApi.ts` answers every `/api/*` call from on-device storage and calls the AI
  provider directly (OpenAI-compatible + Anthropic).
- Google Drive / Gmail / Calendar / Discord sign-in and some scheduled tasks still need the server version.

See [android/README.md](android/README.md) for install steps, limits and signing.

## Brand assets

The official glass-emblem artwork lives in `web/public/brand/` (app icon, logo sizes, transparent emblem, favicon,
PWA icons). See [docs/BRANDING.md](docs/BRANDING.md) for the full asset list, how each file was produced and the
colour tokens.

## Screens

| Area | Page | Notes |
|---|---|---|
| Chat | `/chat` | Streaming responses, Markdown, code copy, edit + regenerate, stop, text attachments, export, conversation storage |
| Providers & models | `/providers`, `/models` | 43 providers / 1,762 chat models from the Pi catalog, API keys encrypted server-side, custom OpenAI-compatible endpoints |
| Agents | `/agents` | 7 built-in agents, per-agent prompt/model/skills/MCP tools/permissions, real execution history |
| Memory | `/memory` | 5 categories, search, enable/disable, export, automatic secret rejection |
| Schedule | `/schedule` | Persistent backend scheduler (one-time, daily, weekly, cron, time zones), run history |
| Skills | `/skills` | Built-in and custom instruction packs, assignable per agent |
| Plugins | `/plugins` | Standing instructions applied to every agent, install/uninstall/configure |
| Knowledge base | `/knowledge` | Collections, chunking, local embeddings, cosine search, re-index, citations |
| MCP | `/mcp` | Remote Streamable-HTTP MCP servers: connect, tool discovery, per-tool toggle, direct tool calls |
| Connectors | `/connectors` | GitHub, Google Drive, Gmail, Google Calendar, Discord — free tiers shown before connecting |
| GitHub | `/github` | Repositories, search, branches, commits, issues, pull requests, workflows, activity |
| Projects | `/projects` | All/Active/Archived, overview, **project dashboard**, tasks, progress, milestones, files, conversations, agents, repo linking, settings |
| Dashboard | `/` | 15 live panels, reorder / enable / disable, layout persisted |
| Notifications | `/notifications` | Backend notifications from scheduled tasks and errors |
| Usage & analytics | `/analytics` | Real recorded metrics; unavailable metrics say so |
| Settings | `/settings` | Theme (dark/light/system), accent, password, sessions, audit log, data |

## Design

AMOLED graphite background `#0B0D10`, sidebar `#101317`, surface `#171B20`, elevated `#1D232A`, text `#F4F5F6`,
secondary `#929AA5`, borders `#292F36`, accent `#D94B4B`. Light theme is available in Settings. The layout is
responsive down to phone widths (slide-in sidebar, stacked cards, scrollable tables).

## Checks

```bash
npm run typecheck   # server + web TypeScript
npm run lint        # ESLint (typescript-eslint)
npm run build       # vite build + tsc
npm test            # node --test server/test
```

## Security model

- API keys, OAuth tokens and MCP bearer tokens are encrypted with AES-256-GCM before storage and are never returned by
  any API response (only `configured: true/false`).
- Session cookie is `httpOnly`, `SameSite=Lax`; state-changing requests also require the `x-tron-csrf` header.
- Login attempts, credential changes, connector changes and MCP tool calls are written to an audit log.
- Memories reject anything that looks like an API key, password or token.
- Agents cannot call MCP tools with side effects unless **External actions** is enabled on that agent.
- Tasks that may act outside TRON AI can be marked *manual run only*.

## Documentation

- [docs/BRANDING.md](docs/BRANDING.md) — logo asset set, how it was produced, colour tokens
- [docs/AUDIT.md](docs/AUDIT.md) — what was found in OpenUltron, Antiagy and Pi, and what was reused
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — modules, data model, request flows
- [docs/IMPLEMENTATION-PLAN.md](docs/IMPLEMENTATION-PLAN.md) — the build plan and the status of every item
- [docs/KNOWN-LIMITATIONS.md](docs/KNOWN-LIMITATIONS.md) — what is not done, and why

## Licence and attribution

Apache-2.0. TRON AI builds on OpenUltron (Apache-2.0), Antiagy (GPL-3.0, provider presets and connection patterns) and
Pi (MIT, agent runtime and model catalog). See [NOTICE](NOTICE). Third-party projects are not presented as original
TRON AI work.
