package ar.vorder.critic;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Puente entre la página de Critic y Android.
 *
 * Usa WebMessageListener, que solo inyecta el objeto "CriticBridge" en el marco principal
 * cuyo origen es exactamente https://appassets.androidplatform.net. Ni los iframes de YouTube
 * ni las páginas de inicio de sesión de GitHub pueden verlo ni usarlo.
 *
 * En WebViews muy viejas sin esa función se usa un modo reducido (addJavascriptInterface)
 * que NO da acceso a credenciales ni a pedidos autenticados.
 */
final class NativeBridge {
    static final String HOST = "appassets.androidplatform.net";
    static final String ORIGIN = "https://" + HOST;

    private static final String[] REQ_HOSTS = { "api.github.com", "api.utteranc.es" };
    private static final String UT_TOKEN = "https://api.utteranc.es/token";
    private static final int MAX_BODY = 64 * 1024;
    private static final long MAX_RESP = 2L * 1024 * 1024;

    interface Reply { void send(String json); }

    private final MainActivity act;
    private final WebView web;
    private final SecureStore store;
    private final ApkUpdater updater;
    private final ExecutorService io = Executors.newFixedThreadPool(3);
    private volatile boolean appPageShown = false;
    private boolean secure = false;

    NativeBridge(MainActivity act, WebView web) {
        this.act = act;
        this.web = web;
        this.store = new SecureStore(act);
        this.updater = new ApkUpdater(act);
    }

    ApkUpdater updater() { return updater; }

