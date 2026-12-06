# Changelog

## [Sin publicar] — Critic 2.0 (rama `develop/critic-2.0`)

### Cartelera
- Cines cercanos: la lista de cines de Argentina viene incluida en la app (la genera GitHub al compilar desde OpenStreetMap); la consulta en vivo queda como respaldo, con más servidores y tolerancia a respuestas XML. Corrige el error "Unexpected token '<'".
- "Ver funciones cerca": con tu ubicación aproximada, lista los cines más cercanos (OpenStreetMap) ordenados por distancia; las funciones de cada cine se abren dentro de la app.
- Se quitó la fila de cadenas de cine.
- La compilación incluye la clave de TMDB: cartelera, destacadas "En cines", fichas y tráileres funcionan sin configurar nada.
- Nueva sección Cartelera (en el menú): películas en cines de Argentina, tráiler priorizando español latino y botón "Funciones en …" según la cadena elegida (Cinemark, Cinépolis, Showcase, IMAX, Cinemacenter, Atlas, Cinema Adrogué).
- Ajustes ya no pide claves de TMDB ni OMDb: van incluidas en la compilación (secretos TMDB_KEY / OMDB_KEY).

### Diseño
- Feed con videos: después de cada nota va un video, rotando tráiler → CriticSight → SensaCine (cada tipo aparece cada 3 notas).
- Feed más limpio: sin "Para vos", sin el título "Últimas noticias" y sin filtros por medio; el menú queda con Noticias y CriticSight.
- Las secciones pasan a un menú en la barra superior: la destacada queda más arriba.
- Se quitó la fila "Últimos tráilers": los tráilers aparecen dentro del feed, uno cada 3 notas, con el video grande (estilo X).
- Corregido: abrir la búsqueda o los ajustes desde la barra no sumaba un paso al historial, y "Atrás" cerraba la app.

### Estabilidad (Fase 2)
- Sin conexión o con todas las fuentes caídas aparece un aviso con "Reintentar" en lugar de una carga infinita.
- Si un medio no responde, sus notas recientes siguen visibles.
- Menos notas repetidas: se detectan enlaces con parámetros de seguimiento y títulos iguales entre medios.
- "Exclusiva" ya no se considera rumor.
- Al desactivar la traducción se ven los textos originales.
- La búsqueda muestra siempre el último resultado y avisa cuando no hay coincidencias.
- "Atrás" vuelve al nivel anterior (nota → película → actor) y una ficha cerrada mientras carga no reaparece.
- El mensaje al actualizar dice cuántas fuentes fallaron.
- Comentarios: un solo hilo por nota, paginación y protección contra publicaciones repetidas; el borrador se guarda solo.
- Si el almacenamiento se llena, la app libera caché y sigue funcionando.
- Nuevo Ajustes › Diagnóstico con los últimos errores.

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
