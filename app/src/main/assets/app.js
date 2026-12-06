/* CRITIC — noticias de cine en español latino
   Fuentes: RSS de medios (SensaCine, Espinof, Micropsia, Variety, Deadline, THR, IndieWire, Collider, RogerEbert.com),
   TMDB (cartelera, estrenos, tráilers oficiales, fichas, filmografías), datos de plataformas de JustWatch (vía TMDB),
   IMDb (enlaces y puntaje vía OMDb opcional) y el canal de YouTube CriticSight Oficial. */
'use strict';

/* ---------- Configuración ---------- */
/* Diagnóstico: últimos eventos de error (se ven en Ajustes › Diagnóstico). Nunca guarda claves ni tokens. */
const DIAG = {
  list: (() => { try { return JSON.parse(localStorage.getItem('critic.diag') || '[]'); } catch { return []; } })(),
  add(area, msg) {
    const e = { at: Date.now(), area, msg: String(msg || '').replace(/(api_key|apikey|token)=[^&\s]+/gi, '$1=…').slice(0, 160) };
    console.warn('[Critic]', area, e.msg);
    this.list.push(e); if (this.list.length > 40) this.list.splice(0, this.list.length - 40);
    try { localStorage.setItem('critic.diag', JSON.stringify(this.list)); } catch {}
  }
};
// Cachés que se pueden achicar si el almacenamiento se llena (de menos a más importante)
const PRUNABLE = ['tr', 'trailers', 'ytTr2', 'sc', 'cs', 'news'];
const LS = {
  get(k, d) { try { const v = localStorage.getItem('critic.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) {
    const raw = JSON.stringify(v);
    try { localStorage.setItem('critic.' + k, raw); return true; }
    catch (e) {
      DIAG.add('almacenamiento', `Sin espacio guardando "${k}" (${Math.round(raw.length / 1024)} KB)`);
      for (const c of PRUNABLE) {
        if (c === k) continue;
        try { localStorage.removeItem('critic.' + c); localStorage.setItem('critic.' + k, raw); return true; } catch {}
      }
      return false;
    }
  },
  del(k) { try { localStorage.removeItem('critic.' + k); } catch {} }
};
const BUILD = window.CRITIC_CONFIG || {};
const DEF = { tmdbKey: '', omdbKey: '', region: 'AR', translate: true, channels: [], off: [] };
function loadCfg() {
  const saved = LS.get('cfg', {});
  const c = Object.assign({}, DEF, saved);
  // Las claves salen del almacén cifrado (Secrets); las de la compilación quedan como respaldo.
  c.tmdbKey = Secrets.tmdb || BUILD.tmdbKey || '';
  c.omdbKey = Secrets.omdb || BUILD.omdbKey || '';
  return c;
}
let CFG = loadCfg();
// Guarda los ajustes sin credenciales (esas van cifradas en Android).
function saveCfg() {
  const c = Object.assign({}, CFG);
  delete c.tmdbKey; delete c.omdbKey;
  if (!Secrets.native) { c.tmdbKey = Secrets.tmdb; c.omdbKey = Secrets.omdb; }
  LS.set('cfg', c);
}
const LANG = 'es-MX';

const FEEDS = [
  { id: 'sensacine', name: 'SensaCine', url: 'https://www.sensacine.com/rss/noticias-cine.xml', lang: 'es' },
  { id: 'espinof', name: 'Espinof', url: 'https://www.espinof.com/index.xml', lang: 'es' },
  { id: 'variety', name: 'Variety', url: 'https://variety.com/v/film/feed/', lang: 'en' },
  { id: 'deadline', name: 'Deadline', url: 'https://deadline.com/v/film/feed/', lang: 'en' },
  { id: 'thr', name: 'The Hollywood Reporter', url: 'https://www.hollywoodreporter.com/c/movies/feed/', lang: 'en' },
  { id: 'indiewire', name: 'IndieWire', url: 'https://www.indiewire.com/feed/', lang: 'en' },
  { id: 'collider', name: 'Collider', url: 'https://collider.com/feed/category/movie-news/', lang: 'en' },
  { id: 'micropsia', name: 'Micropsia', url: 'https://www.micropsiacine.com/feed/', lang: 'es', reviews: true },
  { id: 'varietyrev', name: 'Variety Críticas', url: 'https://variety.com/v/film/reviews/feed/', lang: 'en', reviews: true },
  { id: 'ebert', name: 'RogerEbert.com', url: 'https://www.rogerebert.com/feed', lang: 'en', reviews: true }
];
const CRITICSIGHT = { name: 'CriticSight Oficial', id: 'UCxnQRFoNbzvbYbnnweyn1tA' };
const SENSACINE_YT = { name: 'SensaCine', h: '@SensaCine' };   // canal de crítica de SensaCine (Alejandro G. Calvo)

const RX = {
  tv: /\b(temporada|season \d|episodio|episode|series? de tv|tv series|showrunner|miniserie|reality show)\b/i,
  // "Exclusive/exclusiva" y "scoop" NO cuentan: son noticias que el medio publica con sus fuentes.
  rumor: /\b(rumou?r(es|s)?|rumored|rumoured|reportedly|insider|leak(ed|s)?|in talks|in early talks|eyeing|eyed|could return|may return|filtraci[oó]n|filtrad[oa]s?|seg[uú]n fuentes|estar[ií]a|podr[ií]a (volver|regresar|protagonizar|dirigir|unirse)|en conversaciones|en negociaciones|negocia|rumorea|especula(ci[oó]n|n)?|teor[ií]a)\b/i,
  review: /\b(review|reviews|cr[ií]tica|rese[ñn]a|an[aá]lisis de)\b/i,
  stream: /\b(netflix|prime video|amazon prime|disney\+|disney plus|hbo max|\bmax\b|apple tv|paramount\+|mubi|streaming|plataforma)\b/i
};

/* ---------- Red (a través del proxy nativo de la app) ---------- */
const PROXY = window.CRITIC_DEV_PROXY || '/proxy?u=';
async function get(url, type = 'text', timeout = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(PROXY + encodeURIComponent(url), { signal: ctrl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return type === 'json' ? await r.json() : await r.text();
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'Tiempo de espera agotado' : e.message);
  } finally { clearTimeout(t); }
}
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch (e) { out[k] = null; } }
  }));
  return out;
}

/* ---------- Utilidades ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// HTML externo → texto plano sin crear elementos (nada se carga ni se ejecuta).
// Se quitan etiquetas con una expresión regular y las entidades se decodifican en un <textarea> (contenido RCDATA).
const DEC = document.createElement('textarea');
const strip = h => {
  if (!h) return '';
  const noTags = String(h).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]*>/g, ' ');
  DEC.innerHTML = noTags.replace(/</g, '&lt;');
  return DEC.value.replace(/\s+/g, ' ').trim();
};
const clip = (s, n) => s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '…' : s;
function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33) ^ s.charCodeAt(i); return (h >>> 0).toString(36); }
function ago(d) {
  if (!d || isNaN(d)) return '';
  const m = Math.round((Date.now() - d) / 60000);
  if (m < 1) return 'ahora'; if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60); if (h < 24) return `hace ${h} h`;
  const dd = Math.round(h / 24); if (dd < 7) return `hace ${dd} d`;
  return fmtDate(d);
}
function fmtDate(d) { if (!d) return ''; const x = d instanceof Date ? d : new Date(d + (String(d).length === 10 ? 'T12:00:00' : '')); return isNaN(x) ? '' : x.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' }); }
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 2600); }
const FALLBACK = '<div class="fallback"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 5h16v14H4zM4 9h16M8 5v4M12 5v4M16 5v4M10 12.5v4l3.5-2z"/></svg></div>';
function img(src, alt = '') { return src ? `<img loading="lazy" src="${esc(src)}" alt="${esc(alt)}" data-fb>` : FALLBACK; }
// Imagen rota: se reemplaza por el ícono (un solo listener, sin JavaScript inline)
document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG' && t.hasAttribute('data-fb')) t.outerHTML = FALLBACK; }, true);
// Solo enlaces http(s): bloquea javascript:, data:, intent: y similares que vengan de fuentes externas
function safeUrl(u, base) {
  const raw = String(u || '').trim(); if (!raw) return '';
  try { const x = new URL(raw, base); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : ''; } catch { return ''; }
}
const TMDB_IMG = (p, s = 'w342') => p ? `https://image.tmdb.org/t/p/${s}${p}` : '';

/* ---------- Traducción (Google Translate) ---------- */
const TR = LS.get('tr', {});
let trDirty = false;
function trSave() { if (!trDirty) return; const keys = Object.keys(TR); if (keys.length > 900) keys.slice(0, keys.length - 700).forEach(k => delete TR[k]); LS.set('tr', TR); trDirty = false; }
setInterval(trSave, 4000);
async function translate(text) {
  if (!text || !CFG.translate) return text;
  const k = hash(text);
  if (TR[k]) return TR[k];
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=es&dt=t&q=' + encodeURIComponent(text.slice(0, 1800));
  const j = await get(url, 'json', 12000);
  const out = (j[0] || []).map(s => s[0]).join('').trim();
  if (out) { TR[k] = out; trDirty = true; }
  return out || text;
}
function trUrl(link) { return 'https://translate.google.com/translate?sl=auto&tl=es&hl=es-419&u=' + encodeURIComponent(link); }

/* ---------- RSS / Atom ---------- */
function first(el, ...names) {
  for (const n of names) {
    const [p, l] = n.includes(':') ? n.split(':') : [null, n];
    let x = el.getElementsByTagName(n)[0];
    if (!x && p) x = el.getElementsByTagNameNS('*', l)[0];
    if (x) return x;
  }
  return null;
}
function parseFeed(xml, src) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML inválido');
  const items = [...doc.getElementsByTagName('item')];
  const entries = items.length ? items : [...doc.getElementsByTagName('entry')];
  return entries.slice(0, 40).map(it => {
    const title = strip(first(it, 'title')?.textContent || '');
    let link = first(it, 'link');
    link = link ? (link.getAttribute('href') || link.textContent).trim() : '';
    const dateTxt = first(it, 'pubDate', 'dc:date', 'published', 'updated')?.textContent;
    const date = dateTxt ? new Date(dateTxt.trim()).getTime() : 0;
    const html = first(it, 'content:encoded')?.textContent || first(it, 'description', 'summary', 'content', 'media:description')?.textContent || '';
    let image = '';
    const enc = [...it.getElementsByTagName('enclosure')].find(e => /image|\.(jpe?g|png|webp)/i.test((e.getAttribute('type') || '') + (e.getAttribute('url') || '')));
    if (enc) image = enc.getAttribute('url');
    if (!image) { const mc = [...it.getElementsByTagNameNS('*', 'content')].find(e => e.getAttribute('url') && !/video|audio/.test(e.getAttribute('medium') || e.getAttribute('type') || '')); if (mc) image = mc.getAttribute('url'); }
    if (!image) { const mt = it.getElementsByTagNameNS('*', 'thumbnail')[0]; if (mt) image = mt.getAttribute('url'); }
    if (!image) { const m = html.match(/<img[^>]+src=["']([^"']+)["']/i); if (m) image = m[1]; }
    if (image && image.startsWith('//')) image = 'https:' + image;
    link = safeUrl(link, src.url); image = safeUrl(image, src.url).replace(/^http:/, 'https:');
    const vid = (first(it, 'yt:videoId')?.textContent || '').replace(/[^\w-]/g, '').slice(0, 11);
    return { id: hash(link || title), title, link, date: isNaN(date) ? 0 : date, summary: clip(strip(html), 420), image, src: src.name, srcId: src.id, lang: src.lang, reviewFeed: !!src.reviews, vid };
  }).filter(x => x.title && x.link);
}

/* ---------- Estado ---------- */
const S = {
  tab: 'noticias',
  news: LS.get('news', []), newsAt: LS.get('newsAt', 0), feedStatus: LS.get('feedStatus', {}),
  cs: LS.get('cs', []), csAt: LS.get('csAt', 0),
  sc: LS.get('sc', []), scAt: LS.get('scAt', 0),
  tmdb: {}, trailers: LS.get('trailers', []), trailersAt: LS.get('trailersAt', 0),
  filter: { news: 'all', prov: null, trailer: 'all', cines: 'now' },
  loading: false
};

// Enlace canónico para detectar la misma nota (sin parámetros de seguimiento, sin www, https)
const TRACK = /^(utm_\w+|fbclid|gclid|mc_cid|mc_eid|ref|ref_src|cmpid|smid|taid|_ga|ito|src)$/i;
function canon(link) {
  try {
    const u = new URL(link); u.protocol = 'https:'; u.hostname = u.hostname.replace(/^www\./, ''); u.hash = '';
    [...u.searchParams.keys()].forEach(k => { if (TRACK.test(k)) u.searchParams.delete(k); });
    return u.toString().replace(/\/(\?|$)/, '$1');
  } catch { return link; }
}
const normTitle = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]+/g, ' ').trim();
// Devuelve { ok, fail, total } para que la interfaz no anuncie éxito si fallaron fuentes.
async function loadNews(force) {
  if (!force && S.news.length && Date.now() - S.newsAt < 15 * 60e3) return { ok: 0, fail: 0, total: 0, cached: true };
  const active = FEEDS.filter(f => !CFG.off.includes(f.id));
  const failed = new Set();
  const res = await pool(active, 5, async f => {
    try { const xml = await get(f.url); const items = parseFeed(xml, f); S.feedStatus[f.id] = { ok: true, n: items.length, at: Date.now(), lastOk: Date.now() }; return items; }
    catch (e) {
      failed.add(f.id);
      S.feedStatus[f.id] = Object.assign({}, S.feedStatus[f.id], { ok: false, err: String(e.message || e), at: Date.now() });
      DIAG.add('fuente ' + f.name, e.message || e);
      return [];
    }
  });
  let all = res.flat().filter(Boolean);
  // Si una fuente falló, se conservan sus notas anteriores (máx. 3 días) en lugar de desaparecer.
  const keepFrom = Date.now() - 3 * 864e5;
  all = all.concat(S.news.filter(n => failed.has(n.srcId) && (n.date || 0) > keepFrom));
  // Micropsia publica cada crítica en inglés y en español: nos quedamos con la versión en español.
  all = all.filter(x => !(x.srcId === 'micropsia' && /\bReview\b/.test(x.title)));
  // Solo cine: afuera lo que es claramente TV.
  all = all.filter(x => !RX.tv.test(x.title));
  // Duplicados: mismo enlace canónico o mismo título (se queda la primera aparición = fuente más reciente)
  const seenL = new Set(), seenT = new Set();
  all = all.sort((a, b) => b.date - a.date).filter(x => {
    const l = canon(x.link), t = normTitle(x.title);
    if (seenL.has(l) || (t.length > 25 && seenT.has(t))) return false;
    seenL.add(l); seenT.add(t); return true;
  }).slice(0, 220);
  // Conserva traducciones previas
  const prev = new Map(S.news.map(n => [n.id, n]));
  all.forEach(n => { const p = prev.get(n.id); if (p && p.tTitle) { n.tTitle = p.tTitle; n.tSummary = p.tSummary; } });
  if (all.length) { S.news = all; S.newsAt = Date.now(); LS.set('news', all); LS.set('newsAt', S.newsAt); }
  S.newsTried = true;
  LS.set('feedStatus', S.feedStatus);
  return { ok: active.length - failed.size, fail: failed.size, total: active.length };
}
function classify(n) {
  const t = (n.title + ' ' + n.summary);
  return { rumor: RX.rumor.test(n.title) || /\brumor/i.test(t), review: n.reviewFeed || RX.review.test(n.title), stream: RX.stream.test(t) };
}
const showTitle = n => (CFG.translate && n.tTitle) || n.title;
const showSum = n => (CFG.translate && n.tSummary) || n.summary;

