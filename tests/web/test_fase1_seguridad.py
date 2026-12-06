import os
import asyncio, json
from playwright.async_api import async_playwright
MOCK = r"""
(() => {
  const store = {}; window.__calls = [];
  window.CriticBridge = {
    onmessage: null,
    postMessage(raw) {
      const m = JSON.parse(raw); window.__calls.push(m.fn + (m.fn==='secret.set' ? ':' + m.args.k : ''));
      let v = true;
      if (m.fn === 'info') v = { versionCode: 99999, versionName: '1.0.99999', secure: true };
      if (m.fn === 'secret.get') v = { tmdb: store.tmdb || '', omdb: store.omdb || '', gh: !!store.gh };
      if (m.fn === 'secret.set') { store[m.args.k] = m.args.v; }
      if (m.fn === 'canInstall') v = true;
      setTimeout(() => this.onmessage && this.onmessage({ data: JSON.stringify({ id: m.id, ok: true, v }) }), 5);
    }
  };
  window.__store = store;
})();
"""
async def run(native):
    out = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-proxy-server'])
        ctx = await b.new_context(viewport={'width':400,'height':860})
        await ctx.route(lambda u: not u.startswith('http://127.0.0.1'), lambda r: r.abort())
        pg = await ctx.new_page()
        errs, csp, dialogs = [], [], []
        pg.on('console', lambda m: (errs.append(m.text) if m.type=='error' else None))
        pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
        pg.on('dialog', lambda d: (dialogs.append(d.message), asyncio.ensure_future(d.dismiss())))
        # estado previo de una versión vieja: claves y token en localStorage
        await pg.goto('http://127.0.0.1:8765/index.html')
        await pg.evaluate("""() => { localStorage.clear();
          localStorage.setItem('critic.cfg', JSON.stringify({tmdbKey:'TMDB_TEST', omdbKey:'OMDB_TEST', region:'MX', translate:true, channels:[], off:[]}));
          localStorage.setItem('critic.ghToken', JSON.stringify('gho_TEST')); localStorage.setItem('critic.likes', JSON.stringify({a:{tk:['x'],at:1}})); }""")
        if native: await pg.add_init_script(MOCK)
        await pg.reload(); await pg.wait_for_timeout(3500)
        out['ls'] = await pg.evaluate("() => ({cfg: JSON.parse(localStorage.getItem('critic.cfg')), gh: localStorage.getItem('critic.ghToken'), likes: !!localStorage.getItem('critic.likes')})")
        out['cfgMem'] = await pg.evaluate("() => ({t: CFG.tmdbKey, o: CFG.omdbKey, r: CFG.region, gh: GH.token})")
        if native: out['calls'] = await pg.evaluate("() => window.__calls"); out['store'] = await pg.evaluate("() => window.__store")
        out['newsTitles'] = await pg.evaluate("() => S.news.map(n => [n.title, n.link, n.date])")
        out['jsLinks'] = await pg.evaluate("() => [...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href')).filter(h=>/^javascript:/i.test(h)).length")
        out['scripts'] = await pg.evaluate("() => document.querySelectorAll('#view script').length")
        # abrir la nota maliciosa: el botón Nota completa no debe tener javascript:
        await pg.evaluate("() => { const n = S.news.find(x => x.title==='Nota maliciosa'); if (n) openNews(n.id); }")
        await pg.wait_for_timeout(600)
        out['readLink'] = await pg.evaluate("() => $('.read-link') && $('.read-link').getAttribute('href')")
        await pg.evaluate("() => { if (sheet.classList.contains('open')) history.back(); }"); await pg.wait_for_timeout(500)
        # ajustes: campos ocultos y guardado
        await pg.evaluate("() => openSettings()"); await pg.wait_for_timeout(500)
        out['keyType'] = await pg.evaluate("() => [$('#kT').type, $('#kO').type, $('#kT').value]")
        await pg.click('[data-eye=kT]'); out['eye'] = await pg.evaluate("() => $('#kT').type")
        await pg.fill('#kT', 'NUEVA_TMDB'); await pg.click('#saveCfg'); await pg.wait_for_timeout(800)
        out['afterSave'] = await pg.evaluate("() => ({cfg: JSON.parse(localStorage.getItem('critic.cfg')), mem: CFG.tmdbKey})")
        if native: out['store2'] = await pg.evaluate("() => window.__store")
        # tabs
        for t in ['cines','plataformas','trailers','rumores','criticas','criticsight','noticias']:
            await pg.click('#btnMenu'); await pg.click(f'#tabs [data-tab={t}]'); await pg.wait_for_timeout(400)
        await pg.screenshot(path=f'shot_{"native" if native else "web"}.png')
        out['errors'] = [e for e in errs if 'net::ERR' not in e and 'Failed to load resource' not in e]
        out['dialogs'] = dialogs
        await b.close()
    return out
for native in (True, False):
    print('=== native' if native else '=== browser', json.dumps(asyncio.run(run(native)), ensure_ascii=False, indent=1))
