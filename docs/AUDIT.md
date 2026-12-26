# Repository audit (Phase 1)

Three upstream repositories were cloned (shallow) and inspected before any code was written.

## 1. OpenUltron — `codeWithNitish01/OpenUltron` (main foundation)

- **What it is:** a voice-first personal assistant for Windows and Android ("Ultron"), an Apache-2.0 derivative of
  Stanford's OpenJarvis. 171 MB checkout.
- **Stack found:** Python backend (`src/ultron`, ~12 MB of Python, `pyproject.toml` with hatchling, requires Python
  3.11–3.13), React 19 + Vite + Tauri desktop client (`frontend/`), Rust crates, Kotlin Android app, Docker/render
  deploy files.
- **Modules mapped:**
  - `src/ultron/engine/` — engine abstraction: `_base.py`, `cloud.py`, `ollama.py`, `nim.py`, `litellm.py`,
    `openai_compat_engines.py`, `apple_fm.py`, `gemma_cpp.py`, `multi.py` (multi-model routing).
  - `src/ultron/connectors/` — Google (OAuth, Gmail, Calendar, Drive, Tasks), GitHub notifications, Notion, Slack,
    Spotify, Dropbox, IMAP, RSS, weather, plus a document pipeline (`chunker.py`, `embeddings.py`,
    `embedding_store.py`, `hybrid_search.py`, `retriever.py`, `store.py`).
  - `src/ultron/mcp/` — MCP client, loader, protocol, server, transport.
  - `src/ultron/memory/` — extractor, service, store. `src/ultron/scheduler/` — scheduler.
    `src/ultron/analytics/` — event aggregator + redaction. `src/ultron/core/` — config, credentials, registry.
  - `frontend/` — React 19, Tailwind 4, `react-router`, `zustand`, `lucide-react`, `recharts`, `react-markdown`,
    `sonner`, Tauri plugins.
- **What was reusable vs. not:** the *architecture and ideas* (provider/engine abstraction, connector registry, MCP
  manager, memory service, scheduler, analytics events) are exactly the right shape for TRON AI. The *code* is bound to
  Windows/Android voice features (wake word, TTS, Pilot desktop automation, Tauri, Android Keystore) that are not part of
  the TRON AI web product, and it is Python while the required agent runtime (Pi) is TypeScript.
- **Decision:** TRON AI is a new TypeScript workspace that mirrors the OpenUltron module boundaries (engine → provider
  adapters, connectors → connector manager, memory, scheduler, MCP, analytics) and its React/Tailwind/lucide frontend
  stack, rather than forking a 171 MB desktop voice app and deleting most of it. The audit notes this trade-off
  explicitly: no OpenUltron module is imported directly; the design is re-implemented in TypeScript.

## 2. Antiagy — `sufiyan-sabeel/Antiagy` (provider/model integration reference)

- **What it is:** an Android IDE (Kotlin/Jetpack Compose, 734 Kotlin files, plus Go tooling for `netcap` and a bundled
  Termux terminal), a rebranded GPL-3.0 build of AntiGem. 63 MB checkout.
- **Provider implementation found:**
  - `ui/claude/ClaudeProvidersPage.kt` — Anthropic-compatible provider presets: OpenRouter
    (`https://openrouter.ai/api`), Kimi/Moonshot (`https://api.moonshot.ai/anthropic`, models URL
    `https://api.moonshot.ai/v1/models`), DeepSeek (`https://api.deepseek.com/anthropic`), Z.ai
    (`https://api.z.ai/api/anthropic`), plus a fully custom Anthropic-compatible endpoint.
  - `ui/codex/CodexProvidersPage.kt` — OpenAI Responses-compatible presets: Sail, OpenRouter
    (`https://openrouter.ai/api/v1`), Ollama (`http://127.0.0.1:11434/v1`), LM Studio (`http://127.0.0.1:1234/v1`).
  - `ui/opencode/OpenCodeProvidersPage.kt` — quick tiles for openai, github-copilot, claude-agent, xai, opencode,
    opencode-go, openrouter, anthropic; each provider exposes credential *methods* (API key, OAuth, device code).
  - Provider configuration is stored per agent process with base URL, models URL, static model lists (id, label,
    context length) and a "test connection" action.
- **What was reused:** the provider preset knowledge (which endpoints exist, which protocol each speaks) and the
  connection-screen pattern (test before save, editable base URL, show what is free). Re-implemented against the public
  endpoints; no Kotlin code is copied. Pi's catalog already contains OpenRouter, Moonshot, DeepSeek, Z.ai, xAI,
  GitHub Copilot, OpenCode Zen and generic OpenAI-compatible endpoints, so the presets become "custom endpoint"
  support plus documentation rather than new provider code.

## 3. Pi — `earendil-works/pi` (agent runtime)

- **What it is:** an MIT-licensed TypeScript monorepo (144 MB, npm workspaces) of packages:
  `@earendil-works/pi-ai` (unified LLM API), `pi-agent-core` (stateful agent loop with tools and events),
  `pi-coding-agent`, `pi-durable`, `pi-mcp`, `pi-schema`, `pi-telemetry`, `pi-tui`, `pi-codemode`, plus desktop apps.
- **Capabilities used:**
  - `@earendil-works/pi-ai@1.12.0` — `createModels()`, `builtinProviders()` (43 providers), `getModels()` (1,762 chat
    models with context window, max tokens, reasoning flag, input modalities and pricing), `createProvider()` +
    `openAICompletionsApi()` for custom OpenAI-compatible endpoints, `CredentialStore` for injected credentials,
    `getAuth()`/`checkAuth()` for connection tests, `models.streamSimple()` for streaming.
  - `@earendil-works/pi-agent-core@1.12.0` — `Agent` with `initialState` (system prompt, model, tools, messages),
    `subscribe()` event stream (`message_update` → `text_delta`/`thinking_delta`, `tool_execution_start/end`),
    `prompt()`, `abort()`.
- **Not used:** `pi-coding-agent` (a CLI coding agent with file/shell tools — the TRON AI web product does not need
  shell access), `pi-tui`, `pi-durable` storage (TRON AI keeps its own SQLite persistence), `pi-codemode`.
- **Decision:** Pi is the *only* runtime. TRON AI's own code supplies the system prompt, tools (knowledge search + MCP
  tools), persistence, permissions and streaming transport (SSE to the browser).

## Conflicts and compatibility requirements

| Item | Finding | Handling |
|---|---|---|
| Language | OpenUltron = Python, Pi = TypeScript | TRON AI is TypeScript end to end |
| Node version | Pi declares `openai@7` which asks for Node ≥ 22; the sandbox has Node 20.20 | Installed and exercised on Node 20; no runtime error observed in catalog load, provider registration or agent construction |
| Native modules | `better-sqlite3` (native) proved unstable in the constrained container (SIGSEGV on file-backed writes) | Replaced with `sql.js` (WASM SQLite) behind a small synchronous shim that exposes the same API; the file on disk is still a normal SQLite database |
| Vite build | Vite 7's bundled WASM step fails with a low virtual-memory ulimit | Documented: `ulimit -v unlimited` before building |
| Composio | The master prompt named Composio; the update prompt removes it | Composio is **not** a dependency. Connectors are the providers' own free OAuth APIs plus any remote MCP server the user adds |