/* Traduce en segundo plano lo que está a la vista */
let trRunning = false;
let trQueue = [];
async function translateList(list) {
  if (!CFG.translate) return;
  if (trRunning) { trQueue.push(...list); return; }
  const todo = list.filter(n => n.lang === 'en' && !n.tTitle).slice(0, 40);
  if (!todo.length) return;
  trRunning = true;
  try {
    await pool(todo, 4, async n => {
      try {
        n.tTitle = await translate(n.title);
        n.tSummary = n.summary ? await translate(n.summary) : '';
        if (!CFG.translate) return;   // se desactivó mientras traducía
        document.querySelectorAll(`[data-nid="${n.id}"]`).forEach(el => {
          const h = el.querySelector('.nt'); if (h) h.textContent = n.tTitle;
          const p = el.querySelector('.ns'); if (p) p.textContent = n.tSummary;
          const b = el.querySelector('.badge.tr'); if (b) b.textContent = 'Traducido';
        });
      } catch (e) { DIAG.add('traducción', e.message); }
    });
    LS.set('news', S.news);
  } finally {
    trRunning = false;
    if (trQueue.length) { const q = trQueue; trQueue = []; translateList(q); }
  }
}

/* ---------- TMDB ---------- */
const hasTmdb = () => !!CFG.tmdbKey;
async function tmdb(path, params = {}) {
  const key = CFG.tmdbKey.trim();
  const isBearer = key.length > 60;
  const q = new URLSearchParams(Object.assign({ language: LANG }, params));
  if (!isBearer) q.set('api_key', key);
  const url = `https://api.themoviedb.org/3${path}?${q}`;
  if (S.tmdb[url] && Date.now() - S.tmdb[url].at < 30 * 60e3) return S.tmdb[url].data;
  let data;
  if (isBearer) {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 20000);
    try {
      const r = await fetch(url, { headers: { Authorization: 'Bearer ' + key, accept: 'application/json' }, signal: ctrl.signal });
      if (!r.ok) throw new Error('TMDB respondió ' + r.status);
      data = await r.json();
    } catch (e) { throw new Error(e.name === 'AbortError' ? 'TMDB no respondió a tiempo' : e.message); }
    finally { clearTimeout(t); }
  } else data = await get(url, 'json');
  if (data && data.success === false) throw new Error(data.status_message || 'TMDB error');
  S.tmdb[url] = { at: Date.now(), data };
  return data;
}
async function nowPlaying() { return (await tmdb('/movie/now_playing', { region: CFG.region, page: 1 })).results || []; }
async function upcoming() {
  const today = new Date().toISOString().slice(0, 10);
  const r = await tmdb('/discover/movie', { region: CFG.region, 'release_date.gte': today, with_release_type: '2|3', sort_by: 'popularity.desc', page: 1 });
  return (r.results || []).sort((a, b) => (a.release_date || '').localeCompare(b.release_date || ''));
}
async function providersList() {
  const r = await tmdb('/watch/providers/movie', { watch_region: CFG.region });
  const pri = p => (p.display_priorities && p.display_priorities[CFG.region]) ?? p.display_priority ?? 99;
  return (r.results || []).sort((a, b) => pri(a) - pri(b)).slice(0, 14);
}
async function streamingNew(provId) {
  const from = new Date(Date.now() - 200 * 864e5).toISOString().slice(0, 10);
  const p = { watch_region: CFG.region, with_watch_monetization_types: 'flatrate', 'primary_release_date.gte': from, sort_by: 'popularity.desc', 'vote_count.gte': 5 };
  if (provId) p.with_watch_providers = String(provId);
  const [a, b] = await Promise.all([tmdb('/discover/movie', p), tmdb('/discover/movie', Object.assign({}, p, { page: 2 }))]);
  return [...(a.results || []), ...(b.results || [])];
}

/* Tráilers oficiales en español latino desde TMDB (subtitulados / doblados) */
function trailerKind(v) {
  const n = v.name || '';
  if (/doblad|doblaje|latino(?!.*subt)/i.test(n)) return 'dub';
  if (/subt[ií]tulad|\bsub\b|subs\b|v\.?o\.?s/i.test(n)) return 'sub';
  return /espa[ñn]ol/i.test(n) ? 'dub' : 'sub';
}
async function loadTrailers(force) {
  if (!hasTmdb()) return;
  if (!force && S.trailers.length && Date.now() - S.trailersAt < 60 * 60e3) return;
  const [np, up] = await Promise.all([nowPlaying().catch(() => []), upcoming().catch(() => [])]);
  const movies = [...up.slice(0, 20), ...np.slice(0, 20)];
  const seen = new Set();
  const lists = await pool(movies, 6, async m => {
    const r = await tmdb(`/movie/${m.id}/videos`, { language: 'es-MX' });
    return (r.results || [])
      .filter(v => v.site === 'YouTube' && /Trailer|Teaser/.test(v.type) && v.iso_3166_1 !== 'ES')
      .map(v => ({ key: v.key, name: v.name, kind: trailerKind(v), k4: /4k|2160/i.test(v.name) || v.size >= 2160, date: new Date(v.published_at).getTime(), official: v.official, movie: { id: m.id, title: m.title, poster: m.poster_path, backdrop: m.backdrop_path, release: m.release_date } }));
  });
  const all = lists.flat().filter(v => v && !seen.has(v.key) && seen.add(v.key)).sort((a, b) => (b.k4 - a.k4) || (b.date - a.date));
  S.trailers = all; S.trailersAt = Date.now(); LS.set('trailers', all); LS.set('trailersAt', S.trailersAt);
}

