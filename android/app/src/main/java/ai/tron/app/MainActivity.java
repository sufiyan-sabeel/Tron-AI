package ai.tron.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * TRON AI for Android — a thin, native WebView client for a self-hosted TRON AI server.
 *
 * The server (Fastify API + built web client) runs on the user's own machine or network; this app points at it.
 * On first launch it asks for the server URL, checks <url>/api/health, remembers it and then loads the full
 * TRON AI interface. Tapping the bar at the top lets you change the server at any time.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "tron";
    private static final String KEY_URL = "server_url";
    private static final int FILE_CHOOSER_REQUEST = 1001;

    private static final int BG = Color.parseColor("#0B0D10");
    private static final int SURFACE = Color.parseColor("#101317");
    private static final int TEXT = Color.parseColor("#F4F5F6");
    private static final int MUTED = Color.parseColor("#929AA5");
    private static final int ACCENT = Color.parseColor("#D94B4B");

    private WebView webView;
    private TextView serverLabel;
    private SharedPreferences prefs;
    private ValueCallback<Uri[]> filePathCallback;

    static {
        System.loadLibrary("tronabi");
    }

    /** Returns the ABI this APK's native library was built for (arm64-v8a, armeabi-v7a, ...). */
    private native String abiTag();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BG);

        serverLabel = new TextView(this);
        serverLabel.setTextColor(MUTED);
        serverLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        serverLabel.setPadding(dp(14), dp(10), dp(14), dp(10));
        serverLabel.setBackgroundColor(SURFACE);
        serverLabel.setSingleLine(true);
        serverLabel.setOnClickListener(v -> showServerDialog(false));

        webView = new WebView(this);
        webView.setBackgroundColor(BG);
        webView.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // Self-hosted servers are commonly plain http on a LAN address.
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                updateLabel();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    Toast.makeText(MainActivity.this, "Cannot reach " + hostOf(prefs.getString(KEY_URL, "")), Toast.LENGTH_LONG).show();
                    updateLabel();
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

        root.addView(serverLabel);
        root.addView(webView);
        setContentView(root);

        String saved = prefs.getString(KEY_URL, null);
        updateLabel();
        if (saved == null || saved.isEmpty()) {
            showServerDialog(true);
        } else {
            webView.loadUrl(saved);
        }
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
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    private void updateLabel() {
        String saved = prefs.getString(KEY_URL, null);
        if (saved == null || saved.isEmpty()) {
            serverLabel.setText("TRON AI · no server configured · tap to set one");
        } else {
            serverLabel.setText("TRON AI · " + hostOf(saved) + " · tap to change server");
        }
    }

    private String hostOf(String url) {
        try {
            return Uri.parse(url).getHost();
        } catch (Exception e) {
            return url;
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    /** Ask for the server URL, verify it responds, then load it. */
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
        String current = prefs.getString(KEY_URL, "");
        if (current != null && !current.isEmpty()) {
            input.setText(current);
        }
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(12);
        input.setLayoutParams(lp);
        box.addView(input);

        TextView abi = new TextView(this);
        abi.setText("Client ABI: " + abiTag() + " · TRON AI for Android 0.1.2");
        abi.setTextColor(MUTED);
        abi.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        LinearLayout.LayoutParams lp2 = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp2.topMargin = dp(10);
        abi.setLayoutParams(lp2);
        box.addView(abi);

        AlertDialog.Builder builder = new AlertDialog.Builder(this)
                .setTitle("Connect to your TRON AI server")
                .setView(box)
                .setCancelable(!firstRun)
                .setPositiveButton("Connect", null)
                .setNegativeButton(firstRun ? "Quit" : "Cancel", (d, w) -> {
                    if (firstRun) finish();
                });
        final AlertDialog dialog = builder.create();
        dialog.setOnShowListener(d -> {
            Button connect = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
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
                        updateLabel();
                        dialog.dismiss();
                        webView.loadUrl(url);
                    } else {
                        connect.setText("Connect");
                        connect.setEnabled(true);
                        Toast.makeText(this, "No TRON AI server answered at " + hostOf(url) + "/api/health", Toast.LENGTH_LONG).show();
                    }
                });
            });
        });
        dialog.show();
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
            } catch (Exception ignored) {
                ok = false;
            } finally {
                if (connection != null) {
                    connection.disconnect();
                }
            }
            final boolean result = ok;
            runOnUiThread(() -> callback.onResult(result));
        }).start();
    }
}
