import os
import asyncio, json
from playwright.async_api import async_playwright
MOCK = r"""
(() => { window.__calls = [];
  window.CriticBridge = { onmessage: null, postMessage(raw) {
    const m = JSON.parse(raw); window.__calls.push([m.fn, m.args]);
    let v = true;
    if (m.fn === 'info') v = { versionCode: 20, versionName: '1.0.20', secure: true };
    if (m.fn === 'secret.get') v = { tmdb: '', omdb: '', gh: false };
    const send = o => setTimeout(() => this.onmessage({ data: JSON.stringify(o) }), 5);
    send({ id: m.id, ok: true, v });
    if (m.fn === 'update.download') { [30, 100].forEach((p, i) => setTimeout(() => this.onmessage({ data: JSON.stringify({ ev: 'upd', type: 'progress', p }) }), 50 + i * 50)); setTimeout(() => this.onmessage({ data: JSON.stringify({ ev: 'upd', type: 'done' }) }), 200); }
  } }; })();
"""
REL = {"tag_name":"v1.0.25","name":"Critic 1.0.25","draft":False,"prerelease":False,"assets":[
  {"name":"Critic.apk","size":5242880,"browser_download_url":"https://github.com/demarext-vorder/Critic/releases/download/v1.0.25/Critic.apk"},
  {"name":"Critic.apk.sha256","size":65,"browser_download_url":"https://github.com/demarext-vorder/Critic/releases/download/v1.0.25/Critic.apk.sha256"}]}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'))
        pg = await b.new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def route(r):
            if 'api.github.com' in r.request.url: await r.fulfill(status=200, content_type='application/json', body=json.dumps(REL))
            else: await r.fulfill(status=502, body='x')
        await pg.route('**/proxy*', route)
        await pg.add_init_script(MOCK)
        await pg.goto('http://127.0.0.1:8765/index.html'); await pg.wait_for_timeout(3500)
        print('modal visible:', await pg.evaluate("() => !!document.querySelector('#upd.on')"))
        await pg.click('#updGo'); await pg.wait_for_timeout(800)
        print('estado:', await pg.evaluate("() => $('#upd .upd-st').textContent"))
        calls = await pg.evaluate("() => window.__calls.map(c => c[0] === 'update.download' ? [c[0], c[1]] : c[0])")
        print(json.dumps(calls, indent=0)); print('errores:', errs)
        await b.close()
asyncio.run(main())