/* ---------- YouTube (CriticSight + canales extra) ---------- */
async function resolveChannel(handle) {
  const map = LS.get('chmap', {});
  const h = handle.replace(/^.*youtube\.com\//, '').replace(/^@?/, '@').trim();
  if (/^@?UC[\w-]{22}$/.test(h.replace('@', ''))) return h.replace('@', '');
  if (map[h]) return map[h];
  const html = await get('https://www.youtube.com/' + h);
  const m = html.match(/"(?:channelId|externalId|browseId)":"(UC[\w-]{22})"/) || html.match(/channel\/(UC[\w-]{22})/);
  if (!m) throw new Error('No encontré el canal ' + h);
  map[h] = m[1]; LS.set('chmap', map); return m[1];
}
async function ytFeed(channelId, name) {
  const xml = await get('https://www.youtube.com/feeds/videos.xml?channel_id=' + channelId);
  return parseFeed(xml, { id: 'yt-' + channelId, name, lang: 'es' }).map(v => ({ ...v, vid: v.vid || (v.link.match(/v=([\w-]{11})/) || [])[1] }));
}
async function loadCS(force) {
  if (!force && S.cs.length && Date.now() - S.csAt < 20 * 60e3) return;
  const list = await ytFeed(CRITICSIGHT.id, CRITICSIGHT.name);
  if (list.length) { S.cs = list; S.csAt = Date.now(); LS.set('cs', list); LS.set('csAt', S.csAt); }
}
async function loadSC(force) {
  if (!force && S.sc.length && Date.now() - S.scAt < 20 * 60e3) return;
  const id = await resolveChannel(SENSACINE_YT.h);
  const list = await ytFeed(id, SENSACINE_YT.name);
  if (list.length) { S.sc = list; S.scAt = Date.now(); LS.set('sc', list); LS.set('scAt', S.scAt); }
}
async function extraChannelVideos() {
  if (!CFG.channels.length) return [];
  const lists = await pool(CFG.channels, 3, async h => { const id = await resolveChannel(h); return ytFeed(id, h); });
  return lists.flat().filter(Boolean).filter(v => /tr[aá]iler|teaser|avance/i.test(v.title));
}


/* ---------- Últimos tráilers (canales oficiales de YouTube en Latinoamérica, sin clave) ---------- */
const TRAILER_CHANNELS = [
  { name: 'Netflix', id: 'UC5ZiUaIJ2b5dYBYGf5iEUrA' },
  { name: 'Disney', id: 'UC8huWhDjI8UJK4bqo8BJ9WQ' },
  { name: 'Prime Video', id: 'UCfbq0Bm-_valiLVi2Im6LJQ' },
  { name: 'HBO Max', h: '@hbomaxla' },
  { name: 'Disney+', h: '@disneyplusla' },
  { name: 'Warner Bros.', h: '@WarnerBrosPicturesLA' },
  { name: 'Sony Pictures', h: '@SonyPicturesLA' },
  { name: 'Universal', h: '@UniversalPicturesLA' },
  { name: 'Paramount', h: '@ParamountPicturesLA' }
];
S.ytTr = LS.get('ytTr2', []); S.ytTrAt = LS.get('ytTrAt2', 0);
function trailerType(t) {
  if (/document|docuserie|docu-serie|documentary/i.test(t)) return 'doc';
  if (/\bserie\b|\bseries\b|temporada|season|miniserie|\bT\d+\b|episodio|limited series/i.test(t)) return 'serie';
  return 'peli';
}
const TT_LABEL = { peli: 'Película', serie: 'Serie', doc: 'Documental' };
async function loadYtTrailers(force) {
  if (!force && S.ytTr.length && Date.now() - S.ytTrAt < 30 * 60e3) return;
  const bad = LS.get('chBad', {});
  const lists = await pool(TRAILER_CHANNELS, 4, async c => {
    try {
      let id = c.id;
      if (!id) {
        if (bad[c.h] && Date.now() - bad[c.h] < 864e5) return [];
        try { id = await resolveChannel(c.h); } catch (e) { bad[c.h] = Date.now(); return []; }
      }
      const vids = await ytFeed(id, c.name);
      return vids.filter(v => v.vid && /tr[aá]iler|teaser|avance/i.test(v.title) && !/#shorts?\b/i.test(v.title))
        .map(v => ({ vid: v.vid, title: v.title, ch: c.name, date: v.date, desc: v.summary || '', type: trailerType(v.title + ' ' + (v.summary || '')) }));
    } catch { return []; }
  });
  LS.set('chBad', bad);
  const seen = new Set();
  const all = lists.flat().filter(v => v && !seen.has(v.vid) && seen.add(v.vid)).sort((a, b) => b.date - a.date).slice(0, 40);
  if (all.length) { S.ytTr = all; S.ytTrAt = Date.now(); LS.set('ytTr2', all); LS.set('ytTrAt2', S.ytTrAt); }
}
function cleanTrailerTitle(t) {
  return t.replace(/\s*[|│]\s*(netflix|prime video|disney\+?|hbo max|max)\b.*$/i, '').replace(/\s{2,}/g, ' ').trim();
}
// Cualquier video (tráiler, CriticSight o SensaCine) con el formato que usa el reproductor
function asVideo(v, kind) {
  if (kind === 'tr') return { ...v, kind, label: 'Tráiler · ' + TT_LABEL[v.type] };
  return { vid: v.vid, title: v.title, desc: v.summary || '', date: v.date, ch: v.src, type: null, kind, label: kind === 'cs' ? 'Video · Crítica' : 'Video · SensaCine' };
}
function findVideo(vid) {
  if (EXTRA_VIDS[vid]) return EXTRA_VIDS[vid];
  const t = S.ytTr.find(x => x.vid === vid); if (t) return asVideo(t, 'tr');
  const c = S.cs.find(x => x.vid === vid); if (c) return asVideo(c, 'cs');
  const s = S.sc.find(x => x.vid === vid); if (s) return asVideo(s, 'sc');
  return null;
}
// Video como publicación del feed (estilo X: canal arriba, título, video grande)
function trPost(v) {
  return `<article class="post post-tr post-${v.kind}">
    <header class="post-h"><span class="av av-yt"><svg viewBox="0 0 24 24"><path d="M7 4.5l13 7.5-13 7.5z"/></svg></span><div><b>${esc(v.ch)}</b><small>${ago(v.date)} <span class="badge">${esc(v.label)}</span></small></div></header>
    <button class="post-main" data-ytr="${esc(v.vid)}" aria-label="Ver tráiler: ${esc(cleanTrailerTitle(v.title))}">
      <div class="post-txt"><h3>${esc(cleanTrailerTitle(v.title))}</h3></div>
      <div class="post-vid"><img loading="lazy" src="https://i.ytimg.com/vi/${esc(v.vid)}/hqdefault.jpg" alt="">
        <span class="trc-play"><svg viewBox="0 0 24 24"><path d="M7 4.5l13 7.5-13 7.5z"/></svg></span></div>
    </button>
  </article>`;
}
// Feed: después de cada nota va un video, rotando tráiler → CriticSight → SensaCine.
// Así cada tipo aparece cada 3 notas. Si a un tipo se le acaban los videos, se salta.
function feedHTML(list, f = 'all') {
  if (!list.length) return newsList(list);
  const src = f === 'all' ? [S.ytTr.map(v => asVideo(v, 'tr')), S.cs.filter(v => v.vid).map(v => asVideo(v, 'cs')), S.sc.filter(v => v.vid).map(v => asVideo(v, 'sc'))] : [[], [], []];
  const pos = [0, 0, 0];
  let turn = 0, out = '';
  list.slice(0, 80).forEach(n => {
    out += postCard(n);
    for (let k = 0; k < 3; k++) {                 // próximo tipo con videos disponibles
      const q = (turn + k) % 3;
      if (pos[q] < src[q].length) { out += trPost(src[q][pos[q]++]); turn = q + 1; break; }
    }
  });
  return out;
}
// Cuando llegan videos nuevos (tráilers, CriticSight o SensaCine) se rearma el feed
let feedSig = '';
function paintTrailers() {
  const box = $('#newsBox');
  if (!box || S.tab !== 'noticias' || !S.news.length) return;
  const sig = [S.ytTr.length, S.cs.length, S.sc.length].join('/');
  if (sig === feedSig && box.querySelector('.post-tr')) return;
  feedSig = sig;
  box.innerHTML = feedHTML(S.feedList || [], 'all');
}
// Subtítulos: apagados si el video está en español; prendidos si está en versión original (inglés, etc.)
function trailerNeedsCC(v) {
  const t = v.title + ' ' + (v.desc || '');
  if (/doblad|doblaje|espa[ñn]ol latino|en espa[ñn]ol/i.test(t)) return false;
  return /\b(VO|V\.O\.|VOSE)\b|versi[oó]n original|ingl[eé]s|english|\(en\)/i.test(t);
}
/* ---------- Reproductor de tráilers con minirreproductor (estilo YouTube) ----------
   Un solo panel #mp que cambia entre "full" (pantalla completa de la app) y "mini" (barra abajo).
   El iframe nunca se mueve en el DOM, así el video sigue sin cortarse al minimizar o maximizar. */
const MP = { state: null, vid: null };
function mpEl() {
  let m = $('#mp');
  if (!m) { m = document.createElement('div'); m.id = 'mp'; document.body.appendChild(m); }
  return m;
}
function openTrailer(vid) {
  const v = findVideo(vid); if (!v) return;
  const cc = trailerNeedsCC(v);
  const src = `https://www.youtube.com/embed/${encodeURIComponent(vid)}?autoplay=1&playsinline=1&rel=0&modestbranding=1&hl=es-419&cc_lang_pref=es-419&cc_load_policy=${cc ? 1 : 0}&iv_load_policy=3&enablejsapi=1&fs=0&origin=${encodeURIComponent(location.origin)}`;
  const desc = (v.desc || '').trim();
  const title = cleanTrailerTitle(v.title);
  const m = mpEl();
  m.innerHTML = `
    <div class="mp-head"><div class="meta"><span class="src">${esc(v.ch)}</span><span>${ago(v.date)}</span><span class="badge">${esc(v.label)}</span></div>
      <h1>${esc(title)}</h1>${desc ? `<div class="tr-desc" id="trDesc">${esc(desc)}</div>` : ''}</div>
    <div class="mp-player" id="trPlayer">
      <iframe id="trFrame" src="${src}" allow="autoplay; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin"></iframe>
      <div class="tr-touch" id="trTouch"></div><div class="tr-fb" id="trFb"></div>
    </div>
    <div class="mp-mini-info" id="mpInfo"><b>${esc(title)}</b><span>${esc(v.ch)}</span></div>
    <button class="mp-btn" id="mpPlay" aria-label="Pausa"></button>
    <button class="mp-btn" id="mpClose" aria-label="Cerrar"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    <div class="tr-ctrl mp-ctrl"><button class="cc-btn ${cc ? 'on' : ''}" id="ccBtn"><b>CC</b><span>Subtítulos ${cc ? 'sí' : 'no'}</span></button>
      <a class="read-link" style="margin:0" href="https://www.youtube.com/watch?v=${esc(vid)}">Ver en YouTube <svg viewBox="0 0 24 24"><path d="M7 17L17 7M9 7h8v8"/></svg></a></div>`;
  MP.vid = vid; PLAYER.cc = cc; PLAYER.playing = true;
  setKeepOn(true); mpPlayIcon();
  const f = $('#trFrame');
  f.addEventListener('load', () => { f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'trFrame', channel: 'widget' }), YT_ORIGIN); });
  $('#ccBtn').onclick = toggleCC;
  $('#mpPlay').onclick = e => { e.stopPropagation(); mpToggle(); };
  $('#mpClose').onclick = e => { e.stopPropagation(); mpClose(); };
  const d = $('#trDesc'); if (d) d.onclick = () => d.classList.toggle('open');
  mpGestures();
  mpMaximize();
}
function mpPlayIcon() {
  const b = $('#mpPlay'); if (!b) return;
  b.innerHTML = PLAYER.playing ? '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>' : '<svg viewBox="0 0 24 24" class="fill"><path d="M7 4.5l13 7.5-13 7.5z"/></svg>';
}
function mpToggle() {
  PLAYER.playing = !PLAYER.playing;
  ytCmd(PLAYER.playing ? 'playVideo' : 'pauseVideo');
  setKeepOn(PLAYER.playing); mpPlayIcon();
  if (MP.state === 'full') trFeedback(PLAYER.playing ? '▶' : '❚❚');
}
function mpMaximize() {
  const m = mpEl();
  if (MP.state !== 'full') history.pushState({ mp: 1 }, '');
  MP.state = 'full';
  m.className = 'is-full'; m.style.transform = '';
  document.body.classList.remove('has-mini');
}
// Se llama desde el gesto (el historial lo resuelve popstate)
function mpMinimizeByGesture() { if (MP.state === 'full') history.back(); }
function mpMinimize() {
  const m = $('#mp'); if (!m) return;
  MP.state = 'mini';
  m.className = 'is-mini'; m.style.transform = '';
  document.body.classList.add('has-mini');
}
function mpClose() {
  const m = $('#mp'); if (!m) return;
  ytCmd('pauseVideo'); setKeepOn(false);
  const wasFull = MP.state === 'full';
  m.className = 'is-gone'; MP.state = null;
  document.body.classList.remove('has-mini');
  setTimeout(() => { if (!MP.state) m.innerHTML = ''; }, 300);
  if (wasFull) { SHEET.skipPop++; history.back(); }
}
const YT_ORIGIN = 'https://www.youtube.com';
function ytCmd(func) { const f = $('#trFrame'); if (f && f.contentWindow) f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: [] }), YT_ORIGIN); }
function trFeedback(icon) {
  const fb = $('#trFb'); if (!fb) return;
  fb.innerHTML = icon; fb.classList.remove('on'); void fb.offsetWidth; fb.classList.add('on');
}
function mpGestures() {
  const m = $('#mp'), pad = $('#trTouch'), player = $('#trPlayer');
  let y0 = 0, x0 = 0, dy = 0, dx = 0, active = false, from = null;
  const start = (e, who) => { const t = e.touches[0]; y0 = t.clientY; x0 = t.clientX; dy = dx = 0; active = true; from = who; m.style.transition = 'none'; };
  const move = e => {
    if (!active) return;
    const t = e.touches[0]; dy = t.clientY - y0; dx = t.clientX - x0;
    e.preventDefault();
    if (document.fullscreenElement) return;
    if (MP.state === 'full' && dy > 0) m.style.transform = `translateY(${dy}px)`;
    if (MP.state === 'mini') m.style.transform = Math.abs(dx) > Math.abs(dy) ? `translateX(${dx}px)` : `translateY(${Math.max(0, dy)}px)`;
  };
  const end = () => {
    if (!active) return; active = false;
    m.style.transition = ''; m.style.transform = '';
    const tap = Math.abs(dy) < 10 && Math.abs(dx) < 10;
    if (document.fullscreenElement) { if (dy > 80) document.exitFullscreen?.(); else if (tap) mpToggle(); return; }
    if (MP.state === 'full') {
      if (dy > 100) mpMinimizeByGesture();
      else if (dy < -70) (player.requestFullscreen || player.webkitRequestFullscreen)?.call(player);
      else if (tap && from === 'video') mpToggle();
    } else if (MP.state === 'mini') {
      if (dy > 50 || Math.abs(dx) > 110) mpClose();
      else if (tap) mpMaximize();
    }
  };
  pad.addEventListener('touchstart', e => start(e, 'video'), { passive: true });
  pad.addEventListener('touchmove', move, { passive: false });
  pad.addEventListener('touchend', end); pad.addEventListener('touchcancel', end);
  // En modo mini, toda la barra responde (tocar = maximizar, deslizar = cerrar)
  const info = $('#mpInfo');
  info.addEventListener('touchstart', e => start(e, 'bar'), { passive: true });
  info.addEventListener('touchmove', move, { passive: false });
  info.addEventListener('touchend', end); info.addEventListener('touchcancel', end);
}
const PLAYER = { cc: false, playing: false };
function setKeepOn(on) { if (Native.available) Native.call('keepScreenOn', { on: !!on }).catch(() => {}); }
function toggleCC() {
  PLAYER.cc = !PLAYER.cc;
  const f = $('#trFrame'); if (!f) return;
  const send = (func, args) => f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), YT_ORIGIN);
  if (PLAYER.cc) { send('loadModule', ['captions']); send('setOption', ['captions', 'track', { languageCode: 'es-419' }]); send('setOption', ['captions', 'track', { languageCode: 'es' }]); }
  else { send('unloadModule', ['captions']); send('unloadModule', ['cc']); }
  const b = $('#ccBtn'); b.classList.toggle('on', PLAYER.cc); b.querySelector('span').textContent = PLAYER.cc ? 'Subtítulos sí' : 'Subtítulos no';
}
// Estado del reproductor: la pantalla queda encendida solo mientras el video se reproduce
window.addEventListener('message', e => {
  if (e.origin !== YT_ORIGIN && e.origin !== 'https://www.youtube-nocookie.com') return;
  let d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
  let st = null;
  if (d.event === 'onStateChange') st = d.info;
  else if (d.event === 'infoDelivery' && d.info && typeof d.info.playerState === 'number') st = d.info.playerState;
  if (st === null || !$('#trFrame')) return;
  PLAYER.playing = st === 1 || st === 3;
  setKeepOn(PLAYER.playing); mpPlayIcon();
});

/* ---------- Componentes ---------- */
function posterCard(m, extra = '') {
  const r = m.vote_average ? `<span class="rate">★ ${m.vote_average.toFixed(1)}</span>` : '';
  return `<button class="poster" data-movie="${m.id}">
    <div class="pimg">${img(TMDB_IMG(m.poster_path), m.title)}${r}</div>
    <div class="pt">${esc(m.title)}</div><div class="pd">${extra || fmtDate(m.release_date)}</div></button>`;
}
function newsBadges(n) {
  const c = classify(n); let b = '';
  if (n.lang === 'en') b += CFG.translate ? `<span class="badge tr">${n.tTitle ? 'Traducido' : 'Traduciendo…'}</span>` : '<span class="badge">EN</span>';
  if (c.rumor) b += '<span class="badge rumor">Rumor</span>';
  if (c.review) b += '<span class="badge review">Crítica</span>';
  return b;
}
function newsLead(n) {
  return `<button class="news-lead" data-news="${n.id}" data-nid="${n.id}">
    <div class="img">${img(n.image, n.title)}</div>
    <div class="body"><div class="meta"><span class="src">${esc(n.src)}</span><span>${ago(n.date)}</span>${newsBadges(n)}</div>
    <h3 class="nt">${esc(showTitle(n))}</h3><p class="ns">${esc(showSum(n))}</p></div></button>`;
}
function newsRow(n) {
  return `<button class="news" data-news="${n.id}" data-nid="${n.id}">
    <div class="thumb">${img(n.image, n.title)}</div>
    <div><div class="meta"><span class="src">${esc(n.src)}</span><span>${ago(n.date)}</span></div>
    <h4 class="nt">${esc(showTitle(n))}</h4><div class="meta">${newsBadges(n)}</div></div></button>`;
}
function newsList(list, empty = 'No hay notas por ahora.') {
  if (!list.length) return `<div class="empty"><div class="big">🎞️</div><h3>Sin novedades</h3>${esc(empty)}</div>`;
  return list.slice(0, 80).map(postCard).join('');
}
/* ---------- Tarjeta estilo Facebook ---------- */
const ICO = {
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-9.3-9.3C1.4 7.8 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 5.6 3.3 4.3 6.7-1.8 4.7-9.3 9.3-9.3 9.3z"/></svg>',
  cmt: '<svg viewBox="0 0 24 24"><path d="M4 5.5h16v10.5H9l-5 4z"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M14 5l6 6-6 6M20 11H10c-3.3 0-6 2.7-6 6v1"/></svg>'
};
function srcAvatar(n) {
  const ini = n.src.split(/\s+/).filter(w => !/^(the|el|la)$/i.test(w)).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const hue = parseInt(hash(n.srcId || n.src), 36) % 360;
  return `<span class="av" style="background:hsl(${hue} 45% 30%);color:hsl(${hue} 80% 85%)">${esc(ini)}</span>`;
}
function actionBar(n) {
  const on = isLiked(n.id);
  return `<div class="post-act">
    <button class="act like ${on ? 'on' : ''}" data-like="${n.id}">${ICO.heart}<span>Me gusta</span></button>
    <button class="act" data-cmt="${n.id}">${ICO.cmt}<span>Comentar</span></button>
    <button class="act" data-share="${n.id}">${ICO.share}<span>Compartir</span></button></div>`;
}
function postCard(n) {
  return `<article class="post" data-nid="${n.id}">
    <header class="post-h">${srcAvatar(n)}<div><b>${esc(n.src)}</b><small>${ago(n.date)} ${newsBadges(n)}</small></div></header>
    <button class="post-main" data-news="${n.id}">
      ${n.image ? `<div class="post-img">${img(n.image, n.title)}</div>` : ''}
      <div class="post-txt"><h3 class="nt">${esc(showTitle(n))}</h3>${n.summary ? `<p class="ns">${esc(showSum(n))}</p>` : ''}</div>
    </button>
    ${actionBar(n)}
  </article>`;
}

