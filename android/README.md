# TRON AI for Android

A thin native Android client for your **self-hosted** TRON AI server.

The app is a WebView shell: it asks for the address of your TRON AI server (for example `http://192.168.1.10:8787`),
checks `<url>/api/health`, remembers the address and then loads the full TRON AI interface — the same React app you
get in a desktop browser, with file upload for the knowledge base and chat attachments.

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
4. Sign in with your TRON AI admin password.

Tap the bar at the top at any time to change the server address. The bar also shows which ABI this APK was built for.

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
the universal APK contains both. The app shows the ABI it is running on in the connect dialog.
