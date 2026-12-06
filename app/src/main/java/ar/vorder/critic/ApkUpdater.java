package ar.vorder.critic;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Actualizador integrado. Solo descarga desde los Releases del repo oficial de Critic,
 * valida cada redirección y el tamaño, y antes de ofrecer la instalación verifica:
 * SHA-256 publicado junto al APK (si existe), paquete "ar.vorder.critic",
 * versión mayor a la instalada y misma firma que la app instalada.
 */
final class ApkUpdater {
    interface Events {
        void progress(int pct);
        void done();
        void fail(String msg);
    }

    private static final String RELEASE_PATH = "/demarext-vorder/critic/releases/download/";
    private static final String[] DOWNLOAD_HOSTS = { "github.com", "githubusercontent.com" };
    private static final long MAX_APK = 150L * 1024 * 1024;
    private static final Pattern SHA = Pattern.compile("\\b([0-9a-fA-F]{64})\\b");

    private final Activity act;
    private volatile boolean busy = false;
    private volatile boolean cancel = false;
    private volatile File verified = null;

    ApkUpdater(Activity act) { this.act = act; }

    private File dir() { return new File(act.getCacheDir(), "updates"); }

    /** Borra descargas viejas o incompletas (al abrir la app). */
    void cleanup() {
        if (busy) return;
        File[] fs = dir().listFiles();
        if (fs != null) for (File f : fs) //noinspection ResultOfMethodCallIgnored
            f.delete();
        verified = null;
    }

    static boolean isReleaseUrl(String url) {
        if (url == null) return false;
        Uri u = Uri.parse(url);
        String path = u.getPath() == null ? "" : u.getPath().toLowerCase(Locale.ROOT);
        return "https".equals(u.getScheme()) && "github.com".equals(u.getHost()) && u.getPort() == -1
                && path.startsWith(RELEASE_PATH) && !path.contains("..");
    }

    private static boolean isDownloadHop(String url) {
        Uri u = Uri.parse(url);
        return "https".equals(u.getScheme()) && u.getPort() == -1 && Net.hostIn(u.getHost(), DOWNLOAD_HOSTS);
    }

    boolean canInstall() {
        return Build.VERSION.SDK_INT < 26 || act.getPackageManager().canRequestPackageInstalls();
    }