/* ---------- Me gusta y recomendaciones (se guardan en el teléfono) ---------- */
const STOP = new Set(('the a an and or of to in on for with at by from as is are was be its it this that his her their new first look gets sets after over into about than more says said will could would can has have had out up how why what who when where film films movie movies trailer teaser release date star stars cast director review reviews box office exclusive watch netflix '
  + 'el la los las un una unos unas y o de del al en con por para sin sobre como que se su sus es son fue ser lo le les más mas pero ya este esta estos estas ese esa película películas peli cine estreno estrenos tráiler trailer avance fecha nueva nuevo primer primera crítica critica reseña reparto director serie').split(' '));
function tokens(n) {
  const t = n.title || '';
  const quoted = [...t.matchAll(/[‘'"“«]([^’'"”»]{2,60})[’'"”»]/g)].map(m => '«' + m[1].toLowerCase().trim());
  const words = (t + ' ' + (n.tTitle || '')).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9ñ]+/).filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
  return [...new Set([...quoted, ...words])];
}
let LIKES = LS.get('likes', {});
const isLiked = id => !!LIKES[id];
function toggleLike(id, btn) {
  const n = S.news.find(x => x.id === id);
  if (LIKES[id]) delete LIKES[id];
  else if (n) LIKES[id] = { tk: tokens(n), at: Date.now() };
  LS.set('likes', LIKES);
  const on = isLiked(id);
  document.querySelectorAll(`[data-like="${id}"]`).forEach(b => { b.classList.toggle('on', on); if (on) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); } });
  if (on) toast('Te van a aparecer más notas como esta');
  if (S.tab === 'noticias') paintForYou();
}
function docFreq() {
  const df = {}; S.news.forEach(n => tokens(n).forEach(t => df[t] = (df[t] || 0) + 1)); return df;
}
// Puntaje: palabras en común ponderadas por qué tan raras son (las genéricas casi no suman)
function scoreFn(profile) {
  const df = docFreq(), N = S.news.length || 1;
  return n => tokens(n).reduce((a, t) => a + (profile[t] ? profile[t] * Math.log(N / df[t]) * (t[0] === '«' ? 3 : 1) : 0), 0);
}
function forYou(exclude = new Set(), max = 10) {
  const profile = {};
  Object.values(LIKES).forEach(l => l.tk.forEach(t => profile[t] = (profile[t] || 0) + 1));
  if (!Object.keys(profile).length) return [];
  const sc = scoreFn(profile);
  return S.news.filter(n => !LIKES[n.id] && !exclude.has(n.id)).map(n => [n, sc(n)]).filter(x => x[1] > 2.5)
    .sort((a, b) => b[1] - a[1]).slice(0, max).map(x => x[0]);
}
function related(n, max = 4) {
  const profile = {}; tokens(n).forEach(t => profile[t] = 1);
  const sc = scoreFn(profile);
  return S.news.filter(x => x.id !== n.id).map(x => [x, sc(x)]).filter(x => x[1] > 2.5).sort((a, b) => b[1] - a[1]).slice(0, max).map(x => x[0]);
}
function miniCard(n) {
  return `<button class="mini" data-news="${n.id}" data-nid="${n.id}"><div class="mini-img">${img(n.image, n.title)}</div><span class="src">${esc(n.src)}</span><b class="nt">${esc(showTitle(n))}</b></button>`;
}
function paintForYou() {
  const box = $('#forYouBox'); if (!box) return;
  const list = forYou();
  box.innerHTML = list.length ? `<h2 class="sec">Para vos <small>según tus ♥</small></h2><div class="strip">${list.map(miniCard).join('')}</div>` : '';
  translateList(list);
}
function shareNews(id) {
  const n = S.news.find(x => x.id === id); if (!n) return;
  const text = `${showTitle(n)}\n${n.link}`;
  if (Native.available) Native.call('share', { text }).catch(() => {});
  else if (navigator.share) navigator.share({ title: showTitle(n), url: n.link }).catch(() => {});
}

