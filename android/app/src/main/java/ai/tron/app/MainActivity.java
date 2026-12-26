package ai.tron.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebResourceRequest;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * TRON AI for Android — standalone.
 *
 * The complete TRON AI interface (all screens, the on-device API, storage and provider calls) is bundled
 * inside the APK under assets/www and runs inside this WebView. No server is needed.
 *
 *   - Conversations, agents, memory, projects, knowledge, settings: stored on the device.
 *   - AI providers: called directly from the device (OpenAI-compatible and Anthropic endpoints).
 *   - First run: open AI Providers, add an API key, then pick a default model in Models.
 */
public class MainActivity extends Activity {
    private static final String START_URL = "file:///android_asset/www/index.html";
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final String APP_VERSION = "0.3.1";

    private static final int BG = Color.parseColor("#0B0D10");
    private static final int TEXT = Color.parseColor("#F4F5F6");
    private static final int MUTED = Color.parseColor("#929AA5");

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean nativeLoaded = false;

    static {
        // Optional native helper: never let it take the app down.
        try {
            System.loadLibrary("tronabi");
        } catch (Throwable ignored) {
            // handled in tryLoadNativeLibrary()
        }
    }

    private native String abiTag();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        installCrashLogger();
        tryLoadNativeLibrary();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);

        try {
            webView = new WebView(this);
            webView.setBackgroundColor(BG);
            webView.setLayoutParams(new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

            WebSettings settings = webView.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setAllowFileAccess(true);
            settings.setAllowContentAccess(true);
            // The app is loaded from file://; these two let its fetch() calls reach provider APIs.
            settings.setAllowFileAccessFromFileURLs(true);
            settings.setAllowUniversalAccessFromFileURLs(true);
            settings.setLoadWithOverviewMode(true);
            settings.setUseWideViewPort(true);
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

            // Credentials live behind window.TronSecure (Android Keystore). Only the bundled app may use it:
            // links to external sites open in the phone's browser instead of navigating this WebView.
            webView.addJavascriptInterface(new TronSecure(this), "TronSecure");

            webView.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    String scheme = uri == null ? null : uri.getScheme();
                    if ("file".equals(scheme)) {
                        return false; // stay inside the bundled app
                    }
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {
                        // no browser installed: just block the navigation
                    }
                    return true;
                }
            });
            webView.setWebChromeClient(new WebChromeClient() {
                @Override
                public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                    if (filePathCallback != null) {
                        filePathCallback.onReceiveValue(null);
                    }
                    filePathCallback = callback;
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    try {
                        startActivityForResult(Intent.createChooser(intent, "Choose a file"), FILE_CHOOSER_REQUEST);
                    } catch (Exception e) {
                        filePathCallback = null;
                        return false;
                    }
                    return true;
                }
            });

            root.addView(webView);

            File bundled = new File(getFilesDir(), "placeholder");
            bundled.delete();
            if (assetExists("www/index.html")) {
                webView.loadUrl(START_URL);
            } else {
                root.addView(fallback("The TRON AI app bundle is missing from this APK. Please install the latest release."));
            }
        } catch (Throwable t) {
            // No usable WebView on this device: say so instead of crashing.
            root.addView(fallback("This device has no usable Android WebView, so TRON AI cannot start.\n\nInstall or update “Android System WebView” from the Play Store, then reopen TRON AI."));
        }

        setContentView(root);
    }

    private boolean assetExists(String path) {
        try {
            getAssets().open(path).close();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private TextView fallback(String message) {
        TextView view = new TextView(this);
        view.setText(message);
        view.setTextColor(TEXT);
        view.setTextSize(15);
        view.setGravity(Gravity.CENTER);
        view.setPadding(48, 48, 48, 48);
        view.setBackgroundColor(BG);
        return view;
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST) {
            if (filePathCallback != null) {
                Uri[] result = null;
                if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
                filePathCallback.onReceiveValue(result);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    // ------------------------------------------------------------ crash safety

    private void tryLoadNativeLibrary() {
        try {
            abiTag();
            nativeLoaded = true;
        } catch (Throwable t) {
            nativeLoaded = false;
        }
    }

    private String abi() {
        try {
            if (nativeLoaded) {
                String tag = abiTag();
                if (tag != null && !tag.isEmpty()) {
                    return tag;
                }
            }
        } catch (Throwable ignored) {
            // fall through
        }
        try {
            String[] abis = android.os.Build.SUPPORTED_ABIS;
            if (abis != null && abis.length > 0) {
                return abis[0];
            }
        } catch (Throwable ignored) {
            // fall through
        }
        return "unknown";
    }

    private void installCrashLogger() {
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                File file = new File(getFilesDir(), "crash.log");
                StringWriter buffer = new StringWriter();
                PrintWriter writer = new PrintWriter(buffer);
                writer.println(new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date()));
                writer.println("version " + APP_VERSION + " abi " + abi());
                error.printStackTrace(writer);
                writer.flush();
                try (FileOutputStream out = new FileOutputStream(file, true)) {
                    out.write(buffer.toString().getBytes(StandardCharsets.UTF_8));
                }
            } catch (Throwable ignored) {
                // logging must never crash the crash handler
            }
            if (previous != null) {
                previous.uncaughtException(thread, error);
            } else {
                android.os.Process.killProcess(android.os.Process.myPid());
                System.exit(10);
            }
        });
    }
}
