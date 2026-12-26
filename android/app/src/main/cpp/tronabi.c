/*
 * TRON AI Android client — tiny native helper.
 *
 * The Android client is a WebView shell for a self-hosted TRON AI server, so it has no native code of its own.
 * This small library exists so the per-ABI APK splits (arm64-v8a, armeabi-v7a, universal) are real: the
 * library is compiled once per ABI and the app reports which one it is running.
 */
#if defined(__aarch64__)
#define TRON_ABI "arm64-v8a"
#elif defined(__arm__)
#define TRON_ABI "armeabi-v7a"
#elif defined(__x86_64__)
#define TRON_ABI "x86_64"
#elif defined(__i386__)
#define TRON_ABI "x86"
#else
#define TRON_ABI "unknown"
#endif

const char *tron_abi(void) {
    return TRON_ABI;
}
