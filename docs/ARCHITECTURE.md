# TRON AI — architecture

## Layers

```
web/  React SPA  ──►  server/ Fastify API  ──►  services  ──►  SQLite (sql.js snapshot) + filesystem
                                        │
                                        ├──►  @earendil-works/pi-ai         (providers, model catalog, streaming)
                                        ├──►  @earendil-works/pi-agent-core (agent loop, tools, events)
                                        ├──►  GitHub / Google / Discord REST APIs (user's own OAuth tokens)
                                        └──►  remote MCP servers (Streamable HTTP, JSON-RPC 2.0)
```

| Module | File | Responsibility |
|---|---|---|
| Config | `server/src/env.ts` | env parsing, data directory |
| Database | `server/src/db.ts`, `sqlite.ts` | schema migrations (v1), settings, audit log, notifications, usage events; sql.js shim with debounced atomic snapshot |
| Crypto | `server/src/crypto.ts` | AES-256-GCM encrypt/decrypt, key loading (`TRON_MASTER_KEY` or `data/master.key`), masking, hashing |
| Auth | `server/src/auth.ts` | scrypt password hash, session tokens (hashed at rest), cookie helpers, session listing/revocation |
| Providers | `server/src/providers.ts` | `createModels()` + 43 built-in providers, custom OpenAI-compatible providers, DB-backed `CredentialStore`, model listing, default model, connection test |
| Runtime | `server/src/runtime.ts` | builds system prompt (agent prompt + memory + skills + plugins), tool loadout (knowledge search, MCP tools), runs `Agent`, maps events to SSE, records usage |
| Memory | `server/src/services/memory.ts` | CRUD, categories, secret rejection, prompt context injection |
| Knowledge | `server/src/services/knowledge.ts` | collections, documents, chunking, hashing embeddings, cosine search, stats |
| Scheduler | `server/src/services/scheduler.ts` | cron/one-off next-run calculation (cron-parser), persistent next_run_at, duplicate-run guard, run history, notifications |
| MCP | `server/src/services/mcp.ts` | Streamable-HTTP JSON-RPC client (initialize → tools/list → tools/call), tool enable/disable, status |
| Connectors | `server/src/services/connectors.ts` | connector registry with free-tier notes, OAuth state + authorize URL + code exchange + refresh, token storage, PAT connect for GitHub |
| GitHub | `server/src/services/github.ts` | REST calls with 60 s cache (`github_cache`), error mapping (rate limit, 401) |
| Google / Discord | `server/src/services/google.ts`, `discord.ts` | Drive, Gmail (metadata), Calendar, Discord user/guilds |
| Routes | `server/src/routes/core.ts`, `ai.ts`, `agents.ts`, `integrations.ts` | REST + SSE endpoints |
| Seed | `server/src/seed.ts` | 7 built-in agents, 5 built-in skills, 3 built-in plugins |
| Web | `web/src/App.tsx`, `components/Layout.tsx`, `pages/*` | router, sidebar/topbar shell, 21 pages |
| Brand assets | `web/public/brand/*`, `web/public/manifest.webmanifest` | official logo set derived from the supplied artwork (see `docs/BRANDING.md`) |

## Data model (SQLite, migration v1)

`settings`, `sessions`, `credentials`, `conversations`, `messages`, `agents`, `agent_runs`, `memories`, `schedules`,
`schedule_runs`, `skills`, `plugins`, `mcp_servers`, `connectors`, `projects`, `project_tasks`, `project_milestones`,
`project_files`, `project_agents`, `project_conversations`, `knowledge_collections`, `knowledge_documents`,
`knowledge_chunks`, `usage_events`, `audit_log`, `notifications`, `github_cache`, `dashboard_layout`,
`schema_migrations`.

Migrations are an ordered array in `db.ts`; each is applied once inside a transaction and recorded.

## Request flows

**Chat (streaming).** `POST /api/chat` → validate provider configured → create/reuse conversation → store the user
message → hijack the reply and write `text/event-stream` frames → `runAgent()` constructs an `Agent` with history
replayed from the `messages` table (assistant messages replay as text-only blocks), emits `meta`, `text_delta`,
`thinking_delta`, `tool_start`, `tool_end`, `done`, then persists the assistant message with usage metadata and sends
`saved` + `end`. Client abort closes the connection, which aborts the `AbortController` and calls `agent.abort()`.
`POST /api/conversations/:id/regenerate` repeats the last user turn; `PATCH /api/messages/:id` edits a user message and
drops everything after it.

**Agent execution.** `POST /api/agents/:id/run` and scheduled runs call the same `runAgent()` and write an
`agent_runs` row (status, output, tokens, cost, latency).

**Scheduler.** `startScheduler()` ticks every 30 s; due schedules (`enabled = 1 AND next_run_at <= now AND
requires_confirmation = 0`) run sequentially. `next_run_at` is advanced and persisted *before* the work starts, and an
in-process `running` set prevents concurrent duplicates. One-time tasks disable themselves after running. Failures and
successes both create notifications.

**Knowledge.** Upload (text read in the browser) → document row → staged text → `indexDocument()` chunks, embeds with
a 512-dimension feature-hashing vectorizer (words + bigrams, L2-normalised) and stores JSON vectors → search is cosine
similarity over indexed chunks. `knowledge_search` is exposed to agents as a tool only when at least one document is
indexed.

**MCP.** Add server → `connectServer()` runs `initialize`, `notifications/initialized`, `tools/list`, persists tools →
tool enable/disable is per server → an agent gets a tool only if `serverId:toolName` is in its `mcp_tools` list *and*
its `externalActions` permission is on.

**OAuth connectors.** `POST /api/connectors/:app/oauth/start` creates a single-use state and returns the provider's
authorize URL → the provider redirects to `/api/connectors/:app/oauth/callback` (public route) → state is validated and
consumed → code exchanged → account identity fetched → token bundle encrypted into `connectors.token_cipher` → HTML
page redirects to `/connectors?connected=<app>&status=ok`. Google/Discord tokens refresh automatically before use.

## Design decisions

1. **SQLite via sql.js, snapshot to disk.** Same SQL schema and a standard SQLite file, but no native module. Writes
   mark the DB dirty; a 400 ms debounced flush writes `tron-ai.sqlite` atomically (tmp + rename). `SIGINT`/`SIGTERM`
   flush before exit.
2. **One runtime.** Pi is used for every model call; there is no second engine to keep in sync. The UI never talks to a
   provider directly — it only knows `provider` + `model` ids from `/api/models`.
3. **Catalog is the source of truth for model facts.** Context window, max tokens, modality and pricing come from
   `@earendil-works/pi-ai`; the UI shows "not listed" instead of guessing.
4. **No invented statistics.** Dashboard and analytics read `usage_events`, `agent_runs`, `schedule_runs` and table
   counts; empty states say "no data".
5. **Secrets never leave the server.** Responses expose only booleans and masked metadata.
