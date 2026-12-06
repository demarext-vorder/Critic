/* CRITIC — puente con Android y credenciales.
   Android solo expone "CriticBridge" al marco principal con origen https://appassets.androidplatform.net
   (WebMessageListener). En WebViews muy viejas hay un modo reducido sin credenciales. */
'use strict';

const Native = (() => {
  const B = window.CriticBridge || null;
  const L = !B && window.CriticBridgeLegacy ? window.CriticBridgeLegacy : null;
  const port = B || L;
  let seq = 0;
  const pending = new Map();
  const listeners = {};
  function receive(raw) {
    let m; try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return; }
    if (!m) return;
    if (m.ev) { (listeners[m.ev] || []).forEach(f => { try { f(m); } catch (e) { console.error(e); } }); return; }
    const p = pending.get(m.id); if (!p) return;
    pending.delete(m.id); clearTimeout(p.t);
    if (m.ok) p.res(m.v); else p.rej(new Error(m.e || 'Error de Android'));
  }
  if (B) B.onmessage = e => receive(e.data);
  if (L) window.CriticBridgeLegacyCb = receive;
  function call(fn, args = {}, timeout = 30000) {
    if (!port) return Promise.reject(new Error('Función disponible solo en la app'));
    return new Promise((res, rej) => {
      const id = ++seq;
      const t = setTimeout(() => { pending.delete(id); rej(new Error('Android no respondió a tiempo')); }, timeout);
      pending.set(id, { res, rej, t });
      port.postMessage(JSON.stringify({ id, fn, args }));
    });
  }
  const on = (ev, f) => { (listeners[ev] = listeners[ev] || []).push(f); };
  const info = port ? call('info', {}, 5000).catch(() => null) : Promise.resolve(null);
  return { available: !!port, secure: !!B, call, on, info };
})();

/* Credenciales: en la app viven cifradas en Android (Keystore). El token de GitHub nunca vuelve a la página.
   Fuera de la app (navegador de desarrollo) o en el modo reducido se usa el almacenamiento local de antes. */
const Secrets = {
  tmdb: '', omdb: '', gh: false,
  get native() { return Native.secure; },
  _ls(k, d) { try { const v = localStorage.getItem('critic.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  async load() {
    if (!this.native) {
      const cfg = this._ls('cfg', {});
      this.tmdb = cfg.tmdbKey || ''; this.omdb = cfg.omdbKey || ''; this.gh = !!this._ls('ghToken', null);
      return;
    }
    try {
      const v = await Native.call('secret.get', {}, 6000);
      this.tmdb = v.tmdb || ''; this.omdb = v.omdb || ''; this.gh = !!v.gh;
    } catch (e) { console.warn('Credenciales no disponibles:', e.message); }
    await this.migrate();
  },
  /* Migración desde versiones anteriores: mueve claves y token de localStorage al almacén cifrado
     y recién después los borra de localStorage (si algo falla, se reintenta en el próximo inicio). */
  async migrate() {
    let cfg = this._ls('cfg', {});
    const tok = this._ls('ghToken', null);
    try {
      if (cfg.tmdbKey) { if (!this.tmdb) { await Native.call('secret.set', { k: 'tmdb', v: cfg.tmdbKey }); this.tmdb = cfg.tmdbKey; } }
      if (cfg.omdbKey) { if (!this.omdb) { await Native.call('secret.set', { k: 'omdb', v: cfg.omdbKey }); this.omdb = cfg.omdbKey; } }
      if (tok) { if (!this.gh) { await Native.call('secret.set', { k: 'gh', v: tok }); this.gh = true; } }
      if ('tmdbKey' in cfg || 'omdbKey' in cfg) { delete cfg.tmdbKey; delete cfg.omdbKey; localStorage.setItem('critic.cfg', JSON.stringify(cfg)); }
      if (tok) localStorage.removeItem('critic.ghToken');
    } catch (e) { console.warn('Migración de credenciales pendiente:', e.message); }
  },
  async set(k, v) {
    v = (v || '').trim();
    if (k === 'tmdb') this.tmdb = v; else if (k === 'omdb') this.omdb = v; else if (k === 'gh') this.gh = !!v;
    if (this.native) await Native.call('secret.set', { k, v: v || null });
  }
};
