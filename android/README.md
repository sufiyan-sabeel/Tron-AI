# TRON AI for Android

A thin native Android client for your **self-hosted** TRON AI server.

The app has three parts:

- **Home screen** — TRON AI branding, your server's address and live connection status, and a launcher for every
  TRON AI screen: Dashboard, New chat, Conversations, Projects, Agents, Memory, Schedule, Skills, Knowledge Base,
  AI Providers, Models, Plugins, MCP Servers, Connectors, GitHub, Notifications, Usage & Analytics, Settings,
  About TRON AI.
- **Web screen** — the real TRON AI interface served by your server (same React app as the desktop browser), with a
  native top bar: back, screen title, reload, home.
- **Setup** — asks for the server address, checks `<url>/api/health` before connecting.

## Install

Download one of the APKs from the release page:

| File | CPU | When to use |
|---|---|---|
| `tron-ai-android-<version>-arm64-v8a.apk` | 64-bit ARM | almost every phone made since ~2017 |
| `tron-ai-android-<version>-armeabi-v7a.apk` | 32-bit ARM | older 32-bit phones |
| `tron-ai-android-<version>-universal.apk` | both | if you are not sure — works everywhere |

Android 7.0 (API 24) or newer. Allow "install unknown apps" for your browser or file manager, then open the APK.

## First run

1. Start your TRON AI server (see the main README): `npm start` in the repository, listening on port 8787.
2. The phone must be able to reach it: same Wi-Fi, or a tunnel / reverse proxy with a public HTTPS address.
3. Open the app, type the server address, tap **Connect**.
4. You land on the TRON AI home screen. Pick any screen — it opens in the web view.
5. Sign in with your TRON AI admin password.

**Change server** on the home screen updates the address at any time. The home screen footer shows the app version and
the ABI this APK was built for.

## Crash fixes in 0.2.0

- The optional native helper (`libtronabi.so`) is now loaded defensively. Installing the arm64 APK on a 32-bit phone,
  or the app on an x86 emulator, used to crash at launch (`UnsatisfiedLinkError`); now the app falls back to the
  device's reported ABI and keeps working.
- The universal APK now also carries `x86_64` so it installs on emulators and x86 devices.
- If a device has no usable Android WebView, the app shows an explanation instead of crashing.
- A device without a configured server shows the home screen with a "not reachable" status instead of an empty view.
- Unexpected exceptions are written to `crash.log` in the app's private storage before the process exits.

## Notes

- Plain `http://` is allowed because self-hosted servers usually run on a LAN address. Use HTTPS if the server is
  reachable from the internet.
- The app stores only the server URL on the device. Credentials live on your server; the session cookie stays in the
  app's private WebView storage.
- There is no offline mode: the interface is served by your TRON AI server.

## Signing

CI builds the release variant and signs it with:

- the **TRON release keystore** when the repository secrets `TRON_KEYSTORE_BASE64`, `TRON_KEYSTORE_PASSWORD`,
  `TRON_KEY_ALIAS`, `TRON_KEY_PASSWORD` are set; otherwise
- the **Android debug key**, which is fine for installing and testing but means each build has a different signature
  (you must uninstall before installing a newer build).

To create your own release keystore (keep it secret, never commit it):

```bash
keytool -genkeypair -v -keystore tron-release.keystore -alias tron -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 tron-release.keystore   # paste into the TRON_KEYSTORE_BASE64 secret
```

## Building locally

```bash
cd android
gradle assembleRelease        # needs JDK 17, Android SDK 34, NDK 27, CMake 3.22
# outputs: app/build/outputs/apk/release/app-{arm64-v8a,armeabi-v7a,universal}-release.apk
```

The same build runs in GitHub Actions on every `v*` tag and on manual dispatch:
`.github/workflows/android.yml` uploads the APKs as workflow artifacts and attaches them to the release.

## How the ABI split works

The client has almost no native code, so `app/src/main/cpp/tronabi.c` provides a one-function native library
(`tron_abi()`) compiled once per ABI. That makes the arm64-v8a and armeabi-v7a APKs genuinely different builds, and
the universal APK contains both. The app shows the ABI it is running on in the connect dialog and on the home screen footer.
