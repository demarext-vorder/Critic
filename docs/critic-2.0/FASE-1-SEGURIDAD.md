# Critic 2.0 — Fase 1: Security Update

Commit: `dbb6e63` en `develop/critic-2.0`.
Compilación en GitHub Actions: run #14, **éxito** (firma verificada con apksigner, paquete `ar.vorder.critic` confirmado con aapt2, release omitido por ser rama de desarrollo).

## Archivos

| Archivo | Cambio |
|---|---|
| `MainActivity.java` | Solo WebView y navegación; endurecimiento; recuperación si muere el render; liberación en `onDestroy` |
| `NativeBridge.java` (nuevo) | Puente por mensajes limitado al origen de Critic |
| `SafeProxy.java` (nuevo) | Proxy con lista blanca y límites |
| `ApkUpdater.java` (nuevo) | Descarga y verificación del APK |
| `SecureStore.java` (nuevo) | Credenciales cifradas con Android Keystore |
| `Net.java` (nuevo) | Lectura con tope y validación de hosts |
| `native.js` (nuevo) | Cliente del puente y migración de credenciales |
| `app.js` | Uso del puente nuevo, saneado de enlaces y HTML, claves ocultas, actualizador |
| `index.html` | CSP estricta y carga de `native.js` |
| `app.css` | Campo de clave con botón Mostrar/Ocultar |
| `build.gradle.kts` (app) | Sufijo `-dev` en compilaciones de desarrollo |
| `.github/workflows/build.yml` | Jobs separados, permisos mínimos, checksum, verificación de paquete |

## Cambios y justificación

### WebView y puente nativo (hallazgos 1, 7, 14)
- `addJavascriptInterface` se reemplazó por **`WebViewCompat.addWebMessageListener`** con la regla de origen `https://appassets.androidplatform.net`. Android solo inyecta `CriticBridge` en marcos con ese origen. Además se exige marco principal. Los iframes de YouTube y las páginas de GitHub/utterances no lo ven.
- Las respuestas vuelven por el `JavaScriptReplyProxy` del marco que preguntó, no por `evaluateJavascript` global.
- Si la WebView no soporta esa función (versiones de antes de 2020 sin actualizar), queda un **modo reducido**. Mantiene actualizaciones, compartir y pantalla encendida, pero no da credenciales ni pedidos autenticados.
- Sin cookies de terceros, Safe Browsing activo, contenido mixto prohibido, sin ventanas emergentes ni geolocalización.
- La navegación solo admite http(s). `intent:`, `file:`, `javascript:` y otros esquemas se bloquean. Los enlaces externos se abren en el navegador.
- `onRenderProcessGone`: si Android mata el proceso de la WebView, se recrea en lugar de cerrar la app.

### Proxy (hallazgos 4, 9, 10)
- Solo `GET`, solo `https`, sin puertos explícitos, sin IPs literales ni nombres locales.
- Lista blanca en `SafeProxy.ALLOWED`, que también se aplica a **cada redirección** (máximo 5): medios RSS, YouTube, TMDB, OMDb, `translate.googleapis.com` y `api.github.com`.
- Tope de 8 MB (también sin `Content-Length`), máximo 6 conexiones simultáneas y 1 reintento ante fallo de red.
- Solo devuelve texto, XML o JSON, y siempre como `text/plain`, `application/xml` o `application/json`: nunca HTML ejecutable en el origen de la app.
- Sin `Access-Control-Allow-Origin`. Errores genéricos. El registro solo guarda host y tipo de excepción, nunca la URL (puede llevar `api_key`).

### Actualizador (hallazgo 2)
- Solo URLs `https://github.com/demarext-vorder/Critic/releases/download/...`. Cada redirección tiene que quedar en `github.com` o `*.githubusercontent.com`.
- Tope de 150 MB y comprobación de tamaño contra el publicado y contra `Content-Length`.
- **SHA-256**: si el release incluye `Critic.apk.sha256` (lo publica el workflow nuevo), se compara mientras se descarga.
- Antes de ofrecer la instalación verifica: paquete `ar.vorder.critic`, `versionCode` mayor al instalado y **mismo conjunto de certificados de firma** que la app instalada.
- Se descarga a `update.part`. Solo un archivo verificado pasa a `update.apk`, y `install()` solo acepta ese archivo. Las descargas viejas se borran al abrir la app. Se puede cancelar.
- Android sigue pidiendo confirmación para instalar.
- La app ignora releases marcados como borrador o prerelease.

### Credenciales (hallazgos 5, 12)
- Token de GitHub y claves TMDB/OMDb cifrados con AES-256-GCM. La llave vive en Android Keystore.
- **El token de GitHub ya no llega a la página**: Android lo agrega a los pedidos (`auth: true`) y el login (`gh.login`) lo guarda directamente.
- Migración automática al primer inicio: se copia de `localStorage` al almacén cifrado y **recién después** se borra. Si falla, se reintenta en el próximo inicio. Me gusta, notas, caché e idioma no se tocan.
- Claves ocultas en Ajustes con botón Mostrar/Ocultar. Si la app trae una clave compilada, el campo no la muestra.

