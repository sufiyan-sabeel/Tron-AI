package ai.tron.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * TRON AI for Android.
 *
 * A native shell around the TRON AI interface that your own server provides:
 *
 *   Home screen  - TRON AI branding, server status and a launcher for every TRON AI screen
 *                  (Dashboard, Chat, Conversations, Projects, Agents, Memory, Schedule, Skills,
 *                   Knowledge Base, AI Providers, Models, Plugins, MCP Servers, Connectors, GitHub,
 *                   Notifications, Usage & Analytics, Settings, About).
 *   Web screen   - the real TRON AI interface served by your server, with a native top bar
 *                  (back, title, reload, home).
 *   Setup        - asks for the server address, checks /api/health before connecting.
 *
 * The native library is optional: if it cannot be loaded (wrong APK for this CPU, emulator, ...)
 * the app keeps working instead of crashing.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "tron";
    private static final String KEY_URL = "server_url";
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final String APP_VERSION = "0.2.0";

    private static final int BG = Color.parseColor("#0B0D10");
    private static final int SURFACE = Color.parseColor("#101317");
    private static final int SURFACE_2 = Color.parseColor("#171B20");
    private static final int BORDER = Color.parseColor("#292F36");
    private static final int TEXT = Color.parseColor("#F4F5F6");
    private static final int MUTED = Color.parseColor("#929AA5");
    private static final int ACCENT = Color.parseColor("#D94B4B");
    private static final int CHAMPAGNE = Color.parseColor("#E2CFAE");
    private static final int OK = Color.parseColor("#3FA66B");

    /** Every TRON AI screen, in the same order as the web sidebar. */
    private static final String[][] SCREENS = {
            {"Dashboard", "/"},
            {"New chat", "/chat"},
            {"Conversations", "/conversations"},
            {"Projects", "/projects"},
            {"Agents", "/agents"},
            {"Memory", "/memory"},
            {"Schedule", "/schedule"},
            {"Skills", "/skills"},
            {"Knowledge Base", "/knowledge"},
            {"AI Providers", "/providers"},
            {"Models", "/models"},
            {"Plugins", "/plugins"},
            {"MCP Servers", "/mcp"},
            {"Connectors", "/connectors"},
            {"GitHub", "/github"},
            {"Notifications", "/notifications"},
            {"Usage & Analytics", "/analytics"},
            {"Settings", "/settings"},
            {"About TRON AI", "/about"},
    };

    private SharedPreferences prefs;
    private FrameLayout root;
    private ScrollView homeView;
    private LinearLayout webContainer;
    private WebView webView;
    private TextView titleLabel;
    private TextView hostLabel;
    private TextView statusLabel;
    private TextView abiLabel;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean nativeLoaded = false;
    private boolean webViewAvailable = false;

    static {
        // never let the optional native helper take the app down
        try {
            System.loadLibrary("tronabi");
        } catch (Throwable ignored) {
            // handled per-instance in onCreate
        }
    }

    private native String abiTag();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        installCrashLogger();
        tryLoadNativeLibrary();

        prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);

        buildHomeView();
        buildWebView();

        root.addView(homeView);
        root.addView(webContainer);
        setContentView(root);

        showHome();
        if (savedUrl() == null) {
            showServerDialog(true);
        }
    }

    // ---------------------------------------------------------------- crash safety

    private void tryLoadNativeLibrary() {
        try {
            abiTag();
            nativeLoaded = true;
        } catch (Throwable t) {
            nativeLoaded = false;
        }
    }

    /** ABI of this install: native helper when available, otherwise the device's primary ABI. */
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
            String[] abis = Build.SUPPORTED_ABIS;
            if (abis != null && abis.length > 0) {
                return abis[0];
            }
        } catch (Throwable ignored) {
            // fall through
        }
        return "unknown";
    }

    /** Writes unexpected crashes to filesDir/crash.log so they can be reported instead of silently killing the app. */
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

    // ---------------------------------------------------------------- home screen

    private void buildHomeView() {
        homeView = new ScrollView(this);
        homeView.setBackgroundColor(BG);
        homeView.setFillViewport(true);

        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setPadding(dp(18), dp(28), dp(18), dp(28));
        homeView.addView(column);

        // Brand block
        LinearLayout brand = new LinearLayout(this);
        brand.setOrientation(LinearLayout.HORIZONTAL);
        brand.setGravity(Gravity.CENTER_VERTICAL);

        ImageView logo = new ImageView(this);
        int logoSize = dp(56);
        logo.setLayoutParams(new LinearLayout.LayoutParams(logoSize, logoSize));
        logo.setImageResource(R.mipmap.ic_launcher);
        logo.setContentDescription("TRON AI");
        brand.addView(logo);

        LinearLayout brandText = new LinearLayout(this);
        brandText.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams textParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        textParams.leftMargin = dp(14);
        brandText.setLayoutParams(textParams);

        TextView name = new TextView(this);
        name.setText("TRON AI");
        name.setTextColor(TEXT);
        name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        name.setTypeface(Typeface.DEFAULT_BOLD);
        brandText.addView(name);

        TextView tagline = new TextView(this);
        tagline.setText("Intelligence, Unified.");
        tagline.setTextColor(CHAMPAGNE);
        tagline.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        brandText.addView(tagline);

        brand.addView(brandText);
        column.addView(brand);

        // Server card
        LinearLayout serverCard = new LinearLayout(this);
        serverCard.setOrientation(LinearLayout.VERTICAL);
        serverCard.setBackground(rounded(SURFACE_2, BORDER, 1, 14));
        serverCard.setPadding(dp(16), dp(14), dp(16), dp(14));
        LinearLayout.LayoutParams cardParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cardParams.topMargin = dp(22);
        serverCard.setLayoutParams(cardParams);

        TextView serverTitle = new TextView(this);
        serverTitle.setText("Server");
        serverTitle.setTextColor(MUTED);
        serverTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        serverCard.addView(serverTitle);

        hostLabel = new TextView(this);
        hostLabel.setTextColor(TEXT);
        hostLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        hostLabel.setPadding(0, dp(4), 0, 0);
        serverCard.addView(hostLabel);

        statusLabel = new TextView(this);
        statusLabel.setTextColor(MUTED);
        statusLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        statusLabel.setPadding(0, dp(2), 0, dp(10));
        serverCard.addView(statusLabel);

        LinearLayout serverButtons = new LinearLayout(this);
        serverButtons.setOrientation(LinearLayout.HORIZONTAL);
        Button change = flatButton("Change server", SURFACE, TEXT, BORDER);
        change.setOnClickListener(v -> showServerDialog(false));
        serverButtons.addView(change);

        Button retry = flatButton("Check again", SURFACE, TEXT, BORDER);
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        retryParams.leftMargin = dp(10);
        retry.setLayoutParams(retryParams);
        retry.setOnClickListener(v -> refreshServerStatus());
        serverButtons.addView(retry);
        serverCard.addView(serverButtons);

        column.addView(serverCard);

        // Screens
        TextView screensTitle = new TextView(this);
        screensTitle.setText("SCREENS");
        screensTitle.setTextColor(MUTED);
        screensTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        screensTitle.setLetterSpacing(0.1f);
        LinearLayout.LayoutParams sectionParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sectionParams.topMargin = dp(24);
        sectionParams.bottomMargin = dp(8);
        screensTitle.setLayoutParams(sectionParams);
        column.addView(screensTitle);

        for (final String[] screen : SCREENS) {
            Button button = new Button(this);
            button.setText(screen[0]);
            button.setAllCaps(false);
            button.setTextColor(TEXT);
            button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            button.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
            button.setPadding(dp(16), 0, dp(16), 0);
            button.setBackground(rounded(SURFACE_2, BORDER, 1, 12));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
            params.bottomMargin = dp(8);
            button.setLayoutParams(params);
            button.setOnClickListener(v -> openScreen(screen[0], screen[1]));
            column.addView(button);
        }

        abiLabel = new TextView(this);
        abiLabel.setText("TRON AI for Android " + APP_VERSION + " · " + abi() + " · created by Umaiz Sufiyan");
        abiLabel.setTextColor(MUTED);
        abiLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        LinearLayout.LayoutParams abiParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        abiParams.topMargin = dp(14);
        abiLabel.setLayoutParams(abiParams);
        column.addView(abiLabel);
    }

    private void refreshServerStatus() {
        final String url = savedUrl();
        if (url == null) {
            hostLabel.setText("Not configured");
            statusLabel.setText("Tap “Change server” and enter your TRON AI server address.");
            return;
        }
        hostLabel.setText(hostOf(url));
        statusLabel.setText("Checking…");
        statusLabel.setTextColor(MUTED);
        verify(url, ok -> {
            if (ok) {
                statusLabel.setText("Connected");
                statusLabel.setTextColor(OK);
            } else {
                statusLabel.setText("Not reachable — is the server running?");
                statusLabel.setTextColor(ACCENT);
            }
        });
    }

    // ---------------------------------------------------------------- web screen

    private void buildWebView() {
        webContainer = new LinearLayout(this);
        webContainer.setOrientation(LinearLayout.VERTICAL);
        webContainer.setBackgroundColor(BG);
        webContainer.setLayoutParams(new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(SURFACE);
        bar.setPadding(dp(6), 0, dp(6), 0);

        TextView back = new TextView(this);
        back.setText("‹");
        back.setTextColor(TEXT);
        back.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
        back.setPadding(dp(12), dp(8), dp(12), dp(8));
        back.setOnClickListener(v -> onBackPressed());
        bar.addView(back);

        titleLabel = new TextView(this);
        titleLabel.setText("TRON AI");
        titleLabel.setTextColor(TEXT);
        titleLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        titleLabel.setSingleLine(true);
        titleLabel.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        bar.addView(titleLabel);

        TextView reload = new TextView(this);
        reload.setText("⟳");
        reload.setTextColor(MUTED);
        reload.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        reload.setPadding(dp(12), dp(8), dp(12), dp(8));
        reload.setOnClickListener(v -> {
            if (webView != null) {
                webView.reload();
            }
        });
        bar.addView(reload);

        TextView home = new TextView(this);
        home.setText("⌂");
        home.setTextColor(MUTED);
        home.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        home.setPadding(dp(12), dp(8), dp(12), dp(8));
        home.setOnClickListener(v -> showHome());
        bar.addView(home);

        webContainer.addView(bar);

        try {
            webView = new WebView(this);
            webView.setBackgroundColor(BG);
            webView.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

            WebSettings settings = webView.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(true);
            settings.setLoadWithOverviewMode(true);
            settings.setUseWideViewPort(true);
            settings.setMediaPlaybackRequiresUserGesture(false);
            // Self-hosted servers are commonly plain http on a LAN address.
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

            webView.setWebViewClient(new WebViewClient() {
                @Override
                public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    if (request != null && request.isForMainFrame()) {
                        Toast.makeText(MainActivity.this, "Cannot reach " + hostOf(savedUrl()), Toast.LENGTH_LONG).show();
                    }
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
            webContainer.addView(webView);
            webViewAvailable = true;
        } catch (Throwable t) {
            // No usable WebView on this device: say so instead of crashing.
            webViewAvailable = false;
            TextView fallback = new TextView(this);
            fallback.setText("This device has no usable Android WebView, so the TRON AI interface cannot be shown.\n\n"
                    + "Install or update “Android System WebView” from the Play Store, then reopen TRON AI.");
            fallback.setTextColor(MUTED);
            fallback.setPadding(dp(20), dp(20), dp(20), dp(20));
            fallback.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
            webContainer.addView(fallback);
        }
    }

    private void openScreen(String title, String route) {
        String base = savedUrl();
        if (base == null) {
            showServerDialog(false);
            return;
        }
        if (!webViewAvailable || webView == null) {
            Toast.makeText(this, "WebView is not available on this device", Toast.LENGTH_LONG).show();
            return;
        }
        titleLabel.setText(title);
        homeView.setVisibility(View.GONE);
        webContainer.setVisibility(View.VISIBLE);
        webView.loadUrl(base + route);
    }

    private void showHome() {
        webContainer.setVisibility(View.GONE);
        homeView.setVisibility(View.VISIBLE);
        if (abiLabel != null) {
            abiLabel.setText("TRON AI for Android " + APP_VERSION + " · " + abi() + " · created by Umaiz Sufiyan");
        }
        refreshServerStatus();
    }

    @Override
    public void onBackPressed() {
        if (webContainer != null && webContainer.getVisibility() == View.VISIBLE) {
            if (webView != null && webView.canGoBack()) {
                webView.goBack();
            } else {
                showHome();
            }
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

    // ---------------------------------------------------------------- setup dialog

    private void showServerDialog(boolean firstRun) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(20), dp(16), dp(20), dp(4));

        TextView hint = new TextView(this);
        hint.setText("Enter the address of your TRON AI server, for example http://192.168.1.10:8787\n\n"
                + "The app checks /api/health before connecting.");
        hint.setTextColor(MUTED);
        hint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        box.addView(hint);

        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint("http://192.168.1.10:8787");
        input.setTextColor(TEXT);
        input.setHintTextColor(MUTED);
        String current = savedUrl();
        if (current != null) {
            input.setText(current);
        }
        LinearLayout.LayoutParams inputParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        inputParams.topMargin = dp(12);
        input.setLayoutParams(inputParams);
        box.addView(input);

        TextView abi = new TextView(this);
        abi.setText("Client ABI: " + abi() + " · TRON AI for Android " + APP_VERSION);
        abi.setTextColor(MUTED);
        abi.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        LinearLayout.LayoutParams abiParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        abiParams.topMargin = dp(10);
        abi.setLayoutParams(abiParams);
        box.addView(abi);

        AlertDialog.Builder builder = new AlertDialog.Builder(this)
                .setTitle("Connect to your TRON AI server")
                .setView(box)
                .setCancelable(!firstRun)
                .setPositiveButton("Connect", null)
                .setNegativeButton(firstRun ? "Quit" : "Cancel", (dialog, which) -> {
                    if (firstRun) {
                        finish();
                    }
                });
        final AlertDialog dialog = builder.create();
        dialog.setOnShowListener(d -> {
            Button connect = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            if (connect != null) {
                connect.setBackgroundColor(ACCENT);
                connect.setTextColor(Color.WHITE);
                connect.setOnClickListener(v -> {
                    String url = normalize(input.getText().toString());
                    if (url == null) {
                        Toast.makeText(this, "That does not look like a URL", Toast.LENGTH_SHORT).show();
                        return;
                    }
                    connect.setText("Checking…");
                    connect.setEnabled(false);
                    verify(url, ok -> {
                        if (ok) {
                            prefs.edit().putString(KEY_URL, url).apply();
                            dialog.dismiss();
                            showHome();
                        } else {
                            connect.setText("Connect");
                            connect.setEnabled(true);
                            Toast.makeText(this, "No TRON AI server answered at " + hostOf(url) + "/api/health", Toast.LENGTH_LONG).show();
                        }
                    });
                });
            }
        });
        try {
            dialog.show();
            Window window = dialog.getWindow();
            if (window != null) {
                window.setBackgroundDrawable(rounded(SURFACE_2, BORDER, 1, 16));
            }
        } catch (Throwable t) {
            Toast.makeText(this, "Could not open the server dialog", Toast.LENGTH_SHORT).show();
        }
    }

    // ---------------------------------------------------------------- helpers

    private String savedUrl() {
        String url = prefs == null ? null : prefs.getString(KEY_URL, null);
        return (url == null || url.isEmpty()) ? null : url;
    }

    private String normalize(String raw) {
        String url = raw == null ? "" : raw.trim();
        if (url.isEmpty()) {
            return null;
        }
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            url = "http://" + url;
        }
        while (url.endsWith("/")) {
            url = url.substring(0, url.length() - 1);
        }
        return url;
    }

    private String hostOf(String url) {
        if (url == null) {
            return "—";
        }
        try {
            String host = Uri.parse(url).getHost();
            return host == null ? url : host;
        } catch (Exception e) {
            return url;
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private GradientDrawable rounded(int fill, int stroke, int strokeWidth, int radius) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(fill);
        drawable.setCornerRadius(dp(radius));
        drawable.setStroke(dp(strokeWidth), stroke);
        return drawable;
    }

    private Button flatButton(String label, int fill, int textColor, int stroke) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextColor(textColor);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        button.setBackground(rounded(fill, stroke, 1, 10));
        button.setPadding(dp(14), 0, dp(14), 0);
        button.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40)));
        return button;
    }

    private interface CheckCallback {
        void onResult(boolean ok);
    }

    /** GET <url>/api/health on a background thread; expects {"ok":true}. */
    private void verify(final String baseUrl, final CheckCallback callback) {
        new Thread(() -> {
            boolean ok = false;
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(baseUrl + "/api/health").openConnection();
                connection.setConnectTimeout(6000);
                connection.setReadTimeout(6000);
                connection.setRequestMethod("GET");
                int code = connection.getResponseCode();
                if (code == 200) {
                    StringBuilder body = new StringBuilder();
                    try (BufferedReader reader = new BufferedReader(
                            new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = reader.readLine()) != null) {
                            body.append(line);
                        }
                    }
                    ok = body.toString().contains("\"ok\":true");
                }
            } catch (Throwable ignored) {
                ok = false;
            } finally {
                if (connection != null) {
                    connection.disconnect();
                }
            }
            final boolean result = ok;
            runOnUiThread(() -> {
                try {
                    callback.onResult(result);
                } catch (Throwable ignored) {
                    // a UI callback must never crash the app
                }
            });
        }, "tron-health").start();
    }
}
