#!/usr/bin/env python3
"""Genera app/src/main/assets/cines.json con los cines de Argentina desde OpenStreetMap (Overpass).
Se ejecuta en GitHub Actions antes de compilar. Si ningún servidor responde, deja el archivo como estaba.
Datos © colaboradores de OpenStreetMap (ODbL)."""
import json, sys, time, urllib.parse, urllib.request

OUT = sys.argv[1] if len(sys.argv) > 1 else 'app/src/main/assets/cines.json'
MIRRORS = ['https://overpass-api.de/api/interpreter',
           'https://overpass.private.coffee/api/interpreter',
           'https://overpass.kumi.systems/api/interpreter']
QUERY = ('[out:json][timeout:55];area["ISO3166-1"="AR"][admin_level=2]->.ar;'
         '(node["amenity"="cinema"](area.ar);way["amenity"="cinema"](area.ar);relation["amenity"="cinema"](area.ar););'
         'out center tags;')
UA = 'CriticApp/1.0 (+https://github.com/demarext-vorder/Critic)'

def fetch():
    body = urllib.parse.urlencode({'data': QUERY}).encode()
    for attempt in range(1):        # una sola vuelta: si fallan, queda la lista del repo
        for url in MIRRORS:
            try:
                req = urllib.request.Request(url, data=body, headers={'User-Agent': UA, 'Accept': 'application/json'})
                with urllib.request.urlopen(req, timeout=60) as r:
                    data = json.loads(r.read().decode('utf-8'))
                els = data.get('elements') or []
                if els:
                    print(f'OK {url}: {len(els)} elementos')
                    return els
                print(f'{url}: respuesta vacía')
            except Exception as e:
                print(f'{url}: {type(e).__name__}: {str(e)[:120]}')
    return None

def compact(els):
    out, seen = [], set()
    for e in els:
        t = e.get('tags') or {}
        lat = e.get('lat', (e.get('center') or {}).get('lat'))
        lon = e.get('lon', (e.get('center') or {}).get('lon'))
        name = (t.get('name') or t.get('brand') or '').strip()
        if not name or lat is None or lon is None:
            continue
        # Cines cerrados o en desuso marcados en el mapa
        if 'cerrad' in name.lower() or 'closed' in name.lower() or t.get('disused') == 'yes' or any(k.startswith(('disused:', 'abandoned:')) for k in t):
            continue
        key = (name.lower(), round(lat, 3), round(lon, 3))
        if key in seen:
            continue
        seen.add(key)
        street = t.get('addr:street', '')
        addr = ', '.join(x for x in [street + (' ' + t['addr:housenumber'] if street and t.get('addr:housenumber') else ''), t.get('addr:city', '')] if x)
        web = t.get('website') or t.get('contact:website') or ''
        item = {'n': name, 'lat': round(lat, 5), 'lon': round(lon, 5)}
        brand = t.get('brand') or t.get('operator') or ''
        if brand: item['b'] = brand
        if addr: item['a'] = addr
        if web.startswith('http'): item['w'] = web
        out.append(item)
    out.sort(key=lambda x: x['n'].lower())
    return out

els = fetch()
if not els:
    print('Sin datos nuevos: se conserva el archivo anterior (si existe).')
    sys.exit(0)
cines = compact(els)
with open(OUT, 'w', encoding='utf-8') as f:
    json.dump({'source': '© colaboradores de OpenStreetMap (ODbL)', 'at': int(time.time()), 'cines': cines}, f, ensure_ascii=False, separators=(',', ':'))
print(f'{len(cines)} cines guardados en {OUT}')
