# Critic 2.0 — Fase 0: auditoría y estado inicial

Rama de trabajo: `develop/critic-2.0` (creada desde `main` en `47e51bf`).
Fecha: 6 de diciembre de 2026.

## Estado inicial

| Área | Detalle |
|---|---|
| Arquitectura | App Android de una sola Activity (Java 17) con WebView que sirve assets locales en `https://appassets.androidplatform.net` |
| Código | `MainActivity.java` (408 líneas), `app.js` (1 152 líneas, un solo archivo), `app.css`, `index.html`, `config.js` |
| Build | AGP 8.5.2, Gradle 8.9, compileSdk/targetSdk 34, minSdk 26, sin minificación, lint desactivado |
| Dependencias | `androidx.webkit:webkit:1.11.0`, `androidx.core:core:1.12.0` |
| Permisos | `INTERNET`, `REQUEST_INSTALL_PACKAGES` (ambos necesarios) |
| CI | Un job: compila, firma con `SIGNING_KEY`, publica release `v1.0.N` en cada push a `main` |
| Pruebas | Ninguna automatizada |
| Historial | 13 commits, todos del 5/12/2026 |

## Hallazgos verificados

Gravedad: **A** alta · **M** media · **B** baja. Todos se comprobaron leyendo el código y, cuando fue posible, ejecutándolo en Chrome headless.

| # | Hallazgo | Grav. | Cómo se verificó |
|---|---|---|---|
| 1 | `addJavascriptInterface("CriticNative")` expone descarga e instalación de APK, pedidos HTTP y el token a **todos** los marcos: iframes de YouTube y páginas de login de GitHub cargadas en la misma WebView | A | Lectura de `MainActivity` |
| 2 | `download(url)` aceptaba cualquier URL HTTPS; `install()` abría el instalador sin verificar paquete, versión ni firma | A | Lectura de `MainActivity` |
| 3 | XSS: el enlace de una nota de feed en español se insertaba tal cual en "Nota completa"; un `javascript:` se ejecutaba dentro de la app (con acceso al punto 1 y al token en `localStorage`) | A | **Reproducido** con un feed de prueba: se ejecutó `alert(document.domain)` |
| 4 | Proxy `/proxy?u=` abierto: cualquier http/https, incluidas IPs privadas y `localhost`; respondía con `Access-Control-Allow-Origin: *` (cualquier marco podía leer la respuesta) | A | Lectura de `MainActivity` |
| 5 | Token de GitHub y claves TMDB/OMDb guardados en `localStorage` en texto plano | M | Lectura de `app.js` |
| 6 | La clave de firma original (`app/critic.keystore`) y su contraseña están en el historial público (commit `5f26178`) | M | `git log --all`; ya rotada en v1.0.2 y v1.0.1 retirada por el workflow |
| 7 | Cookies de terceros habilitadas en la WebView | B | Lectura de `MainActivity` |
| 8 | Sin Content Security Policy; un manejador `onerror` inline en todas las imágenes | M | Lectura de `app.js`/`index.html` |
| 9 | Proxy sin límite de tamaño de respuesta (todo a memoria) ni de conexiones simultáneas | M | Lectura de `MainActivity` |
| 10 | Mensajes de error internos (excepciones) devueltos a la página | B | Lectura de `MainActivity` |
| 11 | `postMessage` al reproductor de YouTube con destino `*`; `new URL(e.origin)` podía lanzar con origen `null` | B | Lectura de `app.js` |
| 12 | Claves de API visibles en texto en Ajustes | B | Lectura de `app.js` |
| 13 | CI con `contents: write` para todo el job, sin checksum publicado, acciones por etiqueta (no por SHA) | B | Lectura del workflow |
| 14 | Sin manejo de caída del proceso de render de la WebView (la app se cierra) | M | Lectura de `MainActivity` |
| 15 | Fechas inválidas en feeds producen `NaN` y desordenan la lista | B | **Reproducido** con un feed de prueba |

## Hallazgos de las fases siguientes (anotados, no corregidos todavía)

- `RX.rumor` marca como rumor cualquier título con "exclusive/exclusiva" (Fase 2/4).
- Carga de pestañas sin cancelación: resultados viejos pueden pisar a los nuevos (Fase 2).
- `refresh(true)` muestra "Actualizado" aunque fallen todas las fuentes (Fase 2).
- Hilos de comentarios: búsqueda por título sin bloqueo puede crear duplicados; sin paginación (> 100) (Fase 2/10).
- Traducción depende de un endpoint no documentado de Google (Fase 4/7).
- `app.js` monolítico (Fase 5).

## Entorno de verificación

- No hay SDK de Android ni emulador en el entorno de trabajo: la compilación se verifica en GitHub Actions.
- La interfaz web se prueba en Chrome headless con un servidor local que simula el proxy y un puente de Android falso.
- Desde el entorno no hay acceso a los sitios de noticias, así que las fuentes reales no se pudieron probar acá.
