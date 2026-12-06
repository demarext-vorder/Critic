package ar.vorder.critic;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Locale;

/** Utilidades de red compartidas: lectura con límite de tamaño y validación de hosts. */
final class Net {
    static final String UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

    private Net() { }

    static final class TooLargeException extends IOException {
        TooLargeException() { super("Respuesta demasiado grande"); }
    }

    /** Lee todo el flujo, cortando si supera {@code max} bytes. */
    static byte[] readCapped(InputStream in, long max) throws IOException {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            long total = 0;
            int n;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > max) throw new TooLargeException();
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    /** true si el host es una IP literal o un nombre local (bloqueados siempre). */
    static boolean isLocalOrIp(String host) {
        if (host == null || host.isEmpty()) return true;
        String h = host.toLowerCase(Locale.ROOT);
        if (h.equals("localhost") || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
        if (h.contains(":") || h.startsWith("[")) return true;          // IPv6 literal
        return h.matches("^[0-9.]+$");                                  // IPv4 literal (o variantes numéricas)
    }

    /** true si {@code host} es exactamente uno de los dominios o un subdominio suyo. */
    static boolean hostIn(String host, String[] domains) {
        if (isLocalOrIp(host)) return false;
        String h = host.toLowerCase(Locale.ROOT);
        for (String d : domains) {
            if (h.equals(d) || h.endsWith("." + d)) return true;
        }
        return false;
    }
}
