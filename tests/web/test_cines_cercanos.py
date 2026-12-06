import asyncio, json, urllib.parse, os
from playwright.async_api import async_playwright
import test_cartelera as C
ELEMS = [
  {'type': 'node', 'lat': -34.8085, 'lon': -58.4008, 'tags': {'amenity': 'cinema', 'name': 'Cinema Adrogué', 'addr:street': 'Avenida Hipólito Yrigoyen', 'addr:housenumber': '13200'}},
  {'type': 'way', 'center': {'lat': -34.6640, 'lon': -58.3650}, 'tags': {'amenity': 'cinema', 'name': 'Cinemark Avellaneda', 'brand': 'Cinemark'}},
  {'type': 'node', 'lat': -34.7600, 'lon': -58.4000, 'tags': {'amenity': 'cinema', 'name': 'Cine Lomas', 'website': 'https://cinelomas.example.com/funciones'}},
  {'type': 'node', 'lat': -34.70, 'lon': -58.39, 'tags': {'amenity': 'cinema'}},   # sin nombre: se descarta
]
async def proxy(route):
    u = urllib.parse.parse_qs(urllib.parse.urlparse(route.request.url).query).get('u', [''])[0]
    if 'overpass' in u:
        return await route.fulfill(status=200, content_type='application/json', body=json.dumps({'elements': ELEMS}))
    return await C.proxy(route)
MOCK = r"""
(() => { window.__calls = [];
  window.CriticBridge = { onmessage: null, postMessage(raw) {
    const m = JSON.parse(raw); window.__calls.push([m.fn, m.args]);
    let v = true;
    if (m.fn === 'info') v = { versionCode: 99999, versionName: 'x', secure: true };
    if (m.fn === 'secret.get') v = { tmdb: 'k', omdb: '', gh: false };
    if (m.fn === 'location.get') v = { lat: -34.80, lon: -58.39 };
    setTimeout(() => this.onmessage({ data: JSON.stringify({ id: m.id, ok: true, v }) }), 5);
  } }; })();
"""
async def run(native):
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'))
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, device_scale_factor=2, geolocation={'latitude': -34.80, 'longitude': -58.39}, permissions=['geolocation'])
        await ctx.route('**/proxy*', proxy)
        async def block(r): await r.abort()
        await ctx.route(lambda u: not u.startswith('http://127.0.0.1'), block)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        popups = []; ctx.on('page', lambda np: popups.append(np.url))
        if native: await pg.add_init_script(MOCK)
        await pg.goto('http://127.0.0.1:8765/index.html')
        await pg.evaluate("() => { localStorage.clear(); localStorage.setItem('critic.cfg', JSON.stringify({ tmdbKey: 'k' })); }")
        await pg.reload(); await pg.wait_for_timeout(1500)
        tag = '[app]' if native else '[navegador]'
        ok = lambda n, c, i='': print('✅' if c else '❌', tag, n, i)
        await pg.evaluate("() => { S.tab = 'cartelera'; render(); }"); await pg.wait_for_timeout(800)
        ok('Sin fila de cadenas', await pg.evaluate("() => !document.querySelector('[data-chain]')"))
        await pg.click('.cart-card:nth-child(1) .cart-fn'); await pg.wait_for_timeout(1200)
        names = await pg.evaluate("() => [...document.querySelectorAll('.st-cine b')].map(b => b.textContent)")
        ok('Cines ordenados por cercanía', names[:1] == ['Cinema Adrogué'] and len(names) == 3, str(names))
        kms = await pg.evaluate("() => [...document.querySelectorAll('.st-km')].map(k => k.textContent)")
        ok('Muestra distancia', all(('km' in k or ' m' in k) for k in kms), str(kms))
        await pg.screenshot(path=f'cercanos_{"app" if native else "web"}.png')
        await pg.click('.st-cine:nth-child(1)'); await pg.wait_for_timeout(600)
        if native:
            call = await pg.evaluate("() => window.__calls.filter(c => c[0] === 'openInApp').map(c => c[1].url)")
            ok('Abre funciones de Cinema Adrogué dentro de la app', call == ['https://www.cinemaadrogue.com/'], str(call))
            await pg.click('.st-cine:nth-child(2)'); await pg.wait_for_timeout(300)
            call = await pg.evaluate("() => window.__calls.filter(c => c[0] === 'openInApp').map(c => c[1].url)")
            ok('Usa el sitio propio del cine si OpenStreetMap lo tiene', call[-1] == 'https://cinelomas.example.com/funciones', str(call[-1:]))
        await pg.evaluate("() => history.back()"); await pg.wait_for_timeout(500)
        ok('Atrás vuelve a la Cartelera', await pg.evaluate("() => !sheet.classList.contains('open') && S.tab === 'cartelera'"))
        ok('Sin errores JS', not errs, str(errs[:2]))
        await b.close()
for n in (True, False): asyncio.run(run(n))
