# Critic 2.0 — Fase 2: Stability Update

Rama: `develop/critic-2.0`. Archivos modificados: `app.js`, `app.css`. Pruebas nuevas en `tests/web/`.

## Problemas confirmados (reproducidos en `main` antes de corregir)

Los reproduje con `tests/web/test_fase2_estabilidad.py` y un script de comparación contra `main`:

| Problema | En `main` | Ahora |
|---|---|---|
| Sin fuentes disponibles, la pantalla queda cargando para siempre | Reproducido | Error con botón **Reintentar** |
| "Exclusive:" / "exclusiva" marcado como rumor | Reproducido | No es rumor (sí "in talks", "filtración", "negociaciones"…) |
| Misma nota con `utm_*` o `www` aparece dos veces | Reproducido | Se detecta por enlace canónico y por título igual |
| Si un medio falla, sus notas desaparecen hasta que vuelve | Reproducido | Se conservan sus notas de los últimos 3 días |
| Con traducción desactivada se siguen viendo textos traducidos | Reproducido | Se muestra el original y la etiqueta "EN" |
| Cambiar rápido de pestaña con TMDB lento | Reproducido: errores no controlados | Cada render tiene número; la carga vieja se descarta |
| Una búsqueda vieja y lenta pisa a la nueva | Reproducido | Solo muestra la búsqueda más reciente |
| Búsqueda sin resultados deja la pantalla vacía | Reproducido | "Sin resultados para …" |
| Atrás desde una ficha abierta desde una nota cierra todo | Reproducido | Vuelve a la nota (navegación por niveles) |
| Cerrar una ficha mientras carga: se vuelve a abrir sola | Reproducido | El resultado tardío se descarta |
| "Actualizado" aunque fallen fuentes | Por lectura de código | Mensaje real: "Actualizado · 2 de 10 fuentes sin respuesta" o "No se pudo actualizar" |
| Cerrar el reproductor a pantalla completa cerraba también la nota de abajo | Por lectura de código | Corregido |
| Hilos de comentarios duplicados si se publica dos veces o hay dos hilos | Por lectura de código | Bloqueo por nota; siempre se usa el hilo más antiguo |
| Comentarios cortados en 100 | Por lectura de código | Paginación hasta 1 000 |
| Publicación repetida por doble toque | Por lectura de código | Se ignora el mismo texto en la misma nota durante 1 minuto |
| Fetch directo a TMDB sin tiempo máximo | Por lectura de código | 20 s |
| Almacenamiento lleno: se perdía en silencio | Por lectura de código | Libera cachés (traducciones, tráilers, videos, notas) y reintenta; queda registrado |
| Fallos silenciosos | Por lectura de código | **Ajustes › Diagnóstico**: últimos 40 errores, sin claves ni tokens |

## Otros cambios

- **Conexión**: aviso al perderla; al volver, la app se actualiza sola.
- **Borrador de comentario**: se guarda mientras escribís, no solo antes del login.
- **Estado de fuentes en Ajustes**: muestra la última vez que cada medio respondió bien.
- **Rotación**: el carrusel de destacadas vuelve a encajar en la diapositiva actual.
- **Un solo refresco a la vez**: tocar Actualizar varias veces ya no dispara cargas superpuestas.
- **Compatibilidad**: los identificadores de las notas no cambian (siguen siendo el hash del enlace original), así que los Me gusta y los hilos de comentarios existentes se mantienen.

## Pruebas

| Prueba | Tipo | Resultado |
|---|---|---|
| `test_fase2_estabilidad.py` (26 escenarios) | Real, Chrome headless con fuentes y TMDB simulados | ✅ 26/26 en dos corridas seguidas |
| Comparación contra `main` (11 escenarios) | Real | 11 problemas reproducidos en `main` |
| Regresión de la Fase 1 (seguridad y actualizador) | Real | ✅ sin cambios |
| Compilación del APK | GitHub Actions | Ver el run de este commit |
| Rotación y pantalla completa en el teléfono, pérdida real de conexión | **Pendiente**: requiere dispositivo | ⏳ |

## Pendientes

- La clasificación de rumores sigue basada en palabras clave. El sistema por categorías con nivel de certeza llega en la Fase 6 (Critic Radar).
- Los duplicados se detectan por enlace y por título idéntico. La similitud entre medios en distintos idiomas llega en la Fase 4.
- Al refrescar se redibuja la pestaña completa: se optimiza en la Fase 3.

## Reversión

`git revert <commit de la Fase 2>`. No hay migraciones de datos: las claves nuevas de `localStorage` (`diag`, `lastPost`) se ignoran en versiones anteriores.
