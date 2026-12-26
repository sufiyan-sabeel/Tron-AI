# Known limitations

These are honest gaps in the current build. Nothing here is hidden behind a fake control.

## Not verified in the build environment
- **Live model responses.** No provider API key was available, so `POST /api/chat` was verified up to the
  "provider configured" guard and the streaming code path was exercised only by type-checking and the headless UI pass.
  Add a key in AI Providers, set a default model, and send a message to confirm end to end.
- **OAuth connectors.** The GitHub / Google / Discord flows need registered OAuth apps and a public redirect URI.
  Without them the Connect button explains exactly which environment variables and redirect URI are required.
  GitHub can be connected with a personal access token without any OAuth app.
- **MCP servers.** The Streamable-HTTP client (initialize → tools/list → tools/call, JSON and SSE responses) is
  implemented but was not exercised against a live third-party server.

## Deliberate scope limits
- **Knowledge base reads text formats only** (.txt, .md, .csv, .json, source code). PDF and DOCX extraction is not
  implemented; the upload hint says so.
- **Embeddings are local hashing vectors**, not a neural model. Search is lexical (word + bigram features), so
  paraphrased questions may miss. Swapping in a hosted embedding provider means replacing `embed()` in
  `server/src/services/knowledge.ts`.
- **Plugins are instruction packs.** There is no sandboxed third-party code execution, by design (the security section
  of the brief forbids running untrusted plugin code without isolation).
- **Skills have no remote marketplace.** Built-in and user-created skills only; there is no skill registry API.
- **Chat attachments are text only** (up to 200 KB). No image input yet, although the model catalog reports which
  models accept images.
- **One runtime.** Only the Pi agent runtime is integrated; there is no runtime selector because there is no second
  runtime to select.
- **No GitHub write operations.** The GitHub integration is read-only (that is also why no confirmation dialog exists
  for repository changes — there is nothing that changes a repository).
- **Single-user.** One admin account with password sessions. There are no roles or multi-user tenancy.
- **Scheduler runs in-process.** It persists schedules and next-run times and guards against concurrent duplicates, but
  if the process is down at a scheduled moment the task runs on the next tick after restart (it is not caught up
  retroactively).
- **Dashboard layout and settings** are stored per server, not per user or device.

## Environment notes
- `better-sqlite3` crashed in the build container, so the database runs on sql.js (WASM) with an atomic snapshot to
  disk. That is fine for a single process; a multi-process deployment should switch `server/src/sqlite.ts` to a
  file-backed driver.
- Building the web client needs `ulimit -v unlimited` in containers with a low virtual-memory limit.
- Pi's OpenAI dependency declares Node ≥ 22; the build was verified on Node 20.20.2 without runtime errors.
