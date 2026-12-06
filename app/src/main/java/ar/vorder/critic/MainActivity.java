package ar.vorder.critic;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.webkit.WebViewAssetLoader;

/**
 * Pantalla única de Critic: aloja la WebView con la interfaz (assets locales servidos en
 * https://appassets.androidplatform.net), el proxy seguro y el puente nativo.
 */
public class MainActivity extends Activity {
    private static final String HOST = NativeBridge.HOST;
    private static final String HOME = "https://" + HOST + "/assets/index.html";
    private static final int BG = Color.parseColor("#0a0a0b");

    private WebView web;
    private FrameLayout root;
    private View fullView;
    private WebChromeClient.CustomViewCallback fullCallback;
    private NativeBridge bridge;
    private LocationHelper location;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window w = getWindow();
        w.setStatusBarColor(BG);
        w.setNavigationBarColor(BG);

        location = new LocationHelper(this);
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        setContentView(root);
        createWebView(state);
    }

    private void createWebView(Bundle state) {
        web = new WebView(this);
        web.setBackgroundColor(BG);
        root.addView(web, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSafeBrowsingEnabled(true);
        s.setGeolocationEnabled(false);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);                      // sesión de GitHub/utterances (primera parte)
        cm.setAcceptThirdPartyCookies(web, false);     // sin cookies de terceros

        bridge = new NativeBridge(this, web);
        bridge.attach();
        bridge.updater().cleanup();

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) {
                    if ("/proxy".equals(u.getPath())) return SafeProxy.handle(req, NativeBridge.ORIGIN);
                    WebResourceResponse r = loader.shouldInterceptRequest(u);
                    return r != null ? r : SafeProxy.error(404, "No encontrado", new java.util.HashMap<>());
                }
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                String scheme = u.getScheme() == null ? "" : u.getScheme();
                boolean isWeb = scheme.equals("https") || scheme.equals("http");
                if (scheme.equals("https") && HOST.equals(u.getHost())) return false;
                if (!req.isForMainFrame()) return !isWeb;               // iframes: solo http(s)
                if (scheme.equals("https") && isLoginHost(u.getHost())) return false; // login de GitHub para comentar
                if (isWeb) openExternal(u);                             // el resto, en el navegador
                return true;                                            // intent:, file:, javascript:… bloqueados
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                bridge.onPageStarted(url);
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // El proceso de la WebView murió (memoria baja): se recrea en lugar de cerrar la app.
                if (view != web) return true;
                root.removeView(web);
                bridge.shutdown();
                web.destroy();
                web = null;
                createWebView(null);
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

        if (state != null && web.restoreState(state) != null) return;
        web.loadUrl(HOME);
    }

    private static boolean isLoginHost(String h) {
        if (h == null) return false;
        return h.equals("utteranc.es") || h.equals("api.utteranc.es") || h.equals("github.com") || h.endsWith(".github.com");
    }

    private void exitFullscreen() {
        if (fullView == null) return;
        root.removeView(fullView);
        fullView = null;
        if (web != null) web.setVisibility(View.VISIBLE);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        if (fullCallback != null) fullCallback.onCustomViewHidden();
        fullCallback = null;
    }

    LocationHelper location() { return location; }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == LocationHelper.REQ) {
            boolean ok = results.length > 0 && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
            location.onPermissionResult(ok);
        }
    }

    /** Abre una página (por ejemplo, funciones de un cine) en una ventana dentro de Critic (Custom Tab). */
    void openInApp(Uri u) {
        try {
            CustomTabsIntent tab = new CustomTabsIntent.Builder()
                    .setDefaultColorSchemeParams(new CustomTabColorSchemeParams.Builder()
                            .setToolbarColor(BG).setNavigationBarColor(BG).build())
                    .setColorScheme(CustomTabsIntent.COLOR_SCHEME_DARK)
                    .setShowTitle(true)
                    .setShareState(CustomTabsIntent.SHARE_STATE_OFF)
                    .build();
            tab.launchUrl(this, u);
        } catch (Exception e) {
            openExternal(u);
        }
    }

    private void openExternal(Uri u) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, u);
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(i);
        } catch (ActivityNotFoundException ignored) { }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (fullView != null) { exitFullscreen(); return; }
        if (web != null && web.canGoBack()) { web.goBack(); return; }
        super.onBackPressed();
    }

    @Override
    protected void onPause() { super.onPause(); if (web != null) web.onPause(); }

    @Override
    protected void onResume() { super.onResume(); if (web != null) web.onResume(); }

    @Override
    protected void onDestroy() {
        if (bridge != null) bridge.shutdown();
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
