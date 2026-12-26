package ai.tron.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.JavascriptInterface;

import java.security.KeyStore;
import java.security.SecureRandom;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Secure credential storage for the TRON AI WebView.
 *
 * Exposed to the bundled web app as `window.TronSecure`. Values (AI provider API keys, the GitHub token,
 * MCP bearer tokens) are encrypted with AES-256-GCM using a key that is generated in — and never leaves —
 * the Android Keystore. Only the ciphertext (IV + tag + data, base64) is kept in private SharedPreferences.
 *
 * The bridge is synchronous because addJavascriptInterface methods are synchronous; encryption of a
 * short string on the Keystore-backed key takes well under a millisecond.
 */
public class TronSecure {
    private static final String PREFS = "tron_secure";
    private static final String ALIAS = "tron_secure_v1";
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    private final SharedPreferences prefs;

    public TronSecure(Context context) {
        this.prefs = context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE);
        ks.load(null);
        if (ks.containsAlias(ALIAS)) {
            KeyStore.Entry entry = ks.getEntry(ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build());
        return generator.generateKey();
    }

    /** True when the Keystore bridge is usable (the web app uses this to pick secure storage over localStorage). */
    @JavascriptInterface
    public boolean available() {
        return true;
    }

    @JavascriptInterface
    public String get(String name) {
        try {
            String stored = prefs.getString(name, null);
            if (stored == null) {
                return null;
            }
            byte[] raw = Base64.decode(stored, Base64.NO_WRAP);
            if (raw.length <= IV_BYTES) {
                return null;
            }
            byte[] iv = new byte[IV_BYTES];
            System.arraycopy(raw, 0, iv, 0, IV_BYTES);
            byte[] ciphertext = new byte[raw.length - IV_BYTES];
            System.arraycopy(raw, IV_BYTES, ciphertext, 0, ciphertext.length);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(TAG_BITS, iv));
            return new String(cipher.doFinal(ciphertext), "UTF-8");
        } catch (Exception e) {
            // A changed Keystore key (e.g. after a backup restore on another device) makes old values unreadable.
            return null;
        }
    }

    @JavascriptInterface
    public boolean set(String name, String value) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            byte[] ciphertext = cipher.doFinal(value.getBytes("UTF-8"));
            byte[] iv = cipher.getIV();
            byte[] out = new byte[iv.length + ciphertext.length];
            System.arraycopy(iv, 0, out, 0, iv.length);
            System.arraycopy(ciphertext, 0, out, iv.length, ciphertext.length);
            prefs.edit().putString(name, Base64.encodeToString(out, Base64.NO_WRAP)).apply();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean remove(String name) {
        prefs.edit().remove(name).apply();
        return true;
    }

    /** Wipe every stored credential (used by "forget all secrets"). */
    @JavascriptInterface
    public boolean clear() {
        prefs.edit().clear().apply();
        return true;
    }

    static byte[] randomIv() {
        byte[] iv = new byte[IV_BYTES];
        new SecureRandom().nextBytes(iv);
        return iv;
    }
}