function videoCard(v) {
  const tags = (v.kind ? `<span class="badge ${v.kind}">${v.kind === 'sub' ? 'Subtitulado' : 'Doblado'}</span>` : '') + (v.k4 ? '<span class="badge k4">4K</span>' : '');
  const title = v.movie ? v.movie.title : v.title;
  const sub = v.movie ? `${esc(v.name)}` : `${ago(v.date)}`;
  return `<div class="vid">
    <div class="frame" data-play="${esc(v.key || v.vid)}" data-cc="${v.movie ? 1 : 0}">
      <img loading="lazy" src="https://i.ytimg.com/vi/${esc(v.key || v.vid)}/hqdefault.jpg" alt="">
      <div class="play"><span><svg viewBox="0 0 24 24"><path d="M6 4l14 8-14 8z"/></svg></span></div>
      <div class="tags">${tags}</div></div>
    <div class="info"><h4>${esc(title)}</h4>
      <div class="row"><div class="meta">${sub}${v.movie && v.movie.release ? ' · Estreno ' + fmtDate(v.movie.release) : ''}</div>
      ${v.movie ? `<button class="linkbtn" data-movie="${v.movie.id}">Ficha ›</button>` : `<a class="linkbtn" href="https://www.youtube.com/watch?v=${esc(v.vid)}">YouTube ›</a>`}</div></div></div>`;
}
function playIn(frame) {
  const id = frame.dataset.play;
  const cc = frame.dataset.cc === '1' ? '&cc_load_policy=1&cc_lang_pref=es-419' : '';
  frame.innerHTML = `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&playsinline=1&rel=0&modestbranding=1&hl=es-419${cc}&vq=hd2160" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
}
/* ---------- Cartelera: películas en cines, tráiler en español latino y dónde ver la función ---------- */
const CHAINS = [
  { id: 'cinemark', name: 'Cinemark', note: 'ex Hoyts', url: 'https://www.cinemark.com.ar/' },
  { id: 'cinepolis', name: 'Cinépolis', url: 'https://www.cinepolis.com.ar/' },
  { id: 'showcase', name: 'Showcase', url: 'https://www.todoshowcase.com/' },
  { id: 'imax', name: 'IMAX', note: 'Showcase Norcenter', url: 'https://www.todoshowcase.com/' },
  { id: 'cinemacenter', name: 'Cinemacenter', url: 'https://ticketbox.com.ar/sucursales/cinemacenter' },
  { id: 'atlas', name: 'Atlas Cines', url: 'https://www.atlascines.com/' },
  { id: 'adrogue', name: 'Cinema Adrogué', url: 'https://www.cinemaadrogue.com/' }
];
const chainNow = () => CHAINS.find(c => c.id === LS.get('chain', 'cinemark')) || CHAINS[0];
const EXTRA_VIDS = {};   // videos sueltos (tráileres de la cartelera) para el reproductor
// Tráiler oficial priorizando español latino (es-MX); si no hay, español de España y por último el original.
async function latinTrailer(id) {
  const pick = list => {
    const yt = (list || []).filter(v => v.site === 'YouTube' && /trailer|teaser/i.test(v.type));
    return yt.find(v => v.official && v.type === 'Trailer') || yt.find(v => v.type === 'Trailer') || yt[0];
  };
  for (const [lang, label] of [['es-MX', 'Español latino'], ['es-ES', 'Español'], ['en-US', 'Idioma original']]) {
    const r = await tmdb(`/movie/${id}/videos`, { language: lang });
    const v = pick(r.results);
    if (v) return { key: v.key, label, name: v.name };
  }
  return null;
}
function carteleraCard(m) {
  return `<article class="cart-card">
    <button class="cart-poster" data-movie="${m.id}">${img(TMDB_IMG(m.poster_path), m.title)}${m.vote_average ? `<span class="rate">★ ${m.vote_average.toFixed(1)}</span>` : ''}</button>
    <div class="cart-info"><h3>${esc(m.title)}</h3><small>${m.release_date ? 'Estreno ' + fmtDate(m.release_date) : ''}</small>
      <button class="btn cart-tr" data-ctr="${m.id}" data-title="${esc(m.title)}"><svg viewBox="0 0 24 24"><path d="M7 4.5l13 7.5-13 7.5z"/></svg>Tráiler</button>
      <button class="btn ghost cart-fn" data-cfn="${m.id}">📍 Ver funciones cerca</button></div>
  </article>`;
}
async function playCarteleraTrailer(id, title, btn) {
  btn.disabled = true; const old = btn.innerHTML; btn.textContent = 'Buscando…';
  try {
    const t = await latinTrailer(id);
    if (!t) return toast('Esta película todavía no tiene tráiler publicado');
    EXTRA_VIDS[t.key] = { vid: t.key, title: `${title} — ${t.name}`, desc: '', date: Date.now(), ch: 'TMDB', kind: 'tr', label: 'Tráiler · ' + t.label, type: null };
    if (t.label !== 'Español latino') toast(`No hay tráiler en español latino: se muestra en ${t.label.toLowerCase()}`);
    openTrailer(t.key);
  } catch (e) { DIAG.add('tráiler cartelera', e.message); toast('No pude cargar el tráiler'); }
  finally { btn.disabled = false; btn.innerHTML = old; }
}
/* Cines cercanos: OpenStreetMap (Overpass) + ubicación aproximada del teléfono.
   Las funciones se ven en la página de cada cine, abierta dentro de Critic. */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
function chainFor(name) {
  const n = (name || '').toLowerCase();
  if (/cinemark|hoyts/.test(n)) return CHAINS.find(c => c.id === 'cinemark');
  if (/cin[eé]polis|village/.test(n)) return CHAINS.find(c => c.id === 'cinepolis');
  if (/imax|showcase/.test(n)) return CHAINS.find(c => c.id === 'showcase');
  if (/cinemacenter|cinema center/.test(n)) return CHAINS.find(c => c.id === 'cinemacenter');
  if (/atlas/.test(n)) return CHAINS.find(c => c.id === 'atlas');
  if (/adrogu/.test(n)) return CHAINS.find(c => c.id === 'adrogue');
  return null;
}
function distKm(a, b) {
  const R = 6371, r = x => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
let LOC = null;   // { lat, lon, at } solo en memoria
async function myLocation() {
  if (LOC && Date.now() - LOC.at < 15 * 60e3) return LOC;
  let p;
  if (Native.available) p = await Native.call('location.get', {}, 25000);
  else p = await new Promise((res, rej) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(x => res({ lat: x.coords.latitude, lon: x.coords.longitude }), () => rej(new Error('Sin permiso de ubicación')), { timeout: 15000, maximumAge: 900000 }) : rej(new Error('Ubicación no disponible')));
  LOC = { lat: p.lat, lon: p.lon, at: Date.now() };
  return LOC;
}
// 1) Lista de cines de Argentina incluida en la app (la arma GitHub Actions al compilar desde OpenStreetMap).
let BUNDLED = null;
async function bundledCinemas() {
  if (BUNDLED) return BUNDLED;
  try {
    const r = await fetch('cines.json', { cache: 'no-cache' });
    const d = r.ok ? await r.json() : null;
    BUNDLED = (d && d.cines || []).filter(c => !/cerrad|closed/i.test(c.n)).map(c => ({ name: c.n, brand: c.b || '', lat: c.lat, lon: c.lon, addr: c.a || '', web: safeUrl(c.w || '') }));
  } catch { BUNDLED = []; }
  return BUNDLED;
}
// 2) Respaldo: consulta en vivo a OpenStreetMap. Acepta JSON o XML y prueba varios servidores.
function parseOverpass(text) {
  const t = (text || '').trim();
  if (t.startsWith('{')) {
    return (JSON.parse(t).elements || []).map(e => ({ tags: e.tags || {}, lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon }));
  }
  const doc = new DOMParser().parseFromString(t, 'application/xml');
  const els = [...doc.querySelectorAll('osm > node, osm > way, osm > relation')];
  if (!els.length) throw new Error((doc.querySelector('p, remark')?.textContent || 'Respuesta inválida del servidor de mapas').trim().slice(0, 120));
  return els.map(e => {
    const tags = {}; e.querySelectorAll('tag').forEach(x => { tags[x.getAttribute('k')] = x.getAttribute('v'); });
    const c = e.querySelector('center') || e;
    return { tags, lat: parseFloat(c.getAttribute('lat')), lon: parseFloat(c.getAttribute('lon')) };
  });
}
async function liveCinemas(loc) {
  const key = loc.lat.toFixed(2) + ',' + loc.lon.toFixed(2);
  const cache = LS.get('cines', null);
  if (cache && cache.key === key && Date.now() - cache.at < 7 * 864e5) return cache.list;
  const q = `[out:json][timeout:25];(node["amenity"="cinema"](around:30000,${loc.lat},${loc.lon});way["amenity"="cinema"](around:30000,${loc.lat},${loc.lon}););out center tags 80;`;
  let els = null, last;
  for (const base of OVERPASS) {
    try { els = parseOverpass(await get(base + '?data=' + encodeURIComponent(q))); break; }
    catch (e) { last = e; DIAG.add('OpenStreetMap', `${new URL(base).host}: ${e.message}`); }
  }
  if (!els) throw new Error('Los servidores de mapas no respondieron. Probá en un rato');
  const list = els.map(e => {
    const t = e.tags, name = t.name || t.brand;
    if (!name || e.lat == null || isNaN(e.lat) || /cerrad|closed/i.test(name) || t.disused === 'yes') return null;
    const addr = [t['addr:street'] && (t['addr:street'] + (t['addr:housenumber'] ? ' ' + t['addr:housenumber'] : '')), t['addr:city']].filter(Boolean).join(', ');
    return { name, brand: t.brand || t.operator || '', lat: e.lat, lon: e.lon, addr, web: safeUrl(t.website || t['contact:website'] || '') };
  }).filter(Boolean);
  LS.set('cines', { key, at: Date.now(), list });
  return list;
}
async function nearbyCinemas(loc) {
  const all = await bundledCinemas();
  if (all.length) return all;
  return liveCinemas(loc);
}
function showtimesUrl(c, title) {
  const ch = chainFor(c.name + ' ' + c.brand);
  if (c.web && /^https:/.test(c.web)) return c.web;
  if (ch) return ch.url;
  return 'https://www.google.com/search?q=' + encodeURIComponent(`${c.name} ${title} funciones`);
}
function openInApp(url) {
  if (Native.available) Native.call('openInApp', { url }).catch(e => toast(e.message));
  else window.open(url, '_blank', 'noopener');
}
async function openShowtimes(id, replay = false) {
  const m = (S.cartelera || []).find(x => String(x.id) === String(id)); if (!m) return;
  const tok = sheetScreen(() => openShowtimes(id, true), replay);
  drawSheet(`<div class="d-pad" style="padding-top:calc(70px + var(--safe-top))">
    <div class="st-head"><div class="st-poster">${img(TMDB_IMG(m.poster_path), m.title)}</div>
      <div><h2>${esc(m.title)}</h2><small>${m.release_date ? 'Estreno ' + fmtDate(m.release_date) : ''}</small>
      <button class="btn cart-tr" data-ctr="${m.id}" data-title="${esc(m.title)}"><svg viewBox="0 0 24 24"><path d="M7 4.5l13 7.5-13 7.5z"/></svg>Tráiler</button></div></div>
    <h2 class="sec">Cines cerca tuyo</h2>
    <div id="stList"><div class="cmt-empty">Buscando tu ubicación…</div></div>
    <div class="foot">Cines: © colaboradores de OpenStreetMap. Tu ubicación aproximada solo se usa para ordenar los cines por cercanía. Los horarios se ven en la página de cada cine.</div></div>`);
  const out = h => { if (sheetLive(tok) && $('#stList')) $('#stList').innerHTML = h; };
  try {
    const loc = await myLocation();
    out('<div class="cmt-empty">Buscando cines cercanos…</div>');
    const list = (await nearbyCinemas(loc)).map(c => ({ ...c, km: distKm(loc, c) })).sort((a, b) => a.km - b.km).slice(0, 15);
    if (!list.length) return out('<div class="empty"><div class="big">🎬</div><h3>No encontramos cines cerca</h3>Probá de nuevo más tarde.</div>');
    S.stCines = list;
    out(list.map((c, i) => `<button class="st-cine" data-stc="${i}" data-title="${esc(m.title)}">
      <div><b>${esc(c.name)}</b><small>${esc(c.addr || chainFor(c.name + ' ' + c.brand)?.name || '')}</small></div>
      <span class="st-km">${c.km < 1 ? Math.round(c.km * 1000) + ' m' : c.km.toFixed(1) + ' km'}</span>
      <span class="st-go">Ver funciones ›</span></button>`).join(''));
  } catch (e) {
    DIAG.add('cines cercanos', e.message);
    out(`<div class="empty"><div class="big">📍</div><h3>${/permiso/i.test(e.message) ? 'Necesitamos tu ubicación' : 'No pude buscar cines'}</h3>${esc(e.message)}.<div class="btns"><button class="btn" data-retry>Reintentar</button></div></div>`);
  }
}
function needKey(what) {
  return `<div class="empty"><div class="big">🎬</div><h3>Falta conectar TMDB</h3>
    <p>${esc(what)} sale de la base oficial de TMDB (la misma que usan JustWatch y muchas apps). La clave es gratis.</p>
    <div class="btns"><a class="btn" href="https://www.themoviedb.org/settings/api">Conseguir clave</a><button class="btn ghost" data-open="settings">Pegar clave</button></div></div>`;
}
// Estado sin notas: carga (primera vez) o error con botón para reintentar, nunca carga infinita
function newsState(n = 6) {
  if (!S.newsTried) return skeleton(n);
  return `<div class="empty"><div class="big">📡</div><h3>No pudimos traer noticias</h3><p>${navigator.onLine === false ? 'Estás sin conexión.' : 'Ninguna fuente respondió.'} Revisá tu conexión y probá de nuevo.</p><div class="btns"><button class="btn" data-retry>Reintentar</button></div></div>`;
}
const skeleton = n => Array.from({ length: n }, () => '<div class="news"><div class="thumb sk"></div><div style="flex:1"><div class="sk" style="height:12px;width:40%;margin:6px 0"></div><div class="sk" style="height:14px;margin:8px 0"></div><div class="sk" style="height:14px;width:70%"></div></div></div>').join('');

/* ---------- Vistas ---------- */
const V = $('#view');
const views = {
  async noticias(rid) {
    const f = S.filter.news = 'all';   // sin filtro por medio: el feed muestra todas las fuentes
    // Destacadas: las primeras notas con imagen. No se repiten en la lista de abajo.
    const heroNews = S.news.filter(n => n.image).slice(0, 6);
    const heroIds = new Set(heroNews.map(n => n.id));
    const newsHero = () => heroHTML(heroNews.map(n => ({ img: n.image, kick: n.src, title: showTitle(n), sub: ago(n.date), attr: `data-news="${n.id}" data-nid="${n.id}"` })));
    const list = S.news.filter(n => (f === 'all' || n.src === f) && !heroIds.has(n.id));
    S.feedList = list;
    V.innerHTML = `<div id="heroBox">${hasTmdb() ? '<div class="hero sk"></div>' : newsHero()}</div><div id="stripBox"></div>
      <div id="newsBox" class="feed">${S.news.length ? feedHTML(list, f) : newsState(6)}</div>` + foot();
    // Primero se traducen las destacadas, después la lista
    translateList([...heroNews, ...list.slice(0, 40)]);
    feedSig = [S.ytTr.length, S.cs.length, S.sc.length].join('/');
    const repaint = () => { if (rid === S.rid) paintTrailers(); };
    loadYtTrailers(false).then(repaint).catch(e => DIAG.add('tráilers', e.message));
    loadCS(false).then(repaint).catch(e => DIAG.add('CriticSight', e.message));
    loadSC(false).then(repaint).catch(e => DIAG.add('SensaCine (YouTube)', e.message));
    if (!hasTmdb()) return startHero();
    const [np, up] = await Promise.all([nowPlaying().catch(e => (DIAG.add('TMDB', e.message), [])), upcoming().catch(() => [])]);
    if (rid !== S.rid || !$('#heroBox')) return;
    const slides = np.filter(m => m.backdrop_path).slice(0, 7);
    $('#heroBox').innerHTML = slides.length ? heroHTML(slides.map(m => ({ img: TMDB_IMG(m.backdrop_path, 'w1280'), kick: 'En cines', title: m.title, sub: `★ ${m.vote_average?.toFixed(1) || '–'} · ${fmtDate(m.release_date)}`, attr: `data-movie="${m.id}"` }))) : newsHero();
    // Si arriba quedaron películas (no notas), la lista vuelve a mostrar todas las notas
    if (slides.length && S.news.length) {
      const full = S.news.filter(n => f === 'all' || n.src === f);
      S.feedList = full;
      $('#newsBox').innerHTML = feedHTML(full, f);
      translateList(full.slice(0, 40));
    }
    if (up.length) $('#stripBox').innerHTML = `<h2 class="sec">Próximos estrenos <small>${esc(CFG.region)}</small></h2><div class="strip">${up.slice(0, 15).map(m => posterCard(m)).join('')}</div>`;
    startHero();
  },
  async cartelera(rid) {
    V.innerHTML = `<h2 class="sec">Cartelera <small>Argentina</small></h2>
      <p class="note">Tocá "Ver funciones cerca" para ver los cines más cercanos y sus horarios.</p>
      <div class="cart-list" id="cartBox">${hasTmdb() ? '<div class="cart-card"><div class="cart-poster sk"></div><div class="cart-info"><div class="sk" style="height:60px"></div></div></div>'.repeat(4) : ''}</div>
      <div class="foot">Películas y tráileres: TMDB. Cines: OpenStreetMap.</div>`;
    if (!hasTmdb()) { $('#cartBox').innerHTML = `<div class="empty"><div class="big">🎬</div><h3>Cartelera no disponible</h3>Falta configurar la clave de TMDB en la compilación de la app.</div>`; return; }
    try {
      const list = await nowPlaying();
      if (rid !== S.rid) return;
      S.cartelera = list;
      $('#cartBox').innerHTML = list.length ? list.map(carteleraCard).join('') : '<div class="empty">No hay películas en cartelera por ahora.</div>';
    } catch (e) { if (rid === S.rid) $('#cartBox').innerHTML = errBox('No pude cargar la cartelera', e); }
  },
  async cines(rid) {
    if (!hasTmdb()) { V.innerHTML = needKey('La cartelera y los próximos estrenos'); return; }
    const mode = S.filter.cines;
    V.innerHTML = `<h2 class="sec">${mode === 'now' ? 'En cartelera' : 'Próximamente'} <small>${esc(CFG.region)}</small></h2>
      <div class="chips"><button class="chip ${mode === 'now' ? 'on' : ''}" data-cines="now">En cartelera</button><button class="chip ${mode === 'up' ? 'on' : ''}" data-cines="up">Próximos estrenos</button></div>
      <div class="grid" id="cg">${'<div class="poster"><div class="pimg sk"></div></div>'.repeat(9)}</div>`;
    try {
      const list = mode === 'now' ? await nowPlaying() : await upcoming();
      if (rid !== S.rid) return;
      $('#cg').innerHTML = list.map(m => posterCard(m)).join('') || '<div class="empty">Sin datos.</div>';
      const relNews = S.news.filter(n => /estreno|taquilla|box office|cartelera|opening weekend/i.test(n.title)).slice(0, 8);
      if (relNews.length) V.insertAdjacentHTML('beforeend', `<h2 class="sec">Taquilla y estrenos</h2>${relNews.map(newsRow).join('')}`);
      translateList(relNews);
    } catch (e) { if (rid === S.rid) $('#cg').innerHTML = errBox('No pude cargar la cartelera', e); }
  },
  async plataformas(rid) {
    if (!hasTmdb()) { V.innerHTML = needKey('Los estrenos en plataformas (datos de JustWatch)'); return; }
    V.innerHTML = `<h2 class="sec">Estrenos en plataformas <small>${esc(CFG.region)}</small></h2>
      <p class="note">Películas recientes que ya están en streaming. Disponibilidad: JustWatch.</p>
      <div class="chips" id="pchips"><span class="chip sk" style="width:90px">&nbsp;</span><span class="chip sk" style="width:90px">&nbsp;</span></div>
      <div class="grid" id="pg">${'<div class="poster"><div class="pimg sk"></div></div>'.repeat(9)}</div>`;
    try {
      const provs = await providersList();
      if (rid !== S.rid) return;
      const cur = S.filter.prov;
      $('#pchips').innerHTML = `<button class="chip ${!cur ? 'on' : ''}" data-prov="">Todas</button>` + provs.map(p => `<button class="chip ${cur == p.provider_id ? 'on' : ''}" data-prov="${p.provider_id}"><img src="${TMDB_IMG(p.logo_path, 'w92')}" alt="">${esc(p.provider_name)}</button>`).join('');
      const list = await streamingNew(cur);
      if (rid !== S.rid) return;
      $('#pg').innerHTML = list.map(m => posterCard(m)).join('') || '<div class="empty">Sin resultados para esta plataforma.</div>';
      const sn = S.news.filter(n => classify(n).stream).slice(0, 10);
      if (sn.length) V.insertAdjacentHTML('beforeend', `<h2 class="sec">Novedades streaming</h2>${sn.map(newsRow).join('')}`);
      translateList(sn);
    } catch (e) { if (rid === S.rid) $('#pg').innerHTML = errBox('No pude cargar plataformas', e); }
  },
  async trailers(rid) {
    if (!hasTmdb() && !CFG.channels.length) { V.innerHTML = needKey('Los tráilers oficiales en español latino'); return; }
    const f = S.filter.trailer;
    V.innerHTML = `<h2 class="sec">Tráilers oficiales <small>español latino</small></h2>
      <p class="note">Tráilers oficiales de los estrenos, subtitulados o doblados para Latinoamérica. El reproductor usa la máxima calidad disponible (hasta 4K).</p>
      <div class="chips"><button class="chip ${f === 'all' ? 'on' : ''}" data-ftr="all">Todos</button><button class="chip ${f === 'sub' ? 'on' : ''}" data-ftr="sub">Subtitulados</button><button class="chip ${f === 'dub' ? 'on' : ''}" data-ftr="dub">Doblados</button><button class="chip ${f === 'k4' ? 'on' : ''}" data-ftr="k4">4K</button></div>
      <div class="vgrid" id="tg">${S.trailers.length ? '' : '<div class="vid"><div class="frame sk"></div></div>'.repeat(3)}</div>`;
    const paint = () => {
      const list = S.trailers.filter(v => f === 'all' || (f === 'k4' ? v.k4 : v.kind === f));
      $('#tg').innerHTML = list.slice(0, 60).map(videoCard).join('') || '<div class="empty">No hay tráilers con ese filtro todavía.</div>';
    };
    if (S.trailers.length) paint();
    try {
      await loadTrailers();
      const extra = await extraChannelVideos().catch(() => []);
      extra.forEach(v => { if (!S.trailers.find(t => t.key === v.vid)) S.trailers.push({ key: v.vid, name: v.title, kind: /doblad|latino/i.test(v.title) ? 'dub' : 'sub', k4: /4k/i.test(v.title), date: v.date, movie: null, title: v.title, vid: v.vid }); });
      if (rid === S.rid) paint();
    } catch (e) { if (rid === S.rid && !S.trailers.length) $('#tg').innerHTML = errBox('No pude cargar tráilers', e); }
  },
  async rumores() {
    const list = S.news.filter(n => classify(n).rumor);
    V.innerHTML = `<h2 class="sec">Rumores y negociaciones</h2>
      <div class="rumor-banner">⚠️ <div>Información no confirmada oficialmente: rumores, filtraciones y negociaciones en curso según medios de la industria (Deadline, Variety, THR…). Tomala con pinzas.</div></div>
      ${S.news.length ? newsList(list, 'Todavía no hay rumores en las fuentes.') : newsState(5)}` + foot();
    translateList(list);
  },
  async criticas() {
    const list = S.news.filter(n => classify(n).review);
    V.innerHTML = `<h2 class="sec">Críticas</h2><p class="note">Micropsia (Diego Lerer), RogerEbert.com, Variety, IndieWire, Espinof y más.</p>
      ${S.news.length ? newsList(list, 'Todavía no hay críticas en las fuentes.') : newsState(5)}` + foot();
    translateList(list);
  },
  async criticsight(rid) {
    V.innerHTML = `<h2 class="sec">CriticSight <small>YouTube</small></h2>
      <p class="note">Las reseñas y noticias más recientes de CriticSight Oficial.</p>
      <div class="vgrid" id="csg">${S.cs.length ? S.cs.map(videoCard).join('') : '<div class="vid"><div class="frame sk"></div></div>'.repeat(3)}</div>
      <div class="btns"><a class="btn ghost" href="https://www.youtube.com/channel/${CRITICSIGHT.id}">Abrir canal en YouTube</a></div>`;
    try { await loadCS(); if (rid === S.rid) $('#csg').innerHTML = S.cs.map(videoCard).join('') || '<div class="empty">Sin videos.</div>'; }
    catch (e) { if (rid === S.rid && !S.cs.length) $('#csg').innerHTML = errBox('No pude cargar el canal', e); }
  }
};
function errBox(title, e, retry = true) {
  DIAG.add(title, e && e.message);
  return `<div class="empty"><div class="big">⚠️</div><h3>${esc(title)}</h3><p>${navigator.onLine === false ? 'Estás sin conexión.' : esc((e && e.message) || 'Error desconocido')}</p>${retry ? '<div class="btns"><button class="btn" data-retry>Reintentar</button></div>' : ''}</div>`;
}
function foot() { return `<div class="foot">Fuentes: ${FEEDS.map(f => esc(f.name)).join(' · ')} · TMDB · JustWatch · IMDb · YouTube<br>Traducción automática al español.</div>`; }
function heroHTML(slides) {
  if (!slides.length) return '';
  return `<section class="hero"><div class="hero-track" id="heroT">${slides.map(s => `<button class="hero-slide" ${s.attr}>${img(s.img, s.title)}<div class="hero-cap"><span class="kick">${esc(s.kick)}</span><h3 class="nt">${esc(s.title)}</h3><p>${esc(s.sub)}</p></div></button>`).join('')}</div><div class="dots" id="heroD">${slides.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div></section>`;
}
let heroTimer;
window.addEventListener('resize', () => {
  const t = $('#heroT'), d = $('#heroD'); if (!t || !d) return;
  const i = Math.max(0, [...d.children].findIndex(x => x.classList.contains('on')));
  t.scrollTo({ left: i * t.clientWidth, behavior: 'auto' });
});
function startHero() {
  clearInterval(heroTimer);
  const t = $('#heroT'), d = $('#heroD'); if (!t) return;
  const n = t.children.length; let i = 0;
  const mark = () => { i = Math.round(t.scrollLeft / t.clientWidth); [...d.children].forEach((x, k) => x.classList.toggle('on', k === i)); };
  t.addEventListener('scroll', () => { clearTimeout(t._s); t._s = setTimeout(mark, 80); }, { passive: true });
  heroTimer = setInterval(() => { if (!document.body.contains(t)) return clearInterval(heroTimer); i = (i + 1) % n; t.scrollTo({ left: i * t.clientWidth, behavior: 'smooth' }); }, 5500);
}

// Cada render tiene un número: una carga que termina tarde no escribe sobre otra pestaña.
async function render() {
  const rid = S.rid = (S.rid || 0) + 1;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
  V.style.animation = 'none'; void V.offsetWidth; V.style.animation = '';
  try { await views[S.tab](rid); }
  catch (e) { DIAG.add('pantalla ' + S.tab, e.message); if (rid === S.rid) V.innerHTML = errBox('Algo salió mal en esta sección', e); }
}

/* ---------- Hoja de detalle ---------- */
const sheet = $('#sheet'), sb = $('#sheetBody');
const closeBtn = '<button class="sheet-close" data-close><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>';
/* Navegación de la hoja por niveles: nota → película → actor; "atrás" vuelve al nivel anterior.
   Cada pantalla recibe un token; si el usuario cierra o navega mientras algo carga, ese resultado se descarta. */
const SHEET = { tok: 0, stack: [], skipPop: 0 };
function sheetScreen(replay, isReplay) {
  if (!isReplay) { SHEET.stack.push(replay); history.pushState({ sheet: SHEET.stack.length }, ''); }
  return ++SHEET.tok;
}
const sheetLive = tok => tok === SHEET.tok && sheet.classList.contains('open');
function drawSheet(html, withClose = true) {
  sheet.style.transform = ''; sheet.style.transition = '';
  sb.innerHTML = (withClose ? closeBtn : '') + html; sheet.scrollTop = 0;
  sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false');
}
function closeSheet() {
  SHEET.tok++; SHEET.stack = [];
  setKeepOn(!!MP.state && PLAYER.playing); sheet.classList.remove('open'); sheet.setAttribute('aria-hidden', 'true');
  setTimeout(() => { if (!sheet.classList.contains('open')) sb.innerHTML = ''; }, 400);
}
window.addEventListener('popstate', () => {
  if (SHEET.skipPop) { SHEET.skipPop--; return; }       // "atrás" provocado por la propia app (cerrar reproductor)
  if (document.fullscreenElement) { document.exitFullscreen?.(); }
  if (MP.state === 'full') { mpMinimize(); return; }  // atrás con el tráiler abierto = minirreproductor
  if (sheet.classList.contains('open')) {
    SHEET.stack.pop();
    const prev = SHEET.stack[SHEET.stack.length - 1];
    if (prev) { try { prev(); } catch (e) { DIAG.add('navegación', e.message); closeSheet(); } }
    else closeSheet();
  }
});
const back = () => history.back();

/* ---------- Comentarios propios ----------
   Se guardan como issues del repo Critic en GitHub. El inicio de sesión usa el servicio
   gratuito de utterances (no hay servidor ni base de datos propios). */
const GH_REPO = 'demarext-vorder/Critic', GH_API = 'https://api.github.com', UT_API = 'https://api.utteranc.es';
const APP_URL = 'https://appassets.androidplatform.net/assets/index.html';
// Pedido HTTP para comentarios. En la app lo hace Android (agrega el token guardado cifrado si auth=true);
// en el navegador de desarrollo usa fetch común.
function nreq(method, url, headers = {}, body = null, auth = false) {
  if (Secrets.native) return Native.call('req', { method, url, headers, body, auth }, 35000).catch(e => ({ status: 0, text: e.message }));
  if (auth && LS.get('ghToken', null)) headers = Object.assign({}, headers, { Authorization: 'token ' + LS.get('ghToken', null) });
  return fetch(url, { method, headers, body }).then(async r => ({ status: r.status, text: await r.text() })).catch(e => ({ status: 0, text: String(e) }));
}
const GH = {
  get token() { return Secrets.gh; },   // solo indica si hay sesión; el token real no está en la página
  get user() { return LS.get('ghUser', null); },
  async api(path, method = 'GET', body = null) {
    const h = { Accept: 'application/vnd.github+json' };
    if (body) h['Content-Type'] = 'application/json';
    const r = await nreq(method, GH_API + path, h, body ? JSON.stringify(body) : null, this.token);
    if (r.status === 401 && this.token) { await this.logout(false); if (method === 'GET') return this.api(path, method, body); }
    let data = null; try { data = JSON.parse(r.text); } catch {}
    return { status: r.status, data };
  },
  login() { location.href = UT_API + '/authorize?' + new URLSearchParams({ redirect_uri: APP_URL }); },
  async finishLogin(session) {
    if (Secrets.native) {
      await Native.call('gh.login', { session }, 30000);
      Secrets.gh = true;
    } else {
      const r = await nreq('POST', UT_API + '/token', { 'Content-Type': 'application/json' }, JSON.stringify(session));
      if (r.status !== 200) throw new Error('No se pudo validar la sesión');
      LS.set('ghToken', JSON.parse(r.text)); Secrets.gh = true;
    }
    const u = await this.api('/user');
    if (u.status !== 200) throw new Error('No se pudo leer tu usuario');
    LS.set('ghUser', { login: u.data.login, avatar: u.data.avatar_url });
  },
  async logout(msg = true) {
    LS.del('ghToken'); LS.del('ghUser');
    try { await Secrets.set('gh', null); } catch {}
    Secrets.gh = false;
    if (msg) toast('Sesión cerrada');
  }
};
const issueTerm = n => 'Critic · ' + n.id;
async function findIssue(n) {
  const map = LS.get('issues', {});
  if (map[n.id]) return map[n.id];
  const q = `"${issueTerm(n)}" type:issue in:title repo:${GH_REPO}`;
  const r = await GH.api('/search/issues?q=' + encodeURIComponent(q));
  if (r.status !== 200) throw new Error('GitHub no respondió (' + r.status + ')');
  // Si por una carrera existieran varios hilos, todos usan siempre el más antiguo.
  const want = issueTerm(n).toLowerCase();
  const hits = (r.data.items || []).filter(i => i.title.trim().toLowerCase() === want).sort((a, b) => a.number - b.number);
  if (hits[0]) { map[n.id] = hits[0].number; LS.set('issues', map); }
  return hits[0] ? hits[0].number : null;
}
// Evita crear dos hilos para la misma nota si se publica dos veces seguidas
const ISSUE_LOCK = {};
function ensureIssue(n) {
  if (ISSUE_LOCK[n.id]) return ISSUE_LOCK[n.id];
  return (ISSUE_LOCK[n.id] = (async () => {
    let num = await findIssue(n);
    if (num) return num;
    const body = JSON.stringify({ title: issueTerm(n), body: `# ${n.tTitle || n.title}\n\n${n.src} · ${n.link}` });
    const r = await nreq('POST', `${UT_API}/repos/${GH_REPO}/issues?label=comentarios`, { 'Content-Type': 'application/json', Accept: 'application/vnd.github+json' }, body, true);
    if (r.status === 401) { await GH.logout(false); throw new Error('La sesión venció, volvé a publicar'); }
    if (r.status !== 201) throw new Error('No se pudo crear el hilo (' + r.status + ')');
    num = JSON.parse(r.text).number;
    const map = LS.get('issues', {}); map[n.id] = num; LS.set('issues', map);
    return num;
  })().finally(() => { delete ISSUE_LOCK[n.id]; }));
}
function commentHTML(c) {
  return `<div class="cmt"><img class="cmt-av" src="${esc(c.user.avatar_url)}&s=80" alt=""><div class="cmt-b"><div class="cmt-h"><b>${esc(c.user.login)}</b><span>${ago(new Date(c.created_at).getTime())}</span></div><div class="cmt-t">${esc(c.body)}</div></div></div>`;
}
function composerHTML() {
  const u = GH.user;
  return `<div class="composer">
    ${u ? `<img class="cmt-av" src="${esc(u.avatar)}&s=80" alt="">` : `<span class="cmt-av blank">${ICO.cmt}</span>`}
    <div class="composer-b"><textarea id="cmtTxt" rows="1" placeholder="Escribí un comentario…" enterkeyhint="send"></textarea>
    <div class="composer-f"><small>${u ? `Comentás como <b>${esc(u.login)}</b> · <a href="#" id="ghOut">Salir</a>` : 'Al publicar te pedimos entrar con GitHub (una sola vez)'}</small>
    <button class="pub" id="cmtPub">Publicar</button></div></div></div>`;
}
async function mountComments(n) {
  const box = $('#cmts'); if (!box) return;
  box.innerHTML = `<div id="cmtList" class="cmt-list"><div class="cmt-empty">Cargando comentarios…</div></div>${composerHTML()}`;
  const ta = $('#cmtTxt');
  const draft = LS.get('draft');
  if (draft && draft.id === n.id) ta.value = draft.text;
  let dT;
  ta.addEventListener('input', () => {
    ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 180) + 'px';
    clearTimeout(dT); dT = setTimeout(() => { const v = ta.value.trim(); if (v) LS.set('draft', { id: n.id, text: ta.value, auto: false }); else LS.del('draft'); }, 600);
  });
  $('#cmtPub').onclick = () => publishComment(n);
  if ($('#ghOut')) $('#ghOut').onclick = async e => { e.preventDefault(); await GH.logout(); mountComments(n); };
  loadComments(n);
  if (draft && draft.id === n.id && draft.auto && GH.token) { LS.set('draft', { ...draft, auto: false }); publishComment(n); }
}
async function loadComments(n) {
  const list = $('#cmtList'); if (!list) return;
  try {
    const num = await findIssue(n);
    if (!num) { list.innerHTML = '<div class="cmt-empty">Todavía no hay comentarios. ¡Sé el primero!</div>'; return; }
    // Paginación: hasta 10 páginas de 100 comentarios
    let all = [];
    for (let page = 1; page <= 10; page++) {
      const r = await GH.api(`/repos/${GH_REPO}/issues/${num}/comments?per_page=100&page=${page}`);
      if (r.status !== 200) throw new Error('GitHub no respondió (' + r.status + ')');
      all = all.concat(r.data || []);
      if (!r.data || r.data.length < 100) break;
    }
    if ($('#cmtList') !== list) return;
    list.innerHTML = all.length ? all.map(commentHTML).join('') : '<div class="cmt-empty">Todavía no hay comentarios. ¡Sé el primero!</div>';
  } catch (e) { list.innerHTML = `<div class="cmt-empty">No pude cargar los comentarios. ${esc(e.message)}</div>`; }
}
async function publishComment(n) {
  const ta = $('#cmtTxt'), btn = $('#cmtPub'); if (!ta) return;
  const text = ta.value.trim();
  if (!text) { ta.focus(); return; }
  if (!GH.token) { LS.set('draft', { id: n.id, text, auto: true }); LS.set('lastNews', n.id); toast('Entrá con tu cuenta de GitHub para publicar'); return setTimeout(() => GH.login(), 600); }
  if (text.length > 4000) { toast('El comentario es demasiado largo (máx. 4000 caracteres)'); return; }
  // Mismo texto en la misma nota hace menos de 1 minuto = publicación repetida por error
  const last = LS.get('lastPost', null);
  if (last && last.id === n.id && last.h === hash(text) && Date.now() - last.at < 60e3) { toast('Ese comentario ya se publicó'); return; }
  if (btn.disabled) return;
  btn.disabled = true; btn.textContent = 'Publicando…';
  try {
    const num = await ensureIssue(n);
    const c = await GH.api(`/repos/${GH_REPO}/issues/${num}/comments`, 'POST', { body: text });
    if (c.status === 403) throw new Error('Falta instalar utterances en el repo Critic');
    if (c.status !== 201) throw new Error('GitHub respondió ' + c.status);
    LS.del('draft'); LS.set('lastPost', { id: n.id, h: hash(text), at: Date.now() }); ta.value = ''; ta.style.height = '';
    const list = $('#cmtList');
    if (list) { if (list.querySelector('.cmt-empty')) list.innerHTML = ''; list.insertAdjacentHTML('beforeend', commentHTML(c.data)); }
    toast('Comentario publicado');
  } catch (e) { DIAG.add('comentarios', e.message); toast(e.message); }
  finally { btn.disabled = false; btn.textContent = 'Publicar'; }
}

