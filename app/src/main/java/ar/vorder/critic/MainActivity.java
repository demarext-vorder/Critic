package ar.vorder.critic;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import java.io.File;
import java.io.FileOutputStream;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

    private WebView web;
    private FrameLayout root;
    private View fullView;
    private WebChromeClient.CustomViewCallback fullCallback;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window w = getWindow();
        w.setStatusBarColor(Color.parseColor("#0a0a0b"));
        w.setNavigationBarColor(Color.parseColor("#0a0a0b"));

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0a0a0b"));
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0a0a0b"));
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);

        android.webkit.CookieManager.getInstance().setAcceptCookie(true);
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.addJavascriptInterface(new Updater(), "CriticNative");

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost()) && "/proxy".equals(u.getPath())) {
                    return proxy(u.getQueryParameter("u"));
                }
                return loader.shouldInterceptRequest(u);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                if (!req.isForMainFrame()) return false;
                if (isLoginHost(u.getHost())) return false; // inicio de sesión de GitHub para comentar, dentro de la app
                openExternal(u);
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullView != null) { callback.onCustomViewHidden(); return; }
                fullView = view;
                fullCallback = callback;
                root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            }

            @Override
            public void onHideCustomView() { exitFullscreen(); }
        });

        if (state != null) web.restoreState(state);
        else web.loadUrl("https://" + HOST + "/assets/index.html");
    }

    /** Actualizador: baja el APK nuevo desde GitHub Releases y abre el instalador de Android. */
    private class Updater {
        private volatile boolean downloading = false;

        @JavascriptInterface
        public int versionCode() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            } catch (Exception e) { return 0; }
        }

        @JavascriptInterface
        public void share(final String text) {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType("text/plain");
                    i.putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(i, "Compartir nota"));
                } catch (Exception ignored) { }
            });
        }

        /** Pedido HTTP para los comentarios (GitHub y utterances), sin las limitaciones CORS del navegador. */
        @JavascriptInterface
        public void req(final int id, final String method, final String url, final String headersJson, final String body) {
            new Thread(() -> {
                int status = 0; String text;
                HttpURLConnection c = null;
                try {
                    String host = Uri.parse(url).getHost();
                    if (!"https".equals(Uri.parse(url).getScheme()) || !("api.github.com".equals(host) || "api.utteranc.es".equals(host)))
                        throw new Exception("Destino no permitido");
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setRequestMethod(method);
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(20000);
                    c.setRequestProperty("User-Agent", "Critic-Android");
                    if (headersJson != null) {
                        org.json.JSONObject h = new org.json.JSONObject(headersJson);
                        java.util.Iterator<String> it = h.keys();
                        while (it.hasNext()) { String k = it.next(); c.setRequestProperty(k, h.getString(k)); }
                    }
                    if (body != null) {
                        c.setDoOutput(true);
                        byte[] b = body.getBytes(StandardCharsets.UTF_8);
                        c.getOutputStream().write(b);
                        c.getOutputStream().close();
                    }
                    status = c.getResponseCode();
                    InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                    text = in == null ? "" : new String(readAll(in), StandardCharsets.UTF_8);
                } catch (Exception e) {
                    text = String.valueOf(e.getMessage());
                } finally {
                    if (c != null) c.disconnect();
                }
                js("window.CriticNet&&CriticNet.cb(" + id + "," + status + "," + org.json.JSONObject.quote(text) + ")");
            }).start();
        }

        /** Mantiene la pantalla encendida mientras se reproduce un video. */
        @JavascriptInterface
        public void keepScreenOn(final boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        @JavascriptInterface
        public void clearHistory() {
            runOnUiThread(() -> { if (web != null) web.clearHistory(); });
        }

        @JavascriptInterface
        public boolean canInstall() {
            return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
        }

        @JavascriptInterface
        public void openInstallSettings() {
            try {
                startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
            } catch (Exception e) {
                try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) { }
            }
        }

        @JavascriptInterface
        public void download(final String url) {
            if (downloading || url == null || !url.startsWith("https://")) return;
            downloading = true;
            new Thread(() -> {
                HttpURLConnection c = null;
                try {
                    File dir = new File(getCacheDir(), "updates");
                    dir.mkdirs();
                    File out = new File(dir, "update.apk");
                    if (out.exists()) out.delete();
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setInstanceFollowRedirects(true);
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(30000);
                    c.setRequestProperty("User-Agent", UA);
                    int code = c.getResponseCode();
                    if (code != 200) throw new Exception("GitHub respondió " + code);
                    long total = c.getContentLengthLong();
                    InputStream in = c.getInputStream();
                    FileOutputStream fo = new FileOutputStream(out);
                    byte[] buf = new byte[32768];
                    long done = 0; int n; int last = -1;
                    while ((n = in.read(buf)) > 0) {
                        fo.write(buf, 0, n);
                        done += n;
                        if (total > 0) {
                            int pct = (int) (done * 100 / total);
                            if (pct != last) { last = pct; js("window.CriticUpd&&CriticUpd.progress(" + pct + ")"); }
                        }
                    }
                    fo.close(); in.close();
                    if (total > 0 && done != total) throw new Exception("Descarga incompleta");
                    js("window.CriticUpd&&CriticUpd.done()");
                } catch (Exception e) {
                    String m = String.valueOf(e.getMessage()).replace("\\", " ").replace("'", " ");
                    js("window.CriticUpd&&CriticUpd.fail('" + m + "')");
                } finally {
                    if (c != null) c.disconnect();
                    downloading = false;
                }
            }).start();
        }

        @JavascriptInterface
        public boolean install() {
            try {
                File apk = new File(new File(getCacheDir(), "updates"), "update.apk");
                if (!apk.exists()) return false;
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".updates", apk);
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
                return true;
            } catch (Exception e) { return false; }
        }
    }

    private void js(final String code) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(code, null); });
    }

    private static boolean isLoginHost(String h) {
        if (h == null) return false;
        return h.equals("utteranc.es") || h.equals("api.utteranc.es") || h.equals("github.com") || h.endsWith(".github.com");
    }

    private void exitFullscreen() {
        if (fullView == null) return;
        root.removeView(fullView);
        fullView = null;
        web.setVisibility(View.VISIBLE);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        if (fullCallback != null) fullCallback.onCustomViewHidden();
        fullCallback = null;
    }

    private void openExternal(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException ignored) { }
    }

    /** Proxy nativo: evita CORS para leer RSS, YouTube, TMDB y el traductor. */
    private WebResourceResponse proxy(String target) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-store");
        if (target == null || !(target.startsWith("https://") || target.startsWith("http://"))) {
            return error(400, "URL inválida", headers);
        }
        HttpURLConnection c = null;
        try {
            String url = target;
            int code = 0;
            for (int i = 0; i < 6; i++) {
                c = (HttpURLConnection) new URL(url).openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(12000);
                c.setReadTimeout(20000);
                c.setRequestProperty("User-Agent", UA);
                c.setRequestProperty("Accept", "application/rss+xml, application/xml, text/xml, application/json, text/html;q=0.9, */*;q=0.8");
                c.setRequestProperty("Accept-Language", "es-419,es;q=0.9,en;q=0.8");
                code = c.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = c.getHeaderField("Location");
                    c.disconnect();
                    if (loc == null) break;
                    url = new URL(new URL(url), loc).toString();
                    continue;
                }
                break;
            }
            if (code >= 300 && code < 400) return error(502, "Demasiadas redirecciones", headers);
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            byte[] body = in == null ? new byte[0] : readAll(in);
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
            boolean text = mime.startsWith("text/") || mime.contains("xml") || mime.contains("json") || mime.contains("javascript");
            if (text) {
                if (charset == null) charset = sniffCharset(body);
                Charset cs;
                try { cs = Charset.forName(charset); } catch (Exception e) { cs = StandardCharsets.UTF_8; }
                if (!cs.equals(StandardCharsets.UTF_8)) {
                    body = new String(body, cs).getBytes(StandardCharsets.UTF_8);
                }
                headers.put("Content-Type", mime + "; charset=utf-8");
            }
            int status = (code >= 100 && code < 300) || (code >= 400 && code < 600) ? code : 502;
            return new WebResourceResponse(mime, text ? "utf-8" : null, status, status < 400 ? "OK" : "Error", headers, new ByteArrayInputStream(body));
        } catch (Exception e) {
            return error(502, String.valueOf(e.getMessage()), headers);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static String sniffCharset(byte[] body) {
        String head = new String(body, 0, Math.min(body.length, 400), StandardCharsets.ISO_8859_1);
        Matcher m = Pattern.compile("encoding=[\"']([A-Za-z0-9_\\-]+)[\"']").matcher(head);
        if (m.find()) return m.group(1);
        m = Pattern.compile("charset=[\"']?([A-Za-z0-9_\\-]+)").matcher(head);
        if (m.find()) return m.group(1);
        return "UTF-8";
    }

    private static WebResourceResponse error(int code, String msg, Map<String, String> headers) {
        return new WebResourceResponse("text/plain", "utf-8", code, "Error", headers,
                new ByteArrayInputStream(msg.getBytes(StandardCharsets.UTF_8)));
    }

    private static byte[] readAll(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        in.close();
        return out.toByteArray();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (fullView != null) { exitFullscreen(); return; }
        if (web.canGoBack()) { web.goBack(); return; }
        super.onBackPressed();
    }

    @Override
    protected void onPause() { super.onPause(); web.onPause(); }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); }
}
