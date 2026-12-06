package ar.vorder.critic;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Credenciales personales (sesión de GitHub, claves de TMDB/OMDb) cifradas con AES-GCM.
 * La llave AES vive en el Android Keystore y nunca sale del dispositivo.
 * Si un valor no se puede descifrar (por ejemplo, tras restaurar un backup en otro teléfono),
 * se descarta y la app lo pide de nuevo.
 */
final class SecureStore {
    private static final String ALIAS = "critic_secure_v1";
    private static final String PREFS = "critic_secure";
    private static final int TAG_BITS = 128;

    private final SharedPreferences prefs;

    SecureStore(Context c) {
        prefs = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    synchronized String get(String k) {
        String raw = prefs.getString(k, null);
        if (raw == null) return null;
        try {
            int sep = raw.indexOf(':');
            byte[] iv = Base64.decode(raw.substring(0, sep), Base64.NO_WRAP);
            byte[] ct = Base64.decode(raw.substring(sep + 1), Base64.NO_WRAP);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(TAG_BITS, iv));
            return new String(c.doFinal(ct), StandardCharsets.UTF_8);
        } catch (Exception e) {
            prefs.edit().remove(k).apply();
            return null;
        }
    }

    synchronized boolean has(String k) {
        return prefs.contains(k);
    }

    synchronized boolean put(String k, String v) {
        if (v == null || v.isEmpty()) {
            prefs.edit().remove(k).apply();
            return true;
        }
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, key());
            byte[] ct = c.doFinal(v.getBytes(StandardCharsets.UTF_8));
            String raw = Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
            return prefs.edit().putString(k, raw).commit();
        } catch (Exception e) {
            return false;
        }
    }

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) {
            return ((KeyStore.SecretKeyEntry) ks.getEntry(ALIAS, null)).getSecretKey();
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return kg.generateKey();
    }
}
