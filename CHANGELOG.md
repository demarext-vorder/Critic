# Changelog

## [Sin publicar] — Critic 2.0 (rama `develop/critic-2.0`)

### Seguridad (Fase 1)
- Las funciones nativas solo responden a la página de Critic, nunca a iframes ni a sitios externos.
- El proxy ya no es abierto: solo HTTPS hacia los medios y servicios que usa la app, con límites de tamaño y conexiones.
- El actualizador solo descarga desde los Releases oficiales y verifica checksum, paquete, versión y firma antes de instalar.
- La sesión de GitHub y las claves de TMDB/OMDb se guardan cifradas (Android Keystore) y se migran solas desde versiones anteriores.
- Las claves quedan ocultas en Ajustes.
- Política de seguridad de contenido (CSP) y saneado de enlaces y HTML de los feeds: corrige una inyección de código posible a través de un feed en español.
- Sin cookies de terceros; la app se recupera si el motor web se cae.
- La CI compila la rama de desarrollo sin publicar releases y publica el checksum SHA-256 de cada APK.

### Cambios previos en `main`
- Se quitaron los filtros Todos/Películas/Series/Documentales de "Últimos tráilers".
