import os
import asyncio, json, time, urllib.parse
from playwright.async_api import async_playwright

NOW = time.strftime('%a, %d %b %Y %H:%M:%S GMT', time.gmtime(time.time() - 3600))
def rss(items):
    x = ''.join(f"<item><title>{t}</title><link>{l}</link><pubDate>{NOW}</pubDate><description>{d}</description></item>" for t, l, d in items)
    return f'<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>{x}</channel></rss>'
LONG = 'Christopher Nolan confirma el rodaje de su nueva película en Islandia'
VARIETY = rss([
  ('Exclusive: Zendaya to star in new thriller', 'https://variety.com/a?utm_source=rss', 'x'),
  ('Exclusive: Zendaya to star in new thriller', 'https://www.variety.com/a', 'duplicado por enlace'),
  ('Pedro Pascal in talks to join Marvel sequel', 'https://variety.com/b', 'x'),
  ('Box office: Dune leads the weekend', 'https://variety.com/c', 'x'),
])
SENSACINE = rss([(LONG, 'https://sensacine.com/n1', 'x')])
ESPINOF = rss([(LONG, 'https://espinof.com/otra', 'mismo título, otro medio')])
DEADLINE = rss([('Deadline only story about a film', 'https://deadline.com/d1', 'x')])
state = {'deadline_ok': True, 'all_fail': False}
CMTS = lambda n, off: [{'user': {'login': f'u{off+i}', 'avatar_url': 'https://avatars.githubusercontent.com/u/1?v=4'}, 'created_at': '2026-12-05T10:00:00Z', 'body': f'c{off+i}'} for i in range(n)]

async def proxy(route):
    u = urllib.parse.parse_qs(urllib.parse.urlparse(route.request.url).query).get('u', [''])[0]
    J = lambda o, d=0: (asyncio.sleep(d), o)
    async def js(o, delay=0):
        await asyncio.sleep(delay); await route.fulfill(status=200, content_type='application/json', body=json.dumps(o))
    if state['all_fail']: return await route.fulfill(status=502, body='x')
    if 'variety.com/v/film/feed' in u: return await route.fulfill(status=200, content_type='application/xml', body=VARIETY)
    if 'sensacine' in u: return await route.fulfill(status=200, content_type='application/xml', body=SENSACINE)
    if 'espinof' in u: return await route.fulfill(status=200, content_type='application/xml', body=ESPINOF)
    if 'deadline' in u:
        return await (route.fulfill(status=200, content_type='application/xml', body=DEADLINE) if state['deadline_ok'] else route.fulfill(status=502, body='x'))
    if 'translate.googleapis' in u:
        q = urllib.parse.parse_qs(urllib.parse.urlparse(u).query)['q'][0]
        return await js([[['TRAD: ' + q, q]]])
    if 'api.themoviedb.org' in u:
        path = urllib.parse.urlparse(u).path
        q = urllib.parse.parse_qs(urllib.parse.urlparse(u).query)
        if path.endswith('/movie/now_playing'): return await js({'results': [{'id': 1, 'title': 'Lenta', 'poster_path': None, 'backdrop_path': None, 'release_date': '2026-12-01'}]}, 1.5)
        if path.endswith('/discover/movie'): return await js({'results': [{'id': 2, 'title': 'Streaming', 'poster_path': None, 'release_date': '2026-11-01'}]})
        if path.endswith('/watch/providers/movie'): return await js({'results': []})
        if path.endswith('/search/multi'):
            qq = q.get('query', [''])[0]
            if qq == 'aaa': return await js({'results': [{'media_type': 'movie', 'id': 10, 'title': 'RESULTADO_VIEJO', 'release_date': '2020'}]}, 1.5)
            if qq == 'bbb': return await js({'results': [{'media_type': 'movie', 'id': 11, 'title': 'RESULTADO_NUEVO', 'release_date': '2021'}]}, 0.1)
            return await js({'results': []})
        if path.endswith('/movie/123'): return await js({'id': 123, 'title': 'Ficha 123', 'original_title': 'Ficha 123', 'overview': 'ok', 'genres': []}, 1.5)
        return await js({'results': []})
    return await route.fulfill(status=502, body='x')

async def github(route):
    url = route.request.url
    if '/search/issues' in url:
        return await route.fulfill(status=200, content_type='application/json', body=json.dumps({'items': [{'number': 9, 'title': 'Critic · ' + state.get('nid', '')}, {'number': 5, 'title': 'Critic · ' + state.get('nid', '')}]}))
    if '/issues/5/comments' in url:
        page = int(urllib.parse.parse_qs(urllib.parse.urlparse(url).query).get('page', ['1'])[0])
        return await route.fulfill(status=200, content_type='application/json', body=json.dumps(CMTS(100, 0) if page == 1 else CMTS(30, 100) if page == 2 else []))
    return await route.fulfill(status=404, body='{}')