async function openNews(id, toComments = false, replay = false) {
  const n = S.news.find(x => x.id === id); if (!n) return;
  LS.set('lastNews', id);
  const tok = sheetScreen(() => openNews(id, false, true), replay);
  const full = !CFG.translate || n.lang !== 'en' ? n.link : trUrl(n.link);
  drawSheet(`<div class="article"><div class="article-img">${img(n.image, n.title)}</div><div class="d-pad">
    <div class="meta" style="margin-top:14px"><span class="src">${esc(n.src)}</span><span>${n.date ? new Date(n.date).toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' }) : ''}</span>${newsBadges(n)}</div>
    <h1 class="nt">${esc(showTitle(n))}</h1><div class="sum ns">${esc(showSum(n))}</div>
    <a class="read-link" href="${esc(full)}">Nota completa <svg viewBox="0 0 24 24"><path d="M7 17L17 7M9 7h8v8"/></svg></a>
    ${actionBar(n)}
    <div id="relMovie"></div>
    <h2 class="sec" id="cmtTitle">Comentarios</h2>
    <div id="cmts" class="cmts"></div></div></div>`);
  sb.querySelector('.article').dataset.nid = n.id;
  mountComments(n);
  if (toComments) setTimeout(() => { $('#cmtTitle')?.scrollIntoView({ behavior: 'smooth' }); $('#cmtTxt')?.focus(); }, 350);
  if (n.lang === 'en' && !n.tTitle && CFG.translate) {
    try {
      n.tTitle = await translate(n.title); n.tSummary = await translate(n.summary);
      if (sheetLive(tok)) { sb.querySelector('.nt').textContent = n.tTitle; sb.querySelector('.ns').textContent = n.tSummary; }
    } catch (e) { DIAG.add('traducción', e.message); }
  }
  // Intenta vincular la nota con una película (para ver ficha, tráiler y filmografía)
  if (hasTmdb()) {
    const m = (n.title.match(/[‘'"“«]([^’'"”»]{2,60})[’'"”»]/) || [])[1];
    if (m) try {
      const r = await tmdb('/search/movie', { query: m, region: CFG.region });
      const hit = (r.results || [])[0];
      if (hit && sheetLive(tok) && $('#relMovie')) $('#relMovie').innerHTML = `<h2 class="sec">Película relacionada</h2><div class="strip">${posterCard(hit)}</div>`;
    } catch {}
  }
}