### Página (hallazgos 3, 8, 11, 15)
- CSP: `script-src 'self'` (sin JavaScript inline), `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, iframes solo de YouTube.
- El `onerror` inline de las imágenes se reemplazó por un único listener.
- Enlaces e imágenes de los feeds pasan por `safeUrl()` (solo http/https). Una nota sin enlace válido se descarta.
- El HTML de los feeds se convierte a texto sin crear elementos (antes se parseaba como documento, y Chrome evaluaba sus `onerror`).
- `postMessage` solo hacia `https://www.youtube.com`, y solo se aceptan mensajes de ese origen.
- Fechas inválidas → 0 en lugar de `NaN`.

### CI (hallazgo 13)
- `develop/**` y pull requests compilan y verifican, pero **nunca publican release**. Su APK queda como artefacto por 14 días, con versión `1.0.N-dev`.
- Job `build` con `contents: read`. Job `release` (solo push a `main`) con `contents: write`.
- `node --check` de todo el JavaScript, verificación del nombre de paquete con `aapt2` y `Critic.apk.sha256` publicado en el release.
- Se borra el keystore temporal del runner después de usarlo.

## Pruebas

| Prueba | Tipo | Resultado |
|---|---|---|
| Compilación y firma (`assembleRelease`, apksigner, aapt2) | Real (GitHub Actions run #14) | ✅ |
| Sintaxis JS | Real (`node --check`, local y CI) | ✅ |
| Migración de claves y token desde `localStorage` | Real (Chrome headless + puente simulado) | ✅ se movieron al almacén y se borraron de `localStorage`; Me gusta intactos |
| Guardar claves en Ajustes / campos ocultos / Mostrar | Real (Chrome headless) | ✅ |
| Nota con enlace `javascript:` | Real (Chrome headless) | ✅ se descarta (en `main` se ejecutaba) |
| HTML malicioso en resumen de feed | Real (Chrome headless) | ✅ texto plano, sin violaciones de CSP |
| Recorrido por las 7 pestañas sin errores ni violaciones de CSP | Real (Chrome headless, modo app y navegador) | ✅ |
| Flujo del actualizador (aviso, descarga, eventos, permiso, instalador) | Real del lado JS, con Android simulado | ✅ envía URL + SHA + tamaño |
| Puente real en Android, Keystore, verificación de firma del APK, proxy real | **Pendiente**: requiere teléfono o emulador | ⏳ |
| Fuentes reales (RSS, TMDB, YouTube) | **Pendiente**: el entorno no tiene acceso a esos sitios | ⏳ |

### Prueba en el teléfono (APK de desarrollo)
1. Bajá el artefacto `Critic-APK` del run de `develop/critic-2.0` en Actions e instalalo encima de la versión actual (misma firma).
2. Verificá: tus claves de TMDB/OMDb siguen funcionando, la sesión de GitHub sigue activa, publicar un comentario, compartir, reproducir un tráiler (pantalla encendida), Ajustes → Buscar actualizaciones.
3. El aviso de actualización debería ofrecer el último release de `main`. Como ese release todavía no publica `.sha256`, se verifica solo por firma, paquete y versión.

## Pendientes y riesgos

- **Login dentro de la WebView**: GitHub sigue abriéndose dentro de la app. Ya no tiene acceso al puente, pero pasarlo a Custom Tabs necesita una página HTTPS propia para la vuelta del login (utterances solo redirige a URLs HTTPS). Hace falta infraestructura: lo consulto antes de hacerlo.
- **Claves en el APK**: si están cargados los secretos `TMDB_KEY`/`OMDB_KEY`, quedan dentro de `config.js` del APK. Ocultarlas de verdad requiere un intermediario (por ejemplo, Cloudflare Workers en su plan gratis) con cuenta y credenciales tuyas: queda para decidir. TMDB permite el uso de su clave v3 desde apps cliente.
- **Clave de firma vieja en el historial**: está rotada y la v1.0.1 se retira en cada release. Quien conserve la v1.0.1 instalada podría recibir un APK firmado con esa clave vieja. Reescribir el historial requiere tu autorización y no elimina copias ya clonadas.
- **SHA de las acciones de GitHub**: no se pudieron fijar por commit porque esos repos no eran accesibles desde el entorno. Siguen por etiqueta mayor (`@v4`, `@v2`).
- **El checksum no es una firma independiente**: viene del mismo release. La autenticidad la garantiza la comparación de certificados de firma.
- **Modo reducido**: en WebViews sin `WEB_MESSAGE_LISTENER` no se puede iniciar sesión para comentar.

## Reversión

- Toda la Fase 1 es un único commit (`dbb6e63`) en una rama aparte: `main` no se tocó.
- Para descartarla: `git push origin --delete develop/critic-2.0`.
- Para revertir solo esta fase dentro de la rama: `git revert dbb6e63`.
- Si se instaló el APK de desarrollo y hay que volver atrás: instalar el último release de `main` (misma firma). Con un `versionCode` menor, Android pide desinstalar antes. En ese caso las claves y la sesión se cargan de nuevo.
