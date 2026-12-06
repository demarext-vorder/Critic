import os
import asyncio, json, time
from playwright.async_api import async_playwright
import test_fase2_estabilidad as F
CS = [{'vid': f'csv{i:08d}', 'title': f'Crítica CriticSight {i}', 'link': f'https://www.youtube.com/watch?v=csv{i:08d}', 'date': int(time.time()*1000) - i*7200e3, 'src': 'CriticSight Oficial', 'srcId': 'yt-cs', 'summary': 'reseña', 'id': f'cs{i}'} for i in range(3)]
SC = [{'vid': f'scv{i:08d}', 'title': f'Video SensaCine {i}', 'link': f'https://www.youtube.com/watch?v=scv{i:08d}', 'date': int(time.time()*1000) - i*7200e3, 'src': 'SensaCine', 'srcId': 'yt-sc', 'summary': 'video', 'id': f'sc{i}'} for i in range(3)]
TR = [{'vid': f'vid{i:08d}', 'title': f'Tráiler {i} | Tráiler Oficial', 'ch': 'Warner Bros.' if i % 2 else 'Netflix', 'date': int(time.time()*1000) - i*3600e3, 'type': 'peli' if i % 3 else 'serie', 'desc': ''} for i in range(6)]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'))
        ctx = await b.new_context(viewport={'width': 412, 'height': 900}, device_scale_factor=2)
        await ctx.route('**/proxy*', F.proxy)
        await ctx.route(lambda u: not u.startswith('http://127.0.0.1') and 'i.ytimg.com' not in u, lambda r: r.abort())
        await ctx.route('https://i.ytimg.com/**', lambda r: r.fulfill(status=200, content_type='image/svg+xml', body='<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="#2a3b55"/><text x="240" y="190" font-size="40" fill="#fff" text-anchor="middle">VIDEO</text></svg>'))
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://127.0.0.1:8765/index.html')
        await pg.evaluate("tr => { localStorage.clear(); localStorage.setItem('critic.ytTr2', JSON.stringify(tr)); localStorage.setItem('critic.ytTrAt2', String(Date.now())); }", TR)
        await pg.evaluate("([cs, sc]) => { const n = String(Date.now()); localStorage.setItem('critic.cs', JSON.stringify(cs)); localStorage.setItem('critic.csAt', n); localStorage.setItem('critic.sc', JSON.stringify(sc)); localStorage.setItem('critic.scAt', n); }", [CS, SC])
        await pg.reload(); await pg.wait_for_timeout(3000)
        ok = lambda n, c, i='': print('✅' if c else '❌', n, i)
        ok('Sin fila de pestañas visible', await pg.evaluate("() => $('#tabs').hidden && !document.querySelector('.tabs')"))
        ok('Sin sección "Últimos tráilers"', 'ÚLTIMOS TRÁILERS' not in (await pg.evaluate("() => V.innerText")).upper())
        seq = await pg.evaluate("() => [...$('#newsBox').children].map(c => c.classList.contains('post-tr') ? ({tr:'T',cs:'C',sc:'S'})[[...c.classList].find(x => /^post-(tr|cs|sc)$/.test(x) && x !== 'post-tr') ? [...c.classList].find(x => /^post-(cs|sc)$/.test(x)).slice(5) : 'tr'] : 'N').join('')")
        ok('Feed: nota + video rotando tráiler → CriticSight → SensaCine', seq.startswith('NTNCNS'), seq)
        await pg.click('.post-cs .post-main'); await pg.wait_for_timeout(400)
        ok('Video de CriticSight abre el reproductor', await pg.evaluate("() => MP.state === 'full' && $('#mpInfo').textContent.includes('CriticSight')"))
        await pg.evaluate("() => mpClose()"); await pg.wait_for_timeout(400)
        await pg.click('.post-sc .post-main'); await pg.wait_for_timeout(400)
        ok('Video de SensaCine abre el reproductor', await pg.evaluate("() => MP.state === 'full' && $('#mpInfo').textContent.includes('SensaCine')"))
        await pg.evaluate("() => mpClose()"); await pg.wait_for_timeout(400)
        await pg.evaluate("() => document.querySelector('.post-tr').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(500)
        await pg.screenshot(path='ui_feed.png')
        await pg.evaluate('() => window.scrollTo(0,0)'); await pg.screenshot(path='ui_top.png')
        await pg.click('#btnMenu'); await pg.wait_for_timeout(300)
        await pg.screenshot(path='ui_menu.png')
        ok('Menú: Noticias, Cartelera y CriticSight', await pg.evaluate("() => !$('#tabs').hidden && [...$('#tabs').children].map(b=>b.dataset.tab).join() === 'noticias,cartelera,criticsight'"))
        await pg.screenshot(path='ui_menu.png')
        await pg.click('#tabs [data-tab=criticsight]'); await pg.wait_for_timeout(500)
        ok('Menú navega a CriticSight y se cierra', await pg.evaluate("() => S.tab === 'criticsight' && $('#tabs').hidden"))
        await pg.click('#btnMenu'); await pg.click('#tabs [data-tab=noticias]'); await pg.wait_for_timeout(600)
        await pg.click('.post-tr .post-main'); await pg.wait_for_timeout(500)
        ok('Tocar tráiler del feed abre el reproductor', await pg.evaluate("() => MP.state === 'full'"))
        await pg.evaluate("() => mpClose()"); await pg.wait_for_timeout(500)
        txt = (await pg.evaluate("() => V.innerText")).upper()
        ok('Sin "Para vos", sin "Últimas noticias" y sin filtros por medio', 'PARA VOS' not in txt and 'ÚLTIMAS NOTICIAS' not in txt and not await pg.evaluate("() => !!document.querySelector('[data-fnews]')"))
        await pg.click('#btnSearch'); await pg.wait_for_timeout(400)
        await pg.evaluate("() => history.back()"); await pg.wait_for_timeout(500)
        ok('Botón Buscar + Atrás cierra la búsqueda', await pg.evaluate("() => !sheet.classList.contains('open')"))
        await pg.click('#btnMenu'); await pg.mouse.click(200, 600); await pg.wait_for_timeout(200)
        ok('Tocar afuera cierra el menú', await pg.evaluate("() => $('#tabs').hidden"))
        ok('Sin errores JS', not errs, str(errs[:2]))
        await b.close()
if __name__ == "__main__": asyncio.run(main())