async function openMovie(id, replay = false) {
  if (!hasTmdb()) return toast('Conectá TMDB en Ajustes para ver fichas');
  const tok = sheetScreen(() => openMovie(id, true), replay);
  drawSheet(`<div class="d-hero sk"></div><div class="d-pad"><div class="sk" style="height:30px;width:60%;margin:20px 0"></div><div class="sk" style="height:80px"></div></div>`);
  try {
    const m = await tmdb(`/movie/${id}`, { append_to_response: 'credits,videos,release_dates,external_ids,similar,watch/providers', include_video_language: 'es,en,null' });
    let overview = m.overview;
    if (!overview) { const en = await tmdb(`/movie/${id}`, { language: 'en-US' }); overview = en.overview ? await translate(en.overview).catch(() => en.overview) : ''; }
    const rd = (m.release_dates?.results || []).find(r => r.iso_3166_1 === CFG.region);
    const local = rd?.release_dates?.find(d => d.type === 3) || rd?.release_dates?.[0];
    const cert = rd?.release_dates?.find(d => d.certification)?.certification;
    const dir = (m.credits?.crew || []).filter(c => c.job === 'Director');
    const vids = (m.videos?.results || []).filter(v => v.site === 'YouTube' && /Trailer|Teaser/.test(v.type));
    const esV = vids.filter(v => v.iso_639_1 === 'es' && v.iso_3166_1 !== 'ES');
    const best = esV.find(v => trailerKind(v) === 'sub') || esV[0] || vids.find(v => v.iso_639_1 === 'en') || vids[0];
    const wp = m['watch/providers']?.results?.[CFG.region];
    const imdbId = m.external_ids?.imdb_id || m.imdb_id;
    const provBlock = wp && (wp.flatrate || wp.rent || wp.buy) ? `<h2 class="sec">Dónde verla</h2>
      ${[['flatrate', 'Suscripción'], ['rent', 'Alquiler'], ['buy', 'Compra']].filter(([k]) => wp[k]).map(([k, l]) => `<div class="meta" style="margin:10px 0 8px">${l}</div><div class="provs">${wp[k].map(p => `<span class="prov"><img src="${TMDB_IMG(p.logo_path, 'w92')}" alt="">${esc(p.provider_name)}</span>`).join('')}</div>`).join('')}
      <div class="attr">Datos de disponibilidad: <a href="https://www.justwatch.com/${CFG.region.toLowerCase()}/buscar?q=${encodeURIComponent(m.title)}">JustWatch</a></div>` : '';
    if (!sheetLive(tok)) return;   // el usuario cerró o se fue a otra ficha mientras cargaba
    drawSheet(`<div class="d-hero">${img(TMDB_IMG(m.backdrop_path, 'w1280'), m.title)}</div>
      <div class="d-head"><div class="pimg">${img(TMDB_IMG(m.poster_path, 'w342'), m.title)}</div>
      <div class="d-tit"><h1>${esc(m.title)}</h1>${m.original_title !== m.title ? `<div class="orig">${esc(m.original_title)}</div>` : ''}
      <div class="meta" style="margin-top:6px">${dir.length ? 'Dirigida por ' + dir.map(d => `<button class="src" data-person="${d.id}">${esc(d.name)}</button>`).join(', ') : ''}</div></div></div>
      <div class="d-pad">
        <div class="facts">
          ${local ? `<span class="fact">Estreno ${esc(CFG.region)}: <b>${fmtDate(local.release_date.slice(0, 10))}</b></span>` : m.release_date ? `<span class="fact">Estreno: <b>${fmtDate(m.release_date)}</b></span>` : ''}
          ${m.runtime ? `<span class="fact"><b>${Math.floor(m.runtime / 60)}h ${m.runtime % 60}m</b></span>` : ''}
          ${cert ? `<span class="fact">Calificación: <b>${esc(cert)}</b></span>` : ''}
          ${(m.genres || []).map(g => `<span class="fact">${esc(g.name)}</span>`).join('')}
        </div>
        <div class="scores"><div class="score"><div class="v">${m.vote_average ? m.vote_average.toFixed(1) : '–'}</div><div class="l">TMDB · ${m.vote_count || 0} votos</div></div>
          ${imdbId ? `<a class="score imdb" href="https://www.imdb.com/title/${imdbId}/" style="text-decoration:none"><div class="v" id="imdbV">IMDb</div><div class="l">Ver en IMDb ›</div></a>` : ''}</div>
        ${m.tagline ? `<p style="color:var(--gold);font-style:italic;margin:4px 0 10px">“${esc(m.tagline)}”</p>` : ''}
        <div class="overview">${esc(overview || 'Sin sinopsis disponible.')}</div>
        ${best ? `<h2 class="sec">Tráiler <small>${best.iso_639_1 === 'es' ? (trailerKind(best) === 'sub' ? 'subtitulado' : 'doblado') : 'original · subtítulos auto'}</small></h2>${videoCard({ key: best.key, name: best.name, kind: best.iso_639_1 === 'es' ? trailerKind(best) : null, movie: null, title: best.name, vid: best.key, date: new Date(best.published_at).getTime() }).replace('data-cc="0"', 'data-cc="1"')}` : ''}
        ${provBlock}
        ${(m.credits?.cast || []).length ? `<h2 class="sec">Reparto</h2><div class="cast">${m.credits.cast.slice(0, 16).map(c => `<button class="person" data-person="${c.id}"><div class="ph">${img(TMDB_IMG(c.profile_path, 'w185'), c.name)}</div><div class="n">${esc(c.name)}</div><div class="c">${esc(c.character || '')}</div></button>`).join('')}</div>` : ''}
        ${(m.similar?.results || []).length ? `<h2 class="sec">Si te gustó…</h2><div class="strip">${m.similar.results.slice(0, 12).map(x => posterCard(x)).join('')}</div>` : ''}
        <div class="foot">Datos: TMDB${wp ? ' · JustWatch' : ''}${imdbId ? ' · IMDb' : ''}</div>
      </div>`);
    if (imdbId && CFG.omdbKey) {
      get(`https://www.omdbapi.com/?i=${imdbId}&apikey=${encodeURIComponent(CFG.omdbKey)}`, 'json').then(o => {
        const el = sheetLive(tok) && $('#imdbV'); if (el && o && o.imdbRating && o.imdbRating !== 'N/A') { el.textContent = o.imdbRating; el.nextElementSibling.textContent = 'IMDb · ' + (o.imdbVotes || '') + ' votos'; }
      }).catch(() => {});
    }
  } catch (e) { if (sheetLive(tok)) drawSheet(`<div class="d-pad" style="padding-top:80px">${errBox('No pude cargar la ficha', e)}</div>`); }
}

async function openPerson(id, replay = false) {
  if (!hasTmdb()) return toast('Conectá TMDB en Ajustes para ver fichas');
  const tok = sheetScreen(() => openPerson(id, true), replay);
  drawSheet(`<div class="d-pad" style="padding-top:80px"><div class="sk" style="height:200px"></div></div>`);
  try {
    const p = await tmdb(`/person/${id}`, { append_to_response: 'movie_credits,external_ids' });
    let bio = p.biography;
    if (!bio) { const en = await tmdb(`/person/${id}`, { language: 'en-US' }); bio = en.biography ? await translate(en.biography.slice(0, 1500)).catch(() => en.biography) : ''; }
    const credits = [...(p.movie_credits?.cast || []), ...(p.movie_credits?.crew || []).filter(c => ['Director', 'Screenplay', 'Writer'].includes(c.job))];
    const seen = new Set();
    const films = credits.filter(c => c.poster_path && !seen.has(c.id) && seen.add(c.id));
    const known = [...films].sort((a, b) => b.vote_count - a.vote_count).slice(0, 12);
    const chrono = [...films].sort((a, b) => (b.release_date || '9999').localeCompare(a.release_date || '9999'));
    const bg = known[0]?.backdrop_path;
    if (!sheetLive(tok)) return;
    drawSheet(`<div class="d-hero">${img(TMDB_IMG(bg, 'w1280'), p.name)}</div>
      <div class="d-head"><div class="pimg">${img(TMDB_IMG(p.profile_path, 'w342'), p.name)}</div>
      <div class="d-tit"><h1>${esc(p.name)}</h1><div class="orig">${esc(p.known_for_department === 'Directing' ? 'Dirección' : p.known_for_department === 'Acting' ? 'Actuación' : p.known_for_department || '')}</div>
      <div class="meta" style="margin-top:6px">${p.birthday ? 'Nació el ' + fmtDate(p.birthday) : ''}${p.place_of_birth ? ' · ' + esc(p.place_of_birth) : ''}</div></div></div>
      <div class="d-pad">
        <div class="facts"><span class="fact"><b>${films.length}</b> películas</span>${p.external_ids?.imdb_id ? `<a class="fact" href="https://www.imdb.com/name/${p.external_ids.imdb_id}/" style="text-decoration:none">IMDb ›</a>` : ''}</div>
        ${bio ? `<div class="overview" style="margin-top:12px">${esc(clip(bio, 900))}</div>` : ''}
        <h2 class="sec">Conocido por</h2><div class="strip">${known.map(m => posterCard(m, esc(m.character || m.job || ''))).join('')}</div>
        <h2 class="sec">Filmografía <small>${films.length}</small></h2><div class="grid">${chrono.slice(0, 60).map(m => posterCard(m, (m.release_date || 'Próximamente').slice(0, 4) + (m.character ? ' · ' + esc(m.character) : m.job ? ' · ' + esc(m.job) : ''))).join('')}</div>
      </div>`);
  } catch (e) { if (sheetLive(tok)) drawSheet(`<div class="d-pad" style="padding-top:80px">${errBox('No pude cargar la filmografía', e)}</div>`); }
}

function openSearch(replay = false) {
  if (!hasTmdb()) return openSettings();
  const tok = sheetScreen(() => openSearch(true), replay);
  drawSheet(`<div class="d-pad" style="padding-top:calc(70px + var(--safe-top))"><h2 class="sec">Buscar</h2>
    <input class="search-in" id="sq" type="search" placeholder="Película, actor o director…" autocomplete="off">
    <div id="sr" style="margin-top:16px"></div></div>`);
  const q = $('#sq'); setTimeout(() => q.focus(), 350);
  let t, seq = 0;
  const out = html => { if (sheetLive(tok) && $('#sr')) $('#sr').innerHTML = html; };
  q.addEventListener('input', () => {
    clearTimeout(t);
    const my = ++seq;   // solo la búsqueda más reciente puede mostrar resultados
    t = setTimeout(async () => {
      const v = q.value.trim(); if (v.length < 2) return out('');
      out('<div class="cmt-empty">Buscando…</div>');
      try {
        const r = await tmdb('/search/multi', { query: v, include_adult: false });
        if (my !== seq) return;
        const res = (r.results || []).filter(x => x.media_type === 'movie' || x.media_type === 'person');
        const movies = res.filter(x => x.media_type === 'movie'), people = res.filter(x => x.media_type === 'person' && x.profile_path);
        if (!movies.length && !people.length) return out(`<div class="empty"><div class="big">🔍</div><h3>Sin resultados</h3>No encontramos películas ni personas para “${esc(v)}”.</div>`);
        out((people.length ? `<div class="cast" style="margin-bottom:14px">${people.slice(0, 10).map(c => `<button class="person" data-person="${c.id}"><div class="ph">${img(TMDB_IMG(c.profile_path, 'w185'), c.name)}</div><div class="n">${esc(c.name)}</div></button>`).join('')}</div>` : '') +
          (movies.length ? `<div class="grid">${movies.map(m => posterCard(m, (m.release_date || '').slice(0, 4))).join('')}</div>` : ''));
      } catch (e) { if (my === seq) out(errBox('No pude buscar', e, false)); }
    }, 350);
  });
}

