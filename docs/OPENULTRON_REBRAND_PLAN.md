# TRON AI as a rebrand of OpenUltron — audit and migration plan

Status: **plan only — nothing in the repository has been rewritten or deleted.**
Written 2026-12-26. No release, tag or branch was removed.

---

## 1. Where things stand today

The `sufiyan-sabeel/Tron-AI` repository currently contains a **separate application** that was written from scratch
during earlier turns (server + web + a standalone Android WebView app, versions 0.1.x → 0.3.0, release `v0.3.0`).
It is **not** OpenUltron. That is the misunderstanding this plan corrects.

Nothing in that work is deleted by this plan: release `v0.3.0` and its tag stay, and the code stays reachable.

## 2. What OpenUltron actually is (audit of the upstream repository)

Upstream: <https://github.com/codeWithNitish01/OpenUltron> — commit inspected: `3ba3c5e` (2026-12-26).
Licence Apache-2.0, a derivative of Stanford's OpenJarvis; NOTICE files must be preserved.

| Part | What it is | Size |
|---|---|---|
| `src/ultron/` | Python backend — the assistant's brain: engines (Ollama, cloud, LiteLLM, NIM, OpenAI-compatible…), memory, scheduler, MCP, skills, connectors, analytics, CLI (`ultron`), server API | 14 MB |
| `frontend/` | React 19 + Vite + Tailwind UI ("the HUD"), shared by the desktop app and the Android app | 5.2 MB |
| `android/` | Tauri v2 **Android app** (`android/src-tauri`): Rust core + Kotlin plugins, package `com.ultron.phone`, 12 Kotlin sources + 5 unit tests | 1.1 MB |
| `rust/` | Rust workspace, 17 crates (`rust/crates/ultron-*`, package names `openjarvis-*`), 124 `.rs` files | 1.5 MB |
| `desktop/` | Tauri desktop app (Windows/macOS/Linux), 74 MB incl. bundled binaries | 74 MB |
| `tests/` | Python test suite (83 entries) | — |
| `docs/` | 87 documents | 1.7 MB |
| `.github/workflows/` | 14 workflows: ci, desktop, frontend, docs, security, … — **no Android APK workflow** | — |

### Android app in detail (the part that becomes the TRON AI APK)

- Tauri v2 Android project generated under `android/src-tauri/gen/android/`.
- `tauri.conf.json`: `productName: "Ultron"`, `identifier: "com.ultron.phone"`, `version: "1.0.6"`.
- `app/build.gradle.kts`: `applicationId = "com.ultron.phone"`, `namespace = "com.ultron.phone"`, `minSdk 24`,
  `compileSdk/targetSdk 37`, `versionName` from `tauri.properties`.
- Kotlin sources (package `com.ultron.phone`): `MainActivity`, `PilotPlugin`, `PilotService`, `VoicePlugin`,
  `BrainPlugin`, `CommandPlugin`, `UpdatePlugin`, `PilotRules`, `VoiceRules`, `Lessons`.
- Unit tests (Kotlin): `CommandAlarmTest`, `LessonsTest`, `PilotRulesTest`, `UpdateRulesTest`, `VoiceRulesTest`.
- `strings.xml`: `app_name`, `main_activity_title`, `pilot_name`, `pilot_about`.
- Manifest permissions: INTERNET, RECORD_AUDIO, CAMERA, SET_ALARM, REQUEST_INSTALL_PACKAGES; accessibility service
  (`pilot.xml`) for Pilot; queries for speech services and launcher apps.
- Resources: launcher icons (`mipmap-*/ic_launcher*.png`), adaptive icon drawables, themes `Theme.ultron_phone`,
  colours, `activity_main.xml`.
- Build recipe from `android/README.md`: JDK 17, Android SDK platform 35, NDK 27, Rust Android targets, then
  `tauri android build --apk`. The upstream repository has **no CI job** that produces the APK — they build it locally.

### Features that must keep working (unchanged code paths)

