import asyncio, json, urllib.parse, os
from playwright.async_api import async_playwright
MOVIES = [{'id': 101, 'title': 'La Odisea', 'poster_path': None, 'vote_average': 8.1, 'release_date': '2026-07-16'},
          {'id': 102, 'title': 'Toy Story 5', 'poster_path': None, 'vote_average': 7.4, 'release_date': '2026-06-17'}]
VIDS = {('101', 'es-MX'): [{'site': 'YouTube', 'type': 'Trailer', 'official': True, 'key': 'LATINO00001', 'name': 'Tráiler oficial doblado'}],
        ('102', 'en-US'): [{'site': 'YouTube', 'type': 'Trailer', 'official': True, 'key': 'ORIGINAL001', 'name': 'Official Trailer'}]}
async def proxy(route):
    u = urllib.parse.parse_qs(urllib.parse.urlparse(route.request.url).query).get('u', [''])[0]
    pu = urllib.parse.urlparse(u); q = urllib.parse.parse_qs(pu.query)
    J = lambda o: route.fulfill(status=200, content_type='application/json', body=json.dumps(o))
    if 'themoviedb' in u:
        if pu.path.endswith('/movie/now_playing'): return await J({'results': MOVIES})
        if pu.path.endswith('/videos'):
            mid = pu.path.split('/')[-2]; return await J({'results': VIDS.get((mid, q.get('language', [''])[0]), [])})
        return await J({'results': []})
    return await route.fulfill(status=502, body='x')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'))
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, device_scale_factor=2)
        await ctx.route('**/proxy*', proxy)
        opened = []
        async def block(r):
            opened.append(r.request.url); await r.abort()
        await ctx.route(lambda u: not u.startswith('http://127.0.0.1'), block)
        pg = await ctx.new_page(); errs = []; toasts = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.expose_function('pyToast', lambda m: toasts.append(m))
        await pg.add_init_script("""new MutationObserver(() => { const t = document.getElementById('toast'); if (t && t.classList.contains('on')) window.pyToast(t.textContent); }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });""")
        await pg.goto('http://127.0.0.1:8765/index.html')
        await pg.evaluate("() => { localStorage.clear(); localStorage.setItem('critic.cfg', JSON.stringify({ tmdbKey: 'k' })); }")
        await pg.reload(); await pg.wait_for_timeout(1500)
        ok = lambda n, c, i='': print('✅' if c else '❌', n, i)
        await pg.click('#btnSettings'); await pg.wait_for_timeout(400)
        ok('Ajustes sin campos de TMDB ni OMDb', await pg.evaluate("() => !$('#kT') && !$('#kO') && !/TMDB|OMDb/.test(sb.textContent.split('Diagnóstico')[0].replace('Datos: TMDB',''))"))
        await pg.evaluate("() => history.back()"); await pg.wait_for_timeout(400)
        await pg.click('#btnMenu'); await pg.click('#tabs [data-tab=cartelera]'); await pg.wait_for_timeout(800)
        ok('Cartelera lista las películas', await pg.evaluate("() => document.querySelectorAll('.cart-card').length") == 2)
        ok('Cadena por defecto: Cinemark', 'Cinemark' in await pg.evaluate("() => $('.cart-fn').textContent"))
        await pg.screenshot(path='cartelera.png')
        await pg.click('[data-chain=adrogue]'); await pg.wait_for_timeout(600)
        ok('Cambiar a Cinema Adrogué actualiza botones y se recuerda', await pg.evaluate("() => $('.cart-fn').textContent.includes('Adrogué') && LS.get('chain') === 'adrogue'"))
        await pg.click('.cart-card:nth-child(1) .cart-tr'); await pg.wait_for_timeout(700)
        ok('Tráiler en español latino abre el reproductor', await pg.evaluate("() => MP.state === 'full' && $('#trFrame').src.includes('LATINO00001') && $('.mp-head').textContent.includes('Español latino')"))
        await pg.evaluate("() => mpClose()"); await pg.wait_for_timeout(400)
        toasts.clear()
        await pg.click('.cart-card:nth-child(2) .cart-tr'); await pg.wait_for_timeout(700)
        ok('Sin versión latina: usa el original y avisa', await pg.evaluate("() => $('#trFrame').src.includes('ORIGINAL001')") and any('idioma original' in t for t in toasts), str(toasts[-1:]))
        await pg.evaluate("() => mpClose()"); await pg.wait_for_timeout(400)
        opened.clear(); toasts.clear()
        await pg.click('.cart-card:nth-child(1) .cart-fn', no_wait_after=True); await pg.wait_for_timeout(800)
        ok('Funciones abre el sitio de Cinema Adrogué', any('cinemaadrogue.com' in u for u in opened), str(opened[:1]))
        ok('…y avisa qué película buscar', any('La Odisea' in t for t in toasts), str(toasts[-1:]))
        await pg.evaluate("() => { localStorage.setItem('critic.cfg', JSON.stringify({})); }"); await pg.reload(); await pg.wait_for_timeout(1200)
        await pg.evaluate("() => { S.tab = 'cartelera'; render(); }"); await pg.wait_for_timeout(400)
        ok('Sin clave de TMDB: mensaje claro, no carga infinita', 'Cartelera no disponible' in await pg.evaluate("() => V.textContent"))
        ok('Sin errores JS', not errs, str(errs[:2]))
        await b.close()
asyncio.run(main())
