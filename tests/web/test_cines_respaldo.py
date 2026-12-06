import asyncio, json, urllib.parse, os
from playwright.async_api import async_playwright
import test_cartelera as C
XML = """<?xml version="1.0" encoding="UTF-8"?><osm version="0.6">
<node id="1" lat="-34.8085" lon="-58.4008"><tag k="amenity" v="cinema"/><tag k="name" v="Cinema Adrogué"/></node>
<way id="2"><center lat="-34.6640" lon="-58.3650"/><tag k="amenity" v="cinema"/><tag k="name" v="Cinemark Avellaneda"/><tag k="brand" v="Cinemark"/></way>
</osm>"""
ERRPAGE = """<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html><body><p><strong>Error</strong>: runtime error: too many requests</p></body></html>"""
BUNDLE = {'cines': [{'n': 'Cinema Adrogué', 'lat': -34.80846, 'lon': -58.40084, 'a': 'Avenida Hipólito Yrigoyen 13200'},
                    {'n': 'Cinépolis Avellaneda', 'b': 'Cinépolis', 'lat': -34.6744, 'lon': -58.3672},
                    {'n': 'Cinemacenter Bahía Blanca', 'lat': -38.70, 'lon': -62.27}]}
async def run(mode):
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'))
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, geolocation={'latitude': -34.80, 'longitude': -58.39}, permissions=['geolocation'])
        hits = []
        async def proxy(route):
            u = urllib.parse.parse_qs(urllib.parse.urlparse(route.request.url).query).get('u', [''])[0]
            if 'overpass' in u:
                host = urllib.parse.urlparse(u).hostname; hits.append(host)
                if mode == 'caidos': return await route.fulfill(status=200, content_type='text/html', body=ERRPAGE)
                if host == 'overpass-api.de': return await route.fulfill(status=429, body='too many')
                return await route.fulfill(status=200, content_type='application/osm3s+xml', body=XML)
            return await C.proxy(route)
        await ctx.route('**/proxy*', proxy)
        if mode == 'incluida':
            await ctx.route('**/cines.json', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(BUNDLE)))
        async def block(r): await r.abort()
        await ctx.route(lambda u: not u.startswith('http://127.0.0.1'), block)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://127.0.0.1:8765/index.html')
        await pg.evaluate("() => { localStorage.clear(); localStorage.setItem('critic.cfg', JSON.stringify({ tmdbKey: 'k' })); }")
        await pg.reload(); await pg.wait_for_timeout(1200)
        await pg.evaluate("() => { S.tab = 'cartelera'; render(); }"); await pg.wait_for_timeout(700)
        await pg.click('.cart-card:nth-child(1) .cart-fn'); await pg.wait_for_timeout(1500)
        names = await pg.evaluate("() => [...document.querySelectorAll('.st-cine b')].map(b => b.textContent)")
        txt = await pg.evaluate("() => $('#stList').textContent")
        ok = lambda n, c, i='': print('✅' if c else '❌', f'[{mode}]', n, i)
        if mode == 'incluida':
            ok('Usa la lista incluida, sin consultar servidores', names[:2] == ['Cinema Adrogué', 'Cinépolis Avellaneda'] and not hits, f'{names} consultas={hits}')
            ok('Cines lejanos quedan al final', names[-1] == 'Cinemacenter Bahía Blanca', str(names))
        elif mode == 'respaldo':
            ok('Servidor principal caído → respaldo en XML funciona', names == ['Cinema Adrogué', 'Cinemark Avellaneda'], f'{names} consultas={hits}')
        else:
            ok('Todos caídos → mensaje claro, sin error técnico', 'no respondieron' in txt and 'JSON' not in txt and len(hits) == 3, txt[:90])
            ok('Botón Reintentar disponible', await pg.evaluate("() => !!$('#stList [data-retry]')"))
        ok('Sin errores JS', not errs, str(errs[:2]))
        await b.close()
for m in ('incluida', 'respaldo', 'caidos'): asyncio.run(run(m))