Voice (wake word "Ultron", offline STT, TTS, voice ID), Pilot (accessibility-driven screen reading/tapping/typing,
confirmation prompts, banking-app exclusion), camera/vision, reminders, routines, instant commands, on-phone Gemma
model, free cloud keys, PC linking over Tailscale (pairing QR), memory, web search/weather/news, Telegram, desktop
orb/HUD, Rust engines, Python backend and its HTTP API, MCP, skills, analytics.

## 3. Where the "Ultron" name lives (branding footprint)

Case-insensitive matches of `ultron` in the upstream tree:

| Area | Files with the name | Matches |
|---|---|---|
| `src/` (Python) | 810 | 4,777 |
| `frontend/` | 88 | 737 |
| `docs/` | 87 | 2,071 |
| `rust/` | 76 | 404 |
| `android/` | 29 | 140 |
| `desktop/` | 1 | 1 |
| **Total** | **~1,090** | **~8,130** |

Named things that carry the brand, by kind:

- **User-visible:** app name/label ("Ultron"), window titles, HUD text, About screen, voice replies, notification
  text, wake word "Ultron", installer names, README and docs, website metadata.
- **Identifiers:** Android package `com.ultron.phone`, Tauri identifier, CLI command `ultron`, Python package
  `src/ultron` and import name `ultron`, distribution name `OpenJarvis`, Rust crate directories `ultron-*` / package
  names `openjarvis-*`, 43 `ULTRON_*` environment variables, home directory `~/.openjarvis` (`OPENJARVIS_HOME`).
- **Legal/attribution (must stay):** `LICENSE`, `NOTICE`, `CREDITS.md`, references to OpenJarvis/Stanford,
  upstream repository links in history.

## 4. What TRON AI brings to the merge

Reusable as-is:

- `web/public/brand/*` — the official TRON AI logo set (icon, sizes, transparent emblem, favicon, apple-touch-icon),
  already derived from the supplied artwork. Will become the Android launcher icon, splash and desktop icon.
- `docs/BRANDING.md` colour tokens (graphite, champagne, crimson) — can be applied as a light restyle on top of the
  existing OpenUltron HUD without changing its structure.
- `docs/AUDIT.md`, `NOTICE` additions for Pi/Antiagy (only where still relevant).

Does **not** fit OpenUltron's architecture and will not be carried into the rebrand:

- The standalone web app (`server/`, `web/`), the on-device `localApi.ts` and the WebView Android shell in
  `android/`. OpenUltron already has a real Android app (Tauri + Kotlin + Rust) and a real backend, which the
  brief says to keep. Conflict: **both trees have an `android/` directory and both have a `docs/` directory.**

Resolution proposed (needs your OK):

- Rebranded OpenUltron becomes `main`.
- The current standalone app is preserved on a branch `archive/standalone-app` and stays in history; release
  `v0.3.0` and its tag are left untouched.
- `docs/` from the current repo is merged in (branding, audit, this plan).

## 5. Migration plan

Each phase ends with a commit and a test run; nothing is deleted before the replacement builds.

### Phase 0 — safety net (no code change)
1. Add upstream as a remote and fetch it.
2. Create branch `openultron-rebrand` from upstream `main` (commit `3ba3c5e`), push it to the TRON AI repository.
3. Record the upstream commit and licence notices in `docs/UPSTREAM.md`; keep `LICENSE`, `NOTICE`, `CREDITS.md`.

### Phase 1 — user-visible identity (lowest risk, highest value)
1. Android: `strings.xml` (`app_name` → TRON AI, `main_activity_title`, `pilot_name` "TRON AI Pilot", `pilot_about`),
   theme name `Theme.ultron_phone` → `Theme.tron_ai`, `tauri.conf.json` `productName` → "TRON AI",
   `tauri.conf.json` window title, `tauri.properties`/version.
2. Launcher icons + adaptive icon foreground/background + splash: generated from `web/public/brand/`
   (mdpi…xxxhdpi, round icon).
3. Frontend: `<title>`, PWA manifest, the HUD's visible "Ultron" strings, About screen, logo images
   (`frontend/public/*ultron*`), package name in `package.json`.