R = []
def check(name, ok, info=''):
    R.append((name, bool(ok), info)); print(('✅' if ok else '❌'), name, info)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'))
        ctx = await b.new_context(viewport={'width': 400, 'height': 860})
        await ctx.route('**/proxy*', proxy)
        await ctx.route('https://api.github.com/**', github)
        await ctx.route(lambda u: not u.startswith('http://127.0.0.1') and 'api.github.com' not in u, lambda r: r.abort())
        pg = await ctx.new_page(); errs = []; toasts = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.expose_function('pyToast', lambda m: toasts.append(m))
        await pg.add_init_script("""new MutationObserver(() => { const t = document.getElementById('toast'); if (t && t.classList.contains('on')) window.pyToast(t.textContent); }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });""")
        base = 'http://127.0.0.1:8765/index.html'

        # 1. Todas las fuentes caídas en el primer inicio → error con Reintentar (no carga infinita)
        state['all_fail'] = True
        await pg.goto(base); await pg.evaluate("localStorage.clear()"); await pg.reload(); await pg.wait_for_timeout(2500)
        box = await pg.evaluate("() => $('#newsBox').innerHTML")
        check('Sin fuentes: muestra error con Reintentar (no esqueleto infinito)', 'data-retry' in box and 'sk' not in box)
        state['all_fail'] = False
        await pg.click('#newsBox [data-retry]'); await pg.wait_for_timeout(2500)
        check('Reintentar carga las notas', await pg.evaluate("() => S.news.length") > 0)

        # 2. Duplicados y clasificación de rumores
        titles = await pg.evaluate("() => S.news.map(n => n.title)")
        check('Duplicado por enlace con utm/www se descarta', titles.count('Exclusive: Zendaya to star in new thriller') == 1)
        check('Duplicado por título igual entre medios se descarta', titles.count(LONG) == 1)
        rum = await pg.evaluate("() => S.news.filter(n => classify(n).rumor).map(n => n.title)")
        check('"Exclusive:" no se marca como rumor', 'Exclusive: Zendaya to star in new thriller' not in rum, str(rum))
        check('"in talks to join" sí es rumor', 'Pedro Pascal in talks to join Marvel sequel' in rum)

        # 3. Fuente caída conserva sus notas + toast honesto
        state['deadline_ok'] = False; toasts.clear()
        await pg.evaluate("() => refresh(true)"); await pg.wait_for_timeout(2500)
        check('Fuente caída: sus notas anteriores se conservan', await pg.evaluate("() => S.news.some(n => n.srcId === 'deadline')"))
        check('Refresco con fallas parciales no dice solo "Actualizado"', any('sin respuesta' in t for t in toasts), str(toasts[-2:]))
        state['all_fail'] = True; toasts.clear()
        await pg.evaluate("() => refresh(true)"); await pg.wait_for_timeout(2500)
        check('Refresco con todas las fuentes caídas avisa que no se pudo', any('No se pudo actualizar' in t or 'Sin conexión' in t for t in toasts), str(toasts[-1:]))
        check('…y no borra las notas guardadas', await pg.evaluate("() => S.news.length") > 0)
        state['all_fail'] = False; state['deadline_ok'] = True

        # 4. Traducción desactivada → títulos originales
        await pg.evaluate("() => { const n = S.news.find(x => x.lang === 'en'); n.tTitle = 'TITULO TRADUCIDO'; CFG.translate = false; render(); }"); await pg.wait_for_timeout(400)
        html = await pg.evaluate("() => V.innerHTML")
        check('Traducción desactivada: no muestra textos traducidos guardados', 'TITULO TRADUCIDO' not in html)
        await pg.evaluate("() => { CFG.translate = true; }")

        # 5. Carrera al cambiar de pestaña (cartelera lenta → plataformas)
        await pg.evaluate("() => { CFG.tmdbKey = 'k'; S.tmdb = {}; }")
        await pg.click('#btnMenu'); await pg.click(f'#tabs [data-tab=cines]'); await pg.wait_for_timeout(150); await pg.click('#btnMenu'); await pg.click(f'#tabs [data-tab=plataformas]'); await pg.wait_for_timeout(2500)
        v = await pg.evaluate("() => ({ tab: S.tab, taq: V.innerHTML.includes('Taquilla y estrenos'), lenta: V.innerHTML.includes('Lenta'), pg: !!$('#pg') })")
        check('Cambio rápido de pestaña: la carga vieja no escribe en la nueva', v['tab'] == 'plataformas' and not v['taq'] and not v['lenta'] and v['pg'], str(v))

        # 6. Búsquedas superpuestas y búsqueda vacía
        await pg.evaluate("() => openSearch()"); await pg.wait_for_timeout(400)
        await pg.fill('#sq', 'aaa'); await pg.wait_for_timeout(500); await pg.fill('#sq', 'bbb'); await pg.wait_for_timeout(2500)
        sr = await pg.evaluate("() => $('#sr').textContent")
        check('Búsqueda vieja no pisa a la nueva', 'RESULTADO_NUEVO' in sr and 'RESULTADO_VIEJO' not in sr, sr[:60])
        await pg.fill('#sq', 'zzz'); await pg.wait_for_timeout(900)
        check('Búsqueda sin resultados muestra "Sin resultados"', 'Sin resultados' in await pg.evaluate("() => $('#sr').textContent"))
        await pg.evaluate("() => history.back()"); await pg.wait_for_timeout(500)
        check('Atrás cierra la búsqueda', not await pg.evaluate("() => sheet.classList.contains('open')"))

        # 7. Navegación atrás por niveles: nota → ficha → atrás vuelve a la nota
        await pg.click('#btnMenu'); await pg.click(f'#tabs [data-tab=noticias]'); await pg.wait_for_timeout(500)
        nid = await pg.evaluate("() => S.news[0].id"); state['nid'] = nid
        await pg.evaluate("id => openNews(id)", nid); await pg.wait_for_timeout(1200)
        check('Comentarios: carga todas las páginas (130)', await pg.evaluate("() => document.querySelectorAll('#cmtList .cmt').length") == 130)
        check('Comentarios: usa siempre el hilo más antiguo si hay duplicados', await pg.evaluate("() => LS.get('issues', {})[S.news[0].id]") == 5)
        await pg.evaluate("() => openMovie(123)"); await pg.wait_for_timeout(2200)
        check('Ficha abierta encima de la nota', 'Ficha 123' in await pg.evaluate("() => sb.textContent"))
        await pg.evaluate("() => history.back()"); await pg.wait_for_timeout(600)
        st = await pg.evaluate("() => ({ open: sheet.classList.contains('open'), art: !!sb.querySelector('.article') })")
        check('Atrás desde la ficha vuelve a la nota', st['open'] and st['art'], str(st))
        await pg.evaluate("() => history.back()"); await pg.wait_for_timeout(600)
        check('Atrás otra vez cierra la hoja', not await pg.evaluate("() => sheet.classList.contains('open')"))

        # 8. Cerrar la ficha mientras carga → no reaparece
        await pg.evaluate("() => { S.tmdb = {}; openMovie(123); }"); await pg.wait_for_timeout(300)
        await pg.evaluate("() => history.back()"); await pg.wait_for_timeout(2200)
        check('Cerrar ficha durante la carga: no se vuelve a abrir sola', not await pg.evaluate("() => sheet.classList.contains('open')"))

        # 9. Cerrar el reproductor no cierra la nota de abajo
        await pg.evaluate("id => openNews(id)", nid); await pg.wait_for_timeout(500)
        await pg.evaluate("() => { S.ytTr = [{ vid: 'abcdefghijk', title: 'T', ch: 'C', date: Date.now(), type: 'peli', desc: '' }]; openTrailer('abcdefghijk'); }"); await pg.wait_for_timeout(400)
        await pg.evaluate("() => mpClose()"); await pg.wait_for_timeout(700)
        check('Cerrar el reproductor deja la nota abierta', await pg.evaluate("() => sheet.classList.contains('open') && !!sb.querySelector('.article')"))
        await pg.evaluate("() => history.back()"); await pg.wait_for_timeout(500)

        # 10. Almacenamiento lleno → libera cachés y guarda
        res = await pg.evaluate("""() => {
          localStorage.setItem('critic.tr', 'x'.repeat(1024 * 1024));          // caché grande que se puede liberar
          const junk = 'j'.repeat(64 * 1024); let i = 0;
          try { for (; i < 400; i++) localStorage.setItem('critic.junk' + i, junk); } catch {}   // llena el almacenamiento
          const t0 = Date.now();
          const ok = LS.set('likes', { big: 'y'.repeat(600 * 1024) });
          const r = { ok, trBorrado: localStorage.getItem('critic.tr') === null, diag: DIAG.list.at(-1).area === 'almacenamiento' && DIAG.list.at(-1).at >= t0 };
          for (let k = 0; k < i; k++) localStorage.removeItem('critic.junk' + k); LS.set('likes', {});
          return r;
        }""")
        check('Almacenamiento lleno: libera caché y guarda', res['ok'], str(res))
        check('Almacenamiento lleno: queda registrado en Diagnóstico', res['diag'])

        # 11. Ajustes muestran Diagnóstico
        await pg.evaluate("() => openSettings()"); await pg.wait_for_timeout(400)
        check('Ajustes › Diagnóstico lista los errores', await pg.evaluate("() => /Diagnóstico \\(\\d+\\)/.test($('.diag summary').textContent) && DIAG.list.length > 0"))
        await pg.evaluate("() => history.back()"); await pg.wait_for_timeout(300)

        # 12. Recorrido completo sin errores
        for t in ['cines', 'plataformas', 'trailers', 'rumores', 'criticas', 'criticsight', 'noticias']:
            await pg.click('#btnMenu'); await pg.click(f'#tabs [data-tab={t}]'); await pg.wait_for_timeout(250)
        await pg.wait_for_timeout(2000)
        check('Sin errores de JavaScript en toda la prueba', not errs, str(errs[:3]))
        await b.close()
    print(f"\n{sum(1 for r in R if r[1])}/{len(R)} pruebas OK")
if __name__ == "__main__": asyncio.run(main())
