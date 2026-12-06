package ar.vorder.critic;

import android.net.Uri;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Proxy de lectura para la página de Critic (evita CORS de RSS, YouTube, TMDB, OMDb y el traductor).
 * Ya no es un proxy abierto: solo GET, solo HTTPS, solo hacia una lista explícita de dominios
 * (también en cada redirección), con límite de tamaño, de conexiones simultáneas y errores genéricos.
 */
final class SafeProxy {
    private static final String TAG = "CriticProxy";

    /** Dominios autorizados (se aceptan también sus subdominios). */
    static final String[] ALLOWED = {
            // Medios (RSS)
            "sensacine.com", "espinof.com", "variety.com", "deadline.com", "hollywoodreporter.com",
            "indiewire.com", "collider.com", "micropsiacine.com", "rogerebert.com", "feeds.feedburner.com",
            // YouTube: feeds de canales y resolución de @usuario
            "youtube.com",
            // Datos de películas y traducción
            "api.themoviedb.org", "omdbapi.com", "translate.googleapis.com",
            // Releases (buscar actualizaciones)
            "api.github.com",
            // Cines cercanos (OpenStreetMap)
            "overpass-api.de", "overpass.kumi.systems", "overpass.private.coffee"
    };

    private static final long MAX_BYTES = 8L * 1024 * 1024;
    private static final int MAX_REDIRECTS = 5;
    private static final Semaphore SLOTS = new Semaphore(6, true);
    private static final Pattern XML_ENC = Pattern.compile("encoding=[\"']([A-Za-z0-9_\\-]+)[\"']");
    private static final Pattern META_CS = Pattern.compile("charset=[\"']?([A-Za-z0-9_\\-]+)");

    private SafeProxy() { }

    static boolean allowed(Uri u) {
        return u != null && "https".equals(u.getScheme()) && u.getPort() == -1 && Net.hostIn(u.getHost(), ALLOWED);
    }

    static WebResourceResponse handle(WebResourceRequest req, String appOrigin) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        if (!"GET".equalsIgnoreCase(req.getMethod())) return error(405, "Método no permitido", headers);

        String target = req.getUrl().getQueryParameter("u");
        Uri first = target == null ? null : Uri.parse(target);
        if (!allowed(first)) return error(403, "Destino no permitido", headers);

        boolean got = false;
        HttpURLConnection c = null;
        String host = first.getHost();
        try {
            got = SLOTS.tryAcquire(25, TimeUnit.SECONDS);
            if (!got) return error(503, "Demasiadas solicitudes simultáneas", headers);

            String url = target;
            int code = 0;
            for (int hop = 0; ; hop++) {
                c = openWithRetry(url);
                code = c.getResponseCode();
                if (code < 300 || code >= 400) break;
                String loc = c.getHeaderField("Location");
                c.disconnect();
                c = null;
                if (loc == null || hop >= MAX_REDIRECTS) return error(502, "Redirección inválida", headers);
                url = new URL(new URL(url), loc).toString();
                Uri next = Uri.parse(url);
                if (!allowed(next)) return error(403, "Redirección hacia un destino no permitido", headers);
                host = next.getHost();
            }

            long len = c.getContentLengthLong();
            if (len > MAX_BYTES) return error(502, "Respuesta demasiado grande", headers);
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            byte[] body = in == null ? new byte[0] : Net.readCapped(in, MAX_BYTES);

            String ct = c.getContentType();
            String mime = "application/octet-stream";
            String charset = null;
            if (ct != null) {
                String[] parts = ct.split(";");
                mime = parts[0].trim().toLowerCase(Locale.ROOT);
                for (String p : parts) {
                    p = p.trim();
                    if (p.toLowerCase(Locale.ROOT).startsWith("charset=")) charset = p.substring(8).replace("\"", "").trim();
                }
            }
            boolean text = mime.startsWith("text/") || mime.contains("xml") || mime.contains("json");
            if (!text) return error(415, "Tipo de contenido no permitido", headers);
            if (charset == null) charset = sniffCharset(body);
            Charset cs;
            try { cs = Charset.forName(charset); } catch (Exception e) { cs = StandardCharsets.UTF_8; }
            if (!cs.equals(StandardCharsets.UTF_8)) body = new String(body, cs).getBytes(StandardCharsets.UTF_8);
            // Nunca se devuelve HTML/JS ejecutable al origen de la app: todo se entrega como texto plano o datos.
            String outMime = mime.contains("json") ? "application/json" : mime.contains("xml") ? "application/xml" : "text/plain";
            headers.put("Content-Type", outMime + "; charset=utf-8");
            int status = (code >= 100 && code < 300) || (code >= 400 && code < 600) ? code : 502;
            return new WebResourceResponse(outMime, "utf-8", status, status < 400 ? "OK" : "Error", headers, new ByteArrayInputStream(body));
        } catch (Net.TooLargeException e) {
            return error(502, "Respuesta demasiado grande", headers);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return error(503, "Solicitud cancelada", headers);
        } catch (Exception e) {
            // Sin URL ni parámetros en el registro: la consulta puede llevar claves de API.
            Log.w(TAG, host + ": " + e.getClass().getSimpleName());
            return error(502, "La fuente no respondió", headers);
        } finally {
            if (c != null) c.disconnect();
            if (got) SLOTS.release();
        }
    }

    /** Abre la conexión; ante un fallo de red transitorio reintenta una vez. */
    private static HttpURLConnection openWithRetry(String url) throws IOException, InterruptedException {
        IOException last = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(12000);
            c.setReadTimeout(20000);
            c.setRequestMethod("GET");
            c.setRequestProperty("User-Agent", Net.UA);
            c.setRequestProperty("Accept", "application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, text/html;q=0.9, */*;q=0.5");
            c.setRequestProperty("Accept-Language", "es-419,es;q=0.9,en;q=0.8");
            try {
                c.getResponseCode();
                return c;
            } catch (IOException e) {
                c.disconnect();
                last = e;
                if (attempt == 0) Thread.sleep(700);
            }
        }
        throw last;
    }

    private static String sniffCharset(byte[] body) {
        String head = new String(body, 0, Math.min(body.length, 400), StandardCharsets.ISO_8859_1);
        Matcher m = XML_ENC.matcher(head);
        if (m.find()) return m.group(1);
        m = META_CS.matcher(head);
        if (m.find()) return m.group(1);
        return "UTF-8";
    }

    static WebResourceResponse error(int code, String msg, Map<String, String> headers) {
        return new WebResourceResponse("text/plain", "utf-8", code, "Error", headers,
                new ByteArrayInputStream(msg.getBytes(StandardCharsets.UTF_8)));
    }
}
