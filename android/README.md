# TRON AI for Android — standalone

The TRON AI app for your phone. **No server needed**: the whole interface, the on-device API and your data live in
the app. It is the same TRON AI interface as the desktop app — same look, same screens — with a local backend that
runs inside the WebView.

## What it does

- **Every screen**: Dashboard, New chat, Conversations, Projects, Agents, Memory, Schedule, Skills, Knowledge Base,
  AI Providers, Models, Plugins, MCP Servers, Connectors, GitHub, Notifications, Usage & Analytics, Settings,
  About TRON AI.
- **Chat** with streaming answers, Markdown, code copy, edit + regenerate, attachments — calling the AI provider
  directly from the phone.
- **On-device storage**: conversations, messages, agents, memory, projects, knowledge, settings, usage history.
- **Providers**: 43 providers / 1,762 models from the bundled Pi catalog; add an API key on the phone. Works with
  OpenAI-compatible endpoints (OpenAI, OpenRouter, DeepSeek, Groq, Mistral, Ollama, LM Studio, custom URLs) and
  Anthropic. Keys stay in the app's private storage.
- **Knowledge base**: upload text files, chunked and embedded on the device, used to ground chat answers.
- **GitHub**: connect with a personal access token to browse repositories, commits, issues, pull requests, workflows.
- **MCP**: connect a remote MCP server (Streamable HTTP) and call its tools.
- **Schedule**: tasks run while the app is open (Android background scheduling is not enabled yet).

## Install

Download one of the APKs from the [Releases](https://github.com/sufiyan-sabeel/Tron-AI/releases) page:

| File | CPU | When to use |
|---|---|---|
| `tron-ai-android-<version>-arm64-v8a.apk` | 64-bit ARM | almost every phone since ~2017 |
| `tron-ai-android-<version>-armeabi-v7a.apk` | 32-bit ARM | older 32-bit phones |
| `tron-ai-android-<version>-universal.apk` | arm64 + armv7 + x86_64 | if you are not sure, and emulators |

Android 7.0 (API 24) or newer. Allow "install unknown apps" for your browser or file manager, then open the APK.

## First run

1. Open **AI Providers**, pick a provider (for example OpenRouter or OpenAI) and paste an API key.
2. Open **Models**, search for a model and press **Set default**.
3. Go to **New chat** and start talking.

The top bar's model selector also lists every model of the configured providers.

## How the standalone build works

- The web interface is built with `npm run build:local --workspace web` (`web/vite.local.config.ts`) with relative
  asset paths and hash routing, and copied to `android/app/src/main/assets/www/`.
- At start-up `web/src/local/localApi.ts` replaces `window.fetch` for every `/api/*` call. It answers from
  `localStorage` and calls the provider directly, using the same JSON shapes as the TRON AI server — so the UI code
  is identical to the desktop app.
- `web/src/local/localChat.ts` streams OpenAI-compatible chat completions and Anthropic Messages responses.
- `web/src/local/catalog.json` is the Pi model catalog bundled into the app.

## What still needs the TRON AI server (desktop)

- Google Drive / Gmail / Google Calendar / Discord sign-in (OAuth needs a redirect URL).
- Custom scheduling beyond daily / weekly / one-time / `*/N * * * *` and tasks that must run while the app is closed.
- Model providers that are not OpenAI-compatible or Anthropic (Google, Bedrock, Vertex, ...).

The server version (`npm start` in the repository root) keeps all of that; the standalone app is the phone-first
edition.

## Signing

CI builds the release variant and signs it with the Android debug key unless the repository secrets
`TRON_KEYSTORE_BASE64`, `TRON_KEYSTORE_PASSWORD`, `TRON_KEY_ALIAS`, `TRON_KEY_PASSWORD` are set — then it signs with
your own release keystore. See the notes in the release.

## Building locally

```bash
npm ci
npm run build:local --workspace web
rm -rf android/app/src/main/assets/www && cp -r web/dist-local android/app/src/main/assets/www
cd android && gradle assembleRelease     # needs JDK 17, Android SDK 34, NDK 27, CMake 3.22
```

GitHub Actions runs the same steps on every `v*` tag and on manual dispatch (`.github/workflows/android.yml`),
uploads the APKs as workflow artifacts and attaches them to the release.

## Crash safety

- The optional native helper (`libtronabi.so`) is loaded defensively; a wrong-ABI install falls back to the device's
  ABI instead of crashing.
- No usable WebView → a readable message instead of a crash.
- A missing app bundle → a readable message instead of a blank screen.
- Unexpected exceptions are written to `crash.log` in the app's private storage before exit.