4. Desktop Tauri: `productName`, window title, installer names, icons.
5. README, docs and website metadata: replace the product name; keep the upstream attribution section and the
   OpenJarvis NOTICE.

### Phase 2 — identifiers (higher risk, done in separate commits)
1. Android package `com.ultron.phone` → `com.tronai.phone`: move Kotlin sources, update `namespace`,
   `applicationId`, `AndroidManifest.xml`, `tauri.conf.json` `identifier`, accessibility service class references,
   tests. (17 Kotlin files + gradle + manifest.)
2. Python: distribution name `OpenJarvis` → `tron-ai`; import package `src/ultron` → `src/tron`; CLI `ultron` → `tron`;
   `ULTRON_*` env vars → `TRON_*`; home directory `~/.openjarvis` → `~/.tron-ai` with a one-time move of an existing
   folder if present.
3. Rust workspace: crate dirs `ultron-*` → `tron-*`, package names `openjarvis-*` → `tron-*`, update all `use`
   paths and `Cargo.toml` dependencies.
4. Anything internal whose rename would break an external contract (e.g. the PC↔phone pairing protocol) is changed
   on both sides in the same commit, or left with a compatibility alias.

### Phase 3 — builds in GitHub Actions
1. New workflow `android.yml` in the rebranded tree: JDK 17, Android SDK platform 35, NDK 27, Rust targets
   (`aarch64-linux-android`, `armv7-linux-androideabi`), Node 22 for the frontend, `tauri android build --apk`:
   - `tron-ai-android-<version>-arm64-v8a.apk`
   - `tron-ai-android-<version>-armeabi-v7a.apk`
   - universal APK if the Tauri toolchain produces one (to be verified; if not, a combined APK is built from both
     targets' native libraries).
2. Keep the upstream `ci.yml`, `desktop.yml`, `frontend.yml` workflows running.
3. Signing: reuse the GitHub Actions secrets scheme (`TRON_KEYSTORE_*`); a debug-signed APK until the secrets are
   configured.

### Phase 4 — verification (before any release)
- Python test suite (`pytest`), Rust tests (`cargo test`), frontend tests (vitest, 53 files), Kotlin unit tests
  (5 files, run by gradle in the Android build).
- APK checks: package id, version, label, icons, `lib/arm64-v8a` + `lib/armeabi-v7a`, signature block.
- Startup check of the Python backend and the desktop build.
- Physical-device testing is **not** possible in this environment — will be stated as not performed.

### Phase 5 — release (after your approval)
- New tag/release (e.g. `v1.0.0-tron-ai`) with the APKs and source; the existing `v0.3.0` release stays untouched
  unless you ask to remove it.

## 6. Risks and things to decide

| Risk | Note |
|---|---|
| Renaming the Python package, CLI and Rust crates touches ~1,000 files | done per layer with tests after each layer; a broken layer is reverted, not patched over |
| Tauri Android builds are heavy | first CI build may take 20–40 minutes; arm64 and armv7 need two Rust targets |
| The wake word "Ultron" comes from an offline openWakeWord model (`ultron_desktop.py`) plus a text regex (`pilot_mode.py`) and the default `assistant_name`/`persona` in config | renaming the spoken trigger to "TRON" needs a new wake-word model; unless you accept keeping "Ultron" as the spoken wake word, the app keeps listening for it (the visible name can still change) |
| Android package rename | the new APK installs as a different app; the old standalone TRON AI (v0.3.0) is unaffected |
| Data folder rename `~/.openjarvis` → `~/.tron-ai` | a one-time migration copies existing settings so nothing is lost |

**Decisions I need from you (plain yes/no):**
1. Proceed with Phases 0–4 (import upstream on a branch, rebrand, build, test) without publishing a release yet?
2. Should internal identifiers be renamed too (Phase 2: package name, CLI, env vars, Rust crates), or only the
   visible branding (Phase 1)?
3. Keep the old standalone app on branch `archive/standalone-app` (my recommendation) — or somewhere else?
4. Wake word: keep "Ultron" for now, or rename the spoken trigger?
