package ar.vorder.critic;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

import java.util.ArrayList;
import java.util.List;

/**
 * Ubicación aproximada (permiso COARSE) solo para buscar cines cercanos.
 * No se guarda ni se envía a ningún lado desde acá: se devuelve a la página de Critic.
 */
final class LocationHelper {
    interface Callback {
        void ok(double lat, double lon);
        void fail(String msg);
    }

    static final int REQ = 4201;
    private static final long FRESH_MS = 15 * 60 * 1000L;
    private static final long TIMEOUT_MS = 15000L;

    private final Activity act;
    private final List<Callback> waiting = new ArrayList<>();
    private final Handler main = new Handler(Looper.getMainLooper());

    LocationHelper(Activity act) { this.act = act; }

    private boolean granted() {
        return act.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || act.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    /** Se llama desde el hilo principal. */
    void get(Callback cb) {
        if (granted()) { fetch(cb); return; }
        waiting.add(cb);
        if (waiting.size() == 1) act.requestPermissions(new String[]{ Manifest.permission.ACCESS_COARSE_LOCATION }, REQ);
    }

    /** MainActivity reenvía acá el resultado del pedido de permiso. */
    void onPermissionResult(boolean ok) {
        List<Callback> list = new ArrayList<>(waiting);
        waiting.clear();
        for (Callback cb : list) {
            if (ok) fetch(cb); else cb.fail("Sin permiso de ubicación");
        }
    }

    @SuppressWarnings({"MissingPermission", "deprecation"})
    private void fetch(final Callback cb) {
        final LocationManager lm = (LocationManager) act.getSystemService(Activity.LOCATION_SERVICE);
        if (lm == null) { cb.fail("Ubicación no disponible"); return; }
        try {
            // 1) Una ubicación reciente ya conocida alcanza (es aproximada igual)
            Location best = null;
            for (String p : lm.getProviders(true)) {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            }
            if (best != null && System.currentTimeMillis() - best.getTime() < FRESH_MS) {
                cb.ok(best.getLatitude(), best.getLongitude());
                return;
            }
            // 2) Si no, se pide una nueva
            String provider = lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) ? LocationManager.NETWORK_PROVIDER
                    : lm.isProviderEnabled(LocationManager.GPS_PROVIDER) ? LocationManager.GPS_PROVIDER : null;
            if (provider == null) {
                if (best != null) cb.ok(best.getLatitude(), best.getLongitude());
                else cb.fail("Activá la ubicación del teléfono");
                return;
            }
            final Location fallback = best;
            final boolean[] done = { false };
            final Runnable timeout = () -> {
                if (done[0]) return;
                done[0] = true;
                if (fallback != null) cb.ok(fallback.getLatitude(), fallback.getLongitude());
                else cb.fail("No se pudo obtener la ubicación");
            };
            main.postDelayed(timeout, TIMEOUT_MS);
            if (Build.VERSION.SDK_INT >= 30) {
                lm.getCurrentLocation(provider, null, act.getMainExecutor(), l -> {
                    if (done[0]) return;
                    done[0] = true;
                    main.removeCallbacks(timeout);
                    if (l != null) cb.ok(l.getLatitude(), l.getLongitude());
                    else if (fallback != null) cb.ok(fallback.getLatitude(), fallback.getLongitude());
                    else cb.fail("No se pudo obtener la ubicación");
                });
            } else {
                lm.requestSingleUpdate(provider, new LocationListener() {
                    @Override public void onLocationChanged(Location l) {
                        if (done[0]) return;
                        done[0] = true;
                        main.removeCallbacks(timeout);
                        cb.ok(l.getLatitude(), l.getLongitude());
                    }
                    @Override public void onStatusChanged(String p, int s, Bundle b) { }
                    @Override public void onProviderEnabled(String p) { }
                    @Override public void onProviderDisabled(String p) { }
                }, Looper.getMainLooper());
            }
        } catch (SecurityException e) {
            cb.fail("Sin permiso de ubicación");
        } catch (Exception e) {
            cb.fail("No se pudo obtener la ubicación");
        }
    }
}