function openSettings(replay = false) {
  const st = S.feedStatus;
  sheetScreen(() => openSettings(true), replay);
  drawSheet(`<div class="d-pad" style="padding-top:calc(70px + var(--safe-top))"><h2 class="sec">Ajustes</h2>
    <div class="field"><label>País</label><select id="kR">${[['AR', 'Argentina'], ['MX', 'México'], ['CL', 'Chile'], ['CO', 'Colombia'], ['PE', 'Perú'], ['UY', 'Uruguay'], ['US', 'Estados Unidos'], ['ES', 'España']].map(([c, n]) => `<option value="${c}" ${CFG.region === c ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <small>Define cartelera, fechas de estreno y plataformas disponibles.</small></div>
    <label class="sw"><span><b>Traducir al español</b><br><small style="color:var(--dim)">Notas de medios en inglés</small></span><input type="checkbox" id="kTr" ${CFG.translate ? 'checked' : ''}></label>
    <div class="field"><label>Canales extra de tráilers (YouTube)</label><textarea id="kC" rows="3" placeholder="@canal1&#10;@canal2">${esc(CFG.channels.join('\n'))}</textarea>
      <small>Un canal por línea (por ejemplo, canales oficiales de estudios en Latinoamérica). Se toman solo los videos con "tráiler" o "teaser" en el título.</small></div>
    <h2 class="sec">Fuentes de noticias</h2>
    ${FEEDS.map(f => { const s = st[f.id]; return `<label class="src-row"><span>${esc(f.name)} <span class="badge">${f.lang.toUpperCase()}</span><br><span class="st ${s ? (s.ok ? 'ok' : 'err') : ''}">${s ? (s.ok ? `${s.n} notas · ${ago(s.at)}` : 'Error: ' + esc(s.err) + (s.lastOk ? ' · última vez bien ' + ago(s.lastOk) : '')) : 'sin cargar'}</span></span><input type="checkbox" data-feed="${f.id}" ${CFG.off.includes(f.id) ? '' : 'checked'}></label>`; }).join('')}
    <div class="btns"><button class="btn" id="saveCfg">Guardar</button><button class="btn ghost" id="clearCache">Borrar caché</button></div>
    <details class="diag"><summary>Diagnóstico (${DIAG.list.length})</summary>${DIAG.list.length ? DIAG.list.slice().reverse().map(d => `<div class="diag-row"><b>${esc(d.area)}</b> · ${ago(d.at)}<br>${esc(d.msg)}</div>`).join('') + '<div class="btns"><button class="btn ghost" id="clearDiag">Borrar registro</button></div>' : '<div class="diag-row">Sin errores registrados.</div>'}</details>
    ${Native.available ? `<div class="btns"><button class="btn ghost" id="chkUpd">Buscar actualizaciones <span id="verLbl"></span></button></div>` : ''}
    <div class="foot">Critic usa la API de TMDB pero no está avalada ni certificada por TMDB. Disponibilidad en plataformas provista por JustWatch. IMDb es marca de IMDb.com. Videos de YouTube.</div></div>`);
  document.querySelectorAll('[data-eye]').forEach(b => b.onclick = () => { const i = $('#' + b.dataset.eye); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.textContent = show ? 'Ocultar' : 'Mostrar'; });
  Native.info.then(i => { const l = $('#verLbl'); if (l && i) l.textContent = '· v' + (i.versionName || '1.0.' + i.versionCode); });
  $('#saveCfg').onclick = async () => {
    CFG.region = $('#kR').value;
    CFG.translate = $('#kTr').checked;
    CFG.channels = $('#kC').value.split(/\n+/).map(s => s.trim()).filter(Boolean);
    CFG.off = [...document.querySelectorAll('[data-feed]')].filter(c => !c.checked).map(c => c.dataset.feed);
    saveCfg(); S.tmdb = {}; S.trailersAt = 0;
    toast('Ajustes guardados'); back(); refresh(true);
  };
  if ($('#chkUpd')) $('#chkUpd').onclick = () => { CriticUpd.dismissed = false; CriticUpd.check(true); };
  if ($('#clearDiag')) $('#clearDiag').onclick = () => { DIAG.list = []; LS.del('diag'); back(); };
  $('#clearCache').onclick = () => { ['news', 'newsAt', 'cs', 'csAt', 'sc', 'scAt', 'trailers', 'trailersAt', 'tr', 'chmap', 'feedStatus'].forEach(LS.del); location.reload(); };
}

/* ---------- Eventos ---------- */
document.addEventListener('click', e => {
  const ch = e.target.closest('[data-ctr],[data-cfn],[data-stc]');
  if (ch) {
    if (ch.dataset.ctr) playCarteleraTrailer(ch.dataset.ctr, ch.dataset.title, ch);
    else if (ch.dataset.cfn) openShowtimes(ch.dataset.cfn);
    else { const c = (S.stCines || [])[+ch.dataset.stc]; if (c) openInApp(showtimesUrl(c, ch.dataset.title)); }
    return;
  }
  const y = e.target.closest('[data-ytr]');
  if (y) { openTrailer(y.dataset.ytr); return; }
  const a = e.target.closest('[data-like],[data-cmt],[data-share]');
  if (a) {
    e.stopPropagation();
    if (a.dataset.like) toggleLike(a.dataset.like, a);
    else if (a.dataset.cmt) { if (sheet.classList.contains('open') && $('#cmtTxt')) { $('#cmtTxt').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('#cmtTxt').focus(); } else openNews(a.dataset.cmt, true); }
    else shareNews(a.dataset.share);
    return;
  }
  const t = e.target.closest('[data-tab],[data-news],[data-movie],[data-person],[data-play],[data-close],[data-open],[data-fnews],[data-prov],[data-ftr],[data-cines],[data-retry]');
  if (!t) return;
  const d = t.dataset;
  if (d.retry !== undefined) {
    if (sheet.contains(t) && SHEET.stack.length) SHEET.stack[SHEET.stack.length - 1]();
    else if (!S.news.length && ['noticias', 'rumores', 'criticas'].includes(S.tab)) { S.newsTried = false; render(); refresh(true); }
    else render();
    return;
  }
  if (d.tab) { menuOpen(false); if (S.tab !== d.tab) { S.tab = d.tab; window.scrollTo(0, 0); render(); } }
  else if (d.close !== undefined) back();
  else if (d.play) { e.preventDefault(); playIn(t); }
  else if (d.person) { e.stopPropagation(); openPerson(d.person); }
  else if (d.movie) openMovie(d.movie);
  else if (d.news) openNews(d.news);
  else if (d.open === 'settings') openSettings();
  else if (d.fnews !== undefined) { S.filter.news = d.fnews; render(); }
  else if (d.prov !== undefined) { S.filter.prov = d.prov || null; render(); }
  else if (d.ftr) { S.filter.trailer = d.ftr; render(); }
  else if (d.cines) { S.filter.cines = d.cines; render(); }
});
$('#btnSettings').onclick = () => { menuOpen(false); openSettings(); };
$('#btnSearch').onclick = () => { menuOpen(false); openSearch(); };
// Menú de secciones
function menuOpen(on) {
  const m = $('#tabs'), b = $('#btnMenu'); if (!m) return;
  m.hidden = !on; b.setAttribute('aria-expanded', String(!!on));
}
$('#btnMenu').onclick = e => { e.stopPropagation(); menuOpen($('#tabs').hidden); };
document.addEventListener('click', e => { if (!e.target.closest('#tabs,#btnMenu')) menuOpen(false); }, true);
window.addEventListener('scroll', () => { if (!$('#tabs').hidden) menuOpen(false); }, { passive: true });
$('#btnRefresh').onclick = () => refresh(true);

let refreshing = null;
function refresh(force) {
  if (refreshing) return refreshing;            // un solo refresco a la vez
  const b = $('#btnRefresh'); b.classList.add('spin');
  return (refreshing = (async () => {
    let st = { ok: 0, fail: 0, total: 0 };
    const extra = [];
    try {
      const news = loadNews(force).then(r => { st = r; if (['noticias', 'rumores', 'criticas'].includes(S.tab)) return render(); });
      const tag = name => e => { extra.push(name); DIAG.add(name, e.message); };
      await Promise.all([
        news,
        force ? loadCS(true).catch(tag('CriticSight')) : null,
        force ? loadSC(true).catch(tag('SensaCine (YouTube)')) : null,
        force ? loadYtTrailers(true).catch(tag('Últimos tráilers')) : null,
        force && hasTmdb() ? (S.tmdb = {}, loadTrailers(true).catch(tag('Tráilers TMDB'))) : null
      ]);
      if (force) {
        if (!['noticias', 'rumores', 'criticas'].includes(S.tab)) await render();
        if (st.total && st.ok === 0) toast(navigator.onLine === false ? 'Sin conexión: se muestran las notas guardadas' : 'No se pudo actualizar: ninguna fuente respondió');
        else if (st.fail || extra.length) toast(`Actualizado · ${st.fail ? st.fail + ' de ' + st.total + ' fuentes sin respuesta' : ''}${st.fail && extra.length ? ' · ' : ''}${extra.length ? extra.join(', ') + ' sin respuesta' : ''}`);
        else toast('Actualizado');
      }
    } catch (e) { DIAG.add('actualizar', e.message); toast('No se pudo actualizar: ' + e.message); }
    finally { b.classList.remove('spin'); refreshing = null; }
  })());
}
// Conexión: aviso al perderla y actualización automática al volver
window.addEventListener('offline', () => toast('Sin conexión: mostrando lo guardado'));
window.addEventListener('online', () => { toast('Conexión recuperada'); refresh(false); });

async function boot() {
  await Secrets.load();
  CFG = loadCfg();
  render();
  refresh(false);
  setTimeout(() => CriticUpd.check(false), 2500);
  // Vuelta del inicio de sesión con GitHub
  const session = new URLSearchParams(location.search).get('utterances');
  if (!session) return;
  history.replaceState(null, '', location.pathname);
  if (Native.available) Native.call('clearHistory').catch(() => {});
  try { await GH.finishLogin(session); toast('Sesión iniciada como ' + GH.user.login); }
  catch (e) { toast(e.message); }
  const last = LS.get('lastNews');
  if (last) setTimeout(() => openNews(last, true), 300);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - S.newsAt > 15 * 60e3) refresh(false); });

/* ---------- Actualización automática desde GitHub Releases ----------
   Android solo baja archivos del repo oficial y, antes de instalar, verifica SHA-256 (si está publicado),
   paquete, versión mayor y la misma firma que la app instalada. */
const REPO = 'demarext-vorder/Critic';
const CriticUpd = {
  rel: null, waitPerm: false, checkedAt: 0, dismissed: false,
  async check(manual) {
    if (!Native.available) return;
    if (!manual && (this.dismissed || Date.now() - this.checkedAt < 30 * 60e3)) return;
    this.checkedAt = Date.now();
    try {
      const info = await Native.info;
      const mine = info ? Number(info.versionCode) : 0;
      const r = await get(`https://api.github.com/repos/${REPO}/releases/latest`, 'json');
      if (r.draft || r.prerelease) { if (manual) toast('Ya tenés la última versión'); return; }
      const num = parseInt(String(r.tag_name || '').split('.').pop(), 10);
      const apk = (r.assets || []).find(a => /\.apk$/i.test(a.name));
      if (!apk || !mine || !(num > mine)) { if (manual) toast('Ya tenés la última versión'); return; }
      const sha = (r.assets || []).find(a => a.name === apk.name + '.sha256');
      this.rel = { num, url: apk.browser_download_url, sha: sha ? sha.browser_download_url : '', name: r.name || r.tag_name, size: apk.size || 0 };
      this.show();
    } catch (e) { if (manual) toast('No pude buscar actualizaciones'); }
  },
  show() {
    let m = $('#upd');
    if (!m) { m = document.createElement('div'); m.id = 'upd'; m.className = 'upd'; document.body.appendChild(m); }
    const mb = this.rel.size ? ` · ${(this.rel.size / 1048576).toFixed(1)} MB` : '';
    m.innerHTML = `<div class="upd-card"><div class="upd-ic">⬆</div><h3>Nueva versión disponible</h3>
      <p>${esc(this.rel.name)}${mb}<br>Se instala encima de la actual: no perdés tus ajustes.</p>
      <div class="upd-bar" hidden><i></i></div><p class="upd-st" hidden></p>
      <div class="btns"><button class="btn" id="updGo">Actualizar ahora</button><button class="btn ghost" id="updLater">Después</button></div></div>`;
    requestAnimationFrame(() => m.classList.add('on'));
    $('#updGo').onclick = () => this.start();
    $('#updLater').onclick = () => { this.dismissed = true; Native.call('update.cancel').catch(() => {}); this.close(); };
  },
  close() { const m = $('#upd'); if (m) { m.classList.remove('on'); setTimeout(() => m.remove(), 250); } },
  status(t) { const s = $('#upd .upd-st'); if (s) { s.hidden = false; s.textContent = t; } },
  start() {
    $('#upd .btns').hidden = true; $('#upd .upd-bar').hidden = false;
    this.status('Descargando…');
    Native.call('update.download', { url: this.rel.url, sha: this.rel.sha, size: this.rel.size }).catch(e => this.fail(e.message));
  },
  progress(p) { const b = $('#upd .upd-bar i'); if (b) b.style.width = p + '%'; this.status(`Descargando… ${p}%`); },
  done() { this.status('Verificado. Abriendo el instalador…'); this.install(); },
  async install() {
    try {
      if (!(await Native.call('canInstall'))) {
        this.waitPerm = true;
        this.status('Activá "Permitir de esta fuente" para Critic y volvé a la app.');
        return Native.call('openInstallSettings');
      }
      this.waitPerm = false;
      if (!(await Native.call('update.install'))) this.fail('No se pudo abrir el instalador');
      else this.status('Tocá "Actualizar" en la ventana de Android.');
    } catch (e) { this.fail(e.message); }
  },
  fail(msg) {
    this.status('Error: ' + msg);
    const b = $('#upd .btns'); if (b) { b.hidden = false; $('#updGo').textContent = 'Reintentar'; }
    const bar = $('#upd .upd-bar'); if (bar) bar.hidden = true;
  }
};
Native.on('upd', m => {
  if (m.type === 'progress') CriticUpd.progress(m.p);
  else if (m.type === 'done') CriticUpd.done();
  else if (m.type === 'fail') CriticUpd.fail(m.e);
});
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) return;
  if (CriticUpd.waitPerm) { try { if (await Native.call('canInstall')) CriticUpd.install(); } catch {} }
  else CriticUpd.check(false);
});
boot();