    void openInstallSettings() {
        try {
            act.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + act.getPackageName())));
        } catch (Exception e) {
            try { act.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + act.getPackageName()))); } catch (Exception ignored) { }
        }
    }

    void cancel() { cancel = true; }

    void download(final String url, final String shaUrl, final long expectedSize, final Events ev) {
        if (!isReleaseUrl(url) || (shaUrl != null && !shaUrl.isEmpty() && !isReleaseUrl(shaUrl))) {
            ev.fail("La descarga no proviene del repositorio oficial de Critic");
            return;
        }
        synchronized (this) {
            if (busy) { ev.fail("Ya hay una descarga en curso"); return; }
            busy = true;
        }
        cancel = false;
        verified = null;
        new Thread(() -> {
            File d = dir();
            //noinspection ResultOfMethodCallIgnored
            d.mkdirs();
            File part = new File(d, "update.part");
            File out = new File(d, "update.apk");
            //noinspection ResultOfMethodCallIgnored
            part.delete();
            //noinspection ResultOfMethodCallIgnored
            out.delete();
            HttpURLConnection c = null;
            try {
                String expectedSha = (shaUrl == null || shaUrl.isEmpty()) ? null : fetchSha(shaUrl);
                c = open(url);
                long total = c.getContentLengthLong();
                if (total > MAX_APK) throw new IOException("El archivo es demasiado grande");
                if (expectedSize > 0 && total > 0 && total != expectedSize) throw new IOException("El tamaño no coincide con el publicado");
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                long done = 0;
                try (InputStream in = c.getInputStream(); FileOutputStream fo = new FileOutputStream(part)) {
                    byte[] buf = new byte[32768];
                    int n, last = -1;
                    while ((n = in.read(buf)) > 0) {
                        if (cancel) throw new IOException("Descarga cancelada");
                        done += n;
                        if (done > MAX_APK) throw new IOException("El archivo es demasiado grande");
                        fo.write(buf, 0, n);
                        md.update(buf, 0, n);
                        if (total > 0) {
                            int pct = (int) (done * 100 / total);
                            if (pct != last) { last = pct; ev.progress(pct); }
                        }
                    }
                    fo.getFD().sync();
                }
                if (total > 0 && done != total) throw new IOException("Descarga incompleta");
                if (expectedSize > 0 && done != expectedSize) throw new IOException("Descarga incompleta");
                if (expectedSha != null && !expectedSha.equalsIgnoreCase(hex(md.digest())))
                    throw new IOException("El archivo no coincide con el publicado (SHA-256)");
                verifyApk(part);
                if (!part.renameTo(out)) throw new IOException("No se pudo guardar la actualización");
                verified = out;
                ev.done();
            } catch (Exception e) {
                //noinspection ResultOfMethodCallIgnored
                part.delete();
                String m = e.getMessage();
                ev.fail(m == null || m.length() > 120 ? "No se pudo descargar la actualización" : m);
            } finally {
                if (c != null) c.disconnect();
                busy = false;
            }
        }, "critic-updater").start();
    }

    /** Sigue redirecciones a mano, validando que cada salto quede dentro de GitHub. */
    private static HttpURLConnection open(String url) throws IOException {
        for (int hop = 0; hop < 6; hop++) {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "Critic-Android");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null) break;
                url = new URL(new URL(url), loc).toString();
                if (!isDownloadHop(url)) throw new IOException("Redirección no permitida");
                continue;
            }
            if (code != 200) { c.disconnect(); throw new IOException("GitHub respondió " + code); }
            return c;
        }
        throw new IOException("Demasiadas redirecciones");
    }

    private static String fetchSha(String url) throws IOException {
        HttpURLConnection c = open(url);
        try {
            String txt = new String(Net.readCapped(c.getInputStream(), 4096), StandardCharsets.UTF_8);
            Matcher m = SHA.matcher(txt);
            if (!m.find()) throw new IOException("Checksum publicado inválido");
            return m.group(1);
        } finally {
            c.disconnect();
        }
    }

    private void verifyApk(File apk) throws Exception {
        PackageManager pm = act.getPackageManager();
        int flags = PackageManager.GET_SIGNATURES;
        if (Build.VERSION.SDK_INT >= 28) flags |= PackageManager.GET_SIGNING_CERTIFICATES;
        PackageInfo got = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (got == null) throw new IOException("El archivo descargado no es un APK válido");
        if (!act.getPackageName().equals(got.packageName)) throw new IOException("El APK no corresponde a Critic");
        PackageInfo mine = pm.getPackageInfo(act.getPackageName(), flags);
        if (versionOf(got) <= versionOf(mine)) throw new IOException("La versión descargada no es más nueva que la instalada");
        Set<String> a = signers(got), b = signers(mine);
        if (a.isEmpty() || b.isEmpty()) throw new IOException("No se pudo verificar la firma del APK");
        if (!a.equals(b)) throw new IOException("La firma del APK no coincide con la app instalada");
    }

    @SuppressWarnings("deprecation")
    private static long versionOf(PackageInfo p) {
        return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
    }

    @SuppressWarnings("deprecation")
    private static Set<String> signers(PackageInfo p) {
        Set<String> out = new HashSet<>();
        Signature[] sigs = null;
        if (Build.VERSION.SDK_INT >= 28 && p.signingInfo != null) sigs = p.signingInfo.getApkContentsSigners();
        if ((sigs == null || sigs.length == 0) && p.signatures != null) sigs = p.signatures;
        if (sigs != null) {
            for (Signature s : sigs) {
                try { out.add(hex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray()))); } catch (Exception ignored) { }
            }
        }
        return out;
    }

    private static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder(b.length * 2);
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x));
        return sb.toString();
    }

    /** Abre el instalador de Android solo con un APK ya verificado (Android pide confirmación). */
    boolean install() {
        File apk = verified;
        if (apk == null || !apk.exists()) return false;
        try {
            Uri uri = FileProvider.getUriForFile(act, act.getPackageName() + ".updates", apk);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(i);
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}
