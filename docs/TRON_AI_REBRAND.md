# TRON AI rebrand — what changed (Phase 2, visible branding)

Branch: `openultron-rebrand`. Base: upstream OpenUltron `3ba3c5e`.

This phase changes **what people see**. It does not rename Python packages, Rust crates, environment variables,
the Android application id, or the data directory — those stay as upstream until Phase 4 (see
`docs/OPENULTRON_REBRAND_PLAN.md`).

## Brand assets

`assets/tron-ai/` holds the official TRON AI logo set (app icon, logo sizes, transparent emblem, favicon).
All Android, desktop and web icons are generated from it — nothing was redrawn by hand.

## Android app (`android/`)

| What | Before | After |
|---|---|---|
| App label, launcher label (`strings.xml`) | Ultron | TRON AI |
| Accessibility service name / description | Ultron Pilot | TRON AI Pilot |
| Launcher icons (`mipmap-*/ic_launcher*.png`) | Ultron orb | TRON AI logo (all densities, round variant) |
| Adaptive icon (`mipmap-anydpi-v26/`, foreground + graphite background) | none | added |
| Theme name | `Theme.ultron_phone` | `Theme.tron_ai` |
| Tauri `productName`, window title | Ultron | TRON AI |
| Visible Kotlin strings (Pilot prompt, update dialogs, status bar text) | Ultron | TRON AI |

Not changed on purpose: `applicationId` / `namespace` `com.ultron.phone`, Tauri `identifier`, the speech-recognition
bias word "Ultron" (it is the wake word), file names, log tags.

## Desktop app (`frontend/src-tauri/`)

`productName`, window title and bundle descriptions → TRON AI. Icons regenerated (png, ico, icns).
`identifier` `com.ultron.desktop`, deep-link scheme `ultron` and the updater endpoint stay for Phase 4.

## Web interface (`frontend/`)

- `<title>` and meta description → TRON AI.
- Visible interface text: 202 lines in 49 files (`Ultron` → `TRON AI`), e.g. setup screens, phone linking,
  update prompts, error messages, connector instructions.
- Left as "Ultron" on purpose: the wake-word phrase ("Say “Ultron” to start"), spoken command examples
  ("Ultron, what is the weather?"), and every internal identifier (`UltronPage`, CSS classes, storage keys).

## Documentation

`README.md` has a TRON AI header with the logo, the tagline "Intelligence, Unified.", the creator line and the
upstream attribution; product-name references in the README and `docs/index.md` now say TRON AI; `mkdocs.yml`
`site_name` → TRON AI; `NOTICE` gets a TRON AI notice above the unchanged upstream notices.
`docs/UPSTREAM.md` records the upstream commit and how to sync.

## Not done in this phase (planned)

- Other documents under `docs/` still say "Ultron" in their body text (87 files) — a later pass.
- Internal identifiers (Python package, Rust crates, env vars, Android application id, data directory) — Phase 4.
- New APK workflow and builds — Phase 5.


## Phase 4 — Android application id

`com.ultron.phone` → `com.tron.ai` (only the Android package identity and the references Android needs):

| File | Change |
|---|---|
| `android/src-tauri/gen/android/app/build.gradle.kts` | `namespace`, `applicationId` → `com.tron.ai` |
| `android/src-tauri/tauri.conf.json` | `identifier` → `com.tron.ai` |
| `android/src-tauri/src/lib.rs` | `register_android_plugin("com.tron.ai", …)` for the five plugins |
| `app/src/main/java/com/tron/ai/*.kt`, `app/src/test/java/com/tron/ai/*.kt` | directory moved, `package com.tron.ai`, imports updated |

Deliberately **not** changed: the Keystore alias `com.ultron.phone.vault` in `BrainPlugin.kt` (it is a stored-data
key, not the package), `buildSrc` plugin package `com.ultron.phone.kotlin` (build tooling, not the app id),
Python package, Rust crates, env vars, data directories, wake word, Tauri plugin names (`ultronvoice`, …).

Implications of the new application id:

- Android sees `com.tron.ai` as a **new app**: it installs next to an existing `com.ultron.phone` build and cannot
  update it in place.
- App data (settings, chats, memory, AI keys in the Keystore vault) belongs to the old package and is **not**
  carried over — the new app starts empty. The old app keeps its data.
- Permissions (microphone, camera) and the **accessibility service (Pilot)** must be granted/enabled again for the
  new package; the service now appears under its new name in Android settings.
- The PC pairing stays valid on the PC side, but the phone has to be linked again because its app data is fresh.
- The in-app updater keeps working for future builds of `com.tron.ai` (same signing key required).
