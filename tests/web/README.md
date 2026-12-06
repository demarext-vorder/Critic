# Pruebas de la interfaz (Chrome headless)

Simulan el proxy de Android y, cuando hace falta, el puente nativo. Se ejecutan sin teléfono.

```bash
pip install playwright && python -m playwright install chromium   # o CHROME=/ruta/a/chrome
python tests/web/server.py app/src/main/assets &                 # sirve los assets en :8765
python tests/web/test_fase1_seguridad.py      # migración de credenciales, CSP, saneado de feeds
python tests/web/test_fase1_actualizador.py   # flujo del actualizador del lado JS
python tests/web/test_fase2_estabilidad.py    # 26 escenarios de estabilidad
python tests/web/test_feed_y_menu.py          # menú de secciones y tráilers en el feed
python tests/web/test_cartelera.py             # cartelera y tráiler latino
python tests/web/test_cines_cercanos.py        # cines cercanos por ubicación y funciones dentro de la app
```

No reemplazan la prueba en un teléfono real (puente nativo, Keystore, instalador de Android).
