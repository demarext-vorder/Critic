# Critic 🎬

App Android de noticias de cine en español latino, con estilo oscuro y mucha imagen.

**Secciones:** Noticias · Estrenos en cine · Plataformas · Tráilers (oficiales, subtitulados/doblados para Latinoamérica) · Rumores · Críticas · CriticSight.

**Fuentes:** SensaCine, Espinof, Micropsia (Diego Lerer), Variety, Deadline, The Hollywood Reporter, IndieWire, Collider, RogerEbert.com, TMDB (cartelera, tráilers oficiales, fichas y filmografías), JustWatch (dónde ver, vía TMDB), IMDb (enlaces y puntaje con OMDb opcional) y el canal de YouTube CriticSight Oficial. Lo que está en inglés se traduce automáticamente al español.

## Compilar
Cada push a `main` compila el APK con GitHub Actions y lo publica en **Releases** (`Critic.apk`).

## Claves
- **TMDB** (gratis, necesaria para cartelera, plataformas, tráilers y fichas): https://www.themoviedb.org/settings/api
- **OMDb** (opcional, puntaje IMDb): https://www.omdbapi.com/apikey.aspx

Se cargan desde **Ajustes** dentro de la app, o como secretos del repo `TMDB_KEY` / `OMDB_KEY`.

_Critic usa la API de TMDB pero no está avalada ni certificada por TMDB._