    void attach() {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            secure = true;
            WebViewCompat.addWebMessageListener(web, "CriticBridge", Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                        if (!isMainFrame || !isAppOrigin(sourceOrigin)) return;
                        String data = message.getData();
                        if (data == null) return;
                        handle(data, json -> act.runOnUiThread(() -> {
                            try { replyProxy.postMessage(json); } catch (Exception ignored) { }
                        }), true);
                    });
        } else {
            web.addJavascriptInterface(new Legacy(), "CriticBridgeLegacy");
        }
    }

    /** MainActivity avisa qué página está en el marco principal (para el modo reducido). */
    void onPageStarted(String url) {
        Uri u = url == null ? null : Uri.parse(url);
        appPageShown = u != null && "https".equals(u.getScheme()) && HOST.equals(u.getHost());
    }

    void shutdown() {
        io.shutdownNow();
        updater.cancel();
    }

    private static boolean isAppOrigin(Uri o) {
        return o != null && "https".equals(o.getScheme()) && HOST.equals(o.getHost()) && o.getPort() == -1;
    }

    private final class Legacy {
        @JavascriptInterface
        public void postMessage(String data) {
            if (!appPageShown || data == null) return;
            handle(data, json -> act.runOnUiThread(() -> {
                if (!appPageShown || web.getUrl() == null || !HOST.equals(Uri.parse(web.getUrl()).getHost())) return;
                web.evaluateJavascript("window.CriticBridgeLegacyCb&&CriticBridgeLegacyCb(" + JSONObject.quote(json) + ")", null);
            }), false);
        }
    }

    private void handle(String raw, Reply r, boolean trusted) {
        final int id;
        final String fn;
        final JSONObject a;
        try {
            JSONObject m = new JSONObject(raw);
            id = m.optInt("id");
            fn = m.optString("fn");
            JSONObject args = m.optJSONObject("args");
            a = args == null ? new JSONObject() : args;
        } catch (Exception e) {
            return;
        }
        try {
            switch (fn) {
                case "info": {
                    JSONObject o = new JSONObject();
                    PackageInfo p = act.getPackageManager().getPackageInfo(act.getPackageName(), 0);
                    o.put("versionCode", Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode);
                    o.put("versionName", p.versionName);
                    o.put("secure", trusted);
                    ok(r, id, o);
                    return;
                }
                case "share": {
                    final String text = clip(a.optString("text"), 2000);
                    act.runOnUiThread(() -> {
                        try {
                            Intent i = new Intent(Intent.ACTION_SEND);
                            i.setType("text/plain");
                            i.putExtra(Intent.EXTRA_TEXT, text);
                            act.startActivity(Intent.createChooser(i, "Compartir nota"));
                        } catch (Exception ignored) { }
                    });
                    ok(r, id, true);
                    return;
                }
                case "keepScreenOn": {
                    final boolean on = a.optBoolean("on");
                    act.runOnUiThread(() -> {
                        if (on) act.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        else act.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    });
                    ok(r, id, true);
                    return;
                }
                case "clearHistory":
                    act.runOnUiThread(web::clearHistory);
                    ok(r, id, true);
                    return;
                case "canInstall":
                    ok(r, id, updater.canInstall());
                    return;
                case "openInstallSettings":
                    act.runOnUiThread(updater::openInstallSettings);
                    ok(r, id, true);
                    return;
                case "update.download":
                    updater.download(a.optString("url"), a.optString("sha", null), a.optLong("size", 0), new ApkUpdater.Events() {
                        @Override public void progress(int pct) { event(r, "progress", "p", pct); }
                        @Override public void done() { event(r, "done", null, null); }
                        @Override public void fail(String msg) { event(r, "fail", "e", msg); }
                    });
                    ok(r, id, true);
                    return;
                case "update.cancel":
                    updater.cancel();
                    ok(r, id, true);
                    return;
                case "update.install":
                    act.runOnUiThread(() -> ok(r, id, updater.install()));
                    return;
                default:
                    break;
            }
            // Lo que sigue maneja credenciales: solo con el puente seguro.
            if (!trusted) { fail(r, id, "No disponible en esta versión de WebView"); return; }
            switch (fn) {
                case "secret.get": {
                    JSONObject o = new JSONObject();
                    o.put("tmdb", nz(store.get("tmdb")));
                    o.put("omdb", nz(store.get("omdb")));
                    o.put("gh", store.has("gh") && store.get("gh") != null); // el token nunca vuelve a la página
                    ok(r, id, o);
                    return;
                }
                case "secret.set": {
                    String k = a.optString("k");
                    if (!k.equals("tmdb") && !k.equals("omdb") && !k.equals("gh")) { fail(r, id, "Clave desconocida"); return; }
                    String v = a.isNull("v") ? null : clip(a.optString("v").trim(), 4096);
                    if (store.put(k, v)) ok(r, id, true); else fail(r, id, "No se pudo guardar de forma segura");
                    return;
                }
                case "location.get":
                    act.runOnUiThread(() -> act.location().get(new LocationHelper.Callback() {
                        @Override public void ok(double lat, double lon) {
                            try { JSONObject o = new JSONObject(); o.put("lat", lat); o.put("lon", lon); NativeBridge.ok(r, id, o); } catch (Exception ignored) { }
                        }
                        @Override public void fail(String msg) { NativeBridge.fail(r, id, msg); }
                    }));
                    return;
                case "openInApp": {
                    final Uri u = Uri.parse(a.optString("url"));
                    if (!"https".equals(u.getScheme()) || Net.isLocalOrIp(u.getHost())) { fail(r, id, "Dirección no permitida"); return; }
                    act.runOnUiThread(() -> act.openInApp(u));
                    ok(r, id, true);
                    return;
                }
                case "gh.login":
                    io.execute(() -> ghLogin(r, id, a.optString("session")));
                    return;
                case "req":
                    io.execute(() -> request(r, id, a));
                    return;
                default:
                    fail(r, id, "Función desconocida");
            }
        } catch (Exception e) {
            fail(r, id, "Error interno");
        }
    }

    /** Cambia la sesión temporal de utterances por el token y lo guarda cifrado. */
    private void ghLogin(Reply r, int id, String session) {
        if (session == null || session.isEmpty() || session.length() > 4096) { fail(r, id, "Sesión inválida"); return; }
        try {
            Resp res = send("POST", UT_TOKEN, json("Content-Type", "application/json"), JSONObject.quote(session), false);
            if (res.status != 200) { fail(r, id, "No se pudo validar la sesión"); return; }
            Object v = new JSONTokener(res.text).nextValue();
            String token = v instanceof String ? (String) v : null;
            if (token == null || token.isEmpty() || !store.put("gh", token)) { fail(r, id, "No se pudo guardar la sesión"); return; }
            ok(r, id, true);
        } catch (Exception e) {
            fail(r, id, "No se pudo validar la sesión");
        }
    }

    /** Pedido HTTP para comentarios (GitHub y utterances). El token lo agrega Android, no la página. */
    private void request(Reply r, int id, JSONObject a) {
        try {
            String method = a.optString("method", "GET").toUpperCase(Locale.ROOT);
            if (!method.equals("GET") && !method.equals("POST")) { fail(r, id, "Método no permitido"); return; }
            String url = a.optString("url");
            Uri u = Uri.parse(url);
            if (!"https".equals(u.getScheme()) || u.getPort() != -1 || !Net.hostIn(u.getHost(), REQ_HOSTS)
                    || !(u.getHost().equals("api.github.com") || u.getHost().equals("api.utteranc.es"))) {
                fail(r, id, "Destino no permitido");
                return;
            }
            String body = a.isNull("body") ? null : a.optString("body", null);
            if (body != null && body.length() > MAX_BODY) { fail(r, id, "Texto demasiado largo"); return; }
            JSONObject h = a.optJSONObject("headers");
            Resp res = send(method, url, h == null ? new JSONObject() : h, body, a.optBoolean("auth"));
            if (res.status == 401 && a.optBoolean("auth")) store.put("gh", null); // sesión vencida
            JSONObject o = new JSONObject();
            o.put("status", res.status);
            o.put("text", res.text);
            ok(r, id, o);
        } catch (Exception e) {
            JSONObject o = new JSONObject();
            try { o.put("status", 0); o.put("text", "Sin conexión"); } catch (Exception ignored) { }
            ok(r, id, o);
        }
    }

    private static final class Resp { int status; String text; }

    private Resp send(String method, String url, JSONObject headers, String body, boolean auth) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod(method);
            c.setConnectTimeout(15000);
            c.setReadTimeout(20000);
            c.setRequestProperty("User-Agent", "Critic-Android");
            Iterator<String> it = headers.keys();
            while (it.hasNext()) {
                String k = it.next();
                String kl = k.toLowerCase(Locale.ROOT);
                if (kl.equals("accept") || kl.equals("content-type")) c.setRequestProperty(k, clip(headers.optString(k), 200));
            }
            if (auth) {
                String token = store.get("gh");
                if (token != null) c.setRequestProperty("Authorization", "token " + token);
            }
            if (body != null) {
                c.setDoOutput(true);
                try (OutputStream o = c.getOutputStream()) { o.write(body.getBytes(StandardCharsets.UTF_8)); }
            }
            Resp res = new Resp();
            res.status = c.getResponseCode();
            InputStream in = res.status >= 400 ? c.getErrorStream() : c.getInputStream();
            res.text = in == null ? "" : new String(Net.readCapped(in, MAX_RESP), StandardCharsets.UTF_8);
            return res;
        } finally {
            c.disconnect();
        }
    }

    private static JSONObject json(String k, String v) throws Exception { JSONObject o = new JSONObject(); o.put(k, v); return o; }
    private static String nz(String s) { return s == null ? "" : s; }
    private static String clip(String s, int n) { return s == null ? "" : s.length() > n ? s.substring(0, n) : s; }

    private static void ok(Reply r, int id, Object v) {
        try {
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("ok", true);
            o.put("v", v);
            r.send(o.toString());
        } catch (Exception ignored) { }
    }

    private static void fail(Reply r, int id, String msg) {
        try {
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("ok", false);
            o.put("e", msg);
            r.send(o.toString());
        } catch (Exception ignored) { }
    }

    private static void event(Reply r, String type, String k, Object v) {
        try {
            JSONObject o = new JSONObject();
            o.put("ev", "upd");
            o.put("type", type);
            if (k != null) o.put(k, v);
            r.send(o.toString());
        } catch (Exception ignored) { }
    }
}
