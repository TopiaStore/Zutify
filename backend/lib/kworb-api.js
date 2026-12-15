'use strict';

// Public data only. The raw scraper never runs in the browser.
const ACTIONS = new Set(['meta','countries','chart','artists','listeners','toplists','songs','albums','artist','track']);
const FIELDS = new Set(['action','country','period','totals','year','by','id','include','page','offset','limit']);
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const STALE_MS = 24 * 60 * 60 * 1000;

class InputError extends Error { constructor(message) { super(message); this.code = 'BAD_INPUT'; } }
function text(query, key, fallback) {
  if (query[key] === undefined) return fallback;
  if (typeof query[key] !== 'string' || query[key].length > 250) throw new InputError('Parameter ' + key + ' tidak valid.');
  return query[key].trim();
}
function choice(value, allowed, label) {
  if (!allowed.includes(value)) throw new InputError('Parameter ' + label + ' tidak didukung.');
  return value;
}
function integer(query, key, fallback, min, max) {
  const raw = text(query, key, String(fallback));
  if (!/^\d+$/.test(raw)) throw new InputError('Parameter ' + key + ' harus bilangan bulat.');
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new InputError('Parameter ' + key + ' harus antara ' + min + ' dan ' + max + '.');
  return value;
}
function parseQuery(query, scraper) {
  for (const key of Object.keys(query)) if (!FIELDS.has(key)) throw new InputError('Parameter tidak dikenal: ' + key);
  const action = text(query, 'action', 'chart');
  if (!ACTIONS.has(action)) throw new InputError('Fitur Kworb tidak ditemukan.');
  const result = { action, limit: integer(query, 'limit', DEFAULT_LIMIT, 1, MAX_LIMIT), offset: integer(query, 'offset', 0, 0, 20000) };
  const args = { timeout: 10000 };
  if (action === 'chart') {
    args.country = text(query, 'country', 'id').toLowerCase();
    if (!/^(?:[a-z]{2}|global)$/.test(args.country)) throw new InputError('Kode negara tidak valid.');
    args.period = choice(text(query, 'period', 'daily'), ['daily','weekly'], 'period');
    args.totals = choice(text(query, 'totals', 'false'), ['false','true','0','1'], 'totals');
    args.totals = args.totals === 'true' || args.totals === '1';
  }
  if (action === 'songs') args.year = choice(text(query, 'year', 'all'), scraper.supportedYears, 'year');
  if (action === 'albums') args.by = choice(text(query, 'by', 'all'), ['all','least_streamed_track'], 'by');
  if (action === 'listeners') args.page = integer(query, 'page', 1, 1, scraper.listenerPageCount);
  if (action === 'artist' || action === 'track') {
    try { result.id = scraper.extractSpotifyId(text(query, 'id', ''), action); }
    catch (_) { throw new InputError('Masukkan ID 22 karakter atau URL ' + action + ' Spotify/Kworb yang valid.'); }
  }
  if (action === 'artist') {
    const include = text(query, 'include', 'songs').split(',');
    if (!include.length || include.length > 3 || include.some(x => !['songs','albums','peaks'].includes(x))) throw new InputError('include harus songs, albums, peaks, atau kombinasinya.');
    args.include = [...new Set(include)].sort();
  }
  if (action === 'track') {
    result.period = choice(text(query, 'period', 'both'), ['daily','weekly','both'], 'period');
    // One source page contains both histories. Cache once, paginate at the edge.
    args.period = 'both';
  }
  result.args = args;
  return result;
}

function pageOf(entries, request) {
  const list = Array.isArray(entries) ? entries : [];
  const items = list.slice(request.offset, request.offset + request.limit);
  return { entries: items, count: items.length, pagination: {
    offset: request.offset, limit: request.limit, total: list.length,
    hasMore: request.offset + items.length < list.length,
    nextOffset: request.offset + items.length < list.length ? request.offset + request.limit : null
  } };
}
function present(raw, request) {
  const data = { ...raw };
  if (Array.isArray(data.entries)) Object.assign(data, pageOf(data.entries, request));
  if (request.action === 'artist') {
    for (const key of ['songs','albums','peaks']) if (data[key]) data[key] = { ...data[key], ...pageOf(data[key].entries, request) };
    data.url = data.urls && data.urls[request.args.include[0]] || data.url;
  }
  if (request.action === 'track') {
    data.history = {};
    for (const [period, history] of Object.entries(raw.history || {})) {
      if (!history) continue;
      if (request.period !== 'both' && period !== request.period) continue;
      const rows = [...(history.rows || [])].sort((a,b) => String(b.date).localeCompare(String(a.date)));
      const page = pageOf(rows, request);
      data.history[period] = { ...history, rows: page.entries, count: page.count, pagination: page.pagination };
    }
    data.note = 'Riwayat dan total pada halaman ini hanya mencakup data chart yang tersedia di Kworb, bukan seluruh pemutaran di Spotify.';
  }
  return data;
}

function createKworbHandler({ scraper, now = Date.now, maxBytes = 16 * 1024 * 1024, maxEntries = 24 } = {}) {
  if (!scraper) throw new Error('Kworb scraper is required');
  const cache = new Map();
  const pending = new Map();
  let cacheBytes = 0;
  function remember(key, data, ttl) {
    const bytes = Buffer.byteLength(JSON.stringify(data));
    if (bytes > maxBytes) return;
    if (cache.has(key)) { cacheBytes -= cache.get(key).bytes; cache.delete(key); }
    while (cache.size >= maxEntries || cacheBytes + bytes > maxBytes) {
      const first = cache.keys().next().value;
      if (first === undefined) break;
      cacheBytes -= cache.get(first).bytes; cache.delete(first);
    }
    cache.set(key, { data, storedAt: now(), ttl, bytes }); cacheBytes += bytes;
  }
  async function fetchData(request) {
    const a = request.args;
    switch (request.action) {
      case 'countries': return scraper.getCountries(a);
      case 'chart': return scraper.getChart(a);
      case 'artists': return scraper.getMostStreamedArtists(a);
      case 'listeners': return scraper.getListeners(a);
      case 'toplists': return scraper.getTopLists(a);
      case 'songs': return scraper.getTopSongs(a);
      case 'albums': return scraper.getTopAlbums(a);
      case 'artist': return scraper.getArtist(request.id, a);
      case 'track': return scraper.getTrack(request.id, a);
    }
    throw new InputError('Fitur tidak didukung.');
  }
  async function cachedData(request) {
    const key = JSON.stringify([request.action, request.id || '', request.args]);
    const ttl = request.action === 'countries' ? 86400000 : request.action === 'chart' ? 900000 : 3600000;
    const saved = cache.get(key);
    if (saved && now() - saved.storedAt < saved.ttl) return { data: saved.data, state: 'cached' };
    try {
      if (!pending.has(key)) {
        if (pending.size >= 6) { const err = new Error('Source busy'); err.code = 'BUSY'; throw err; }
        const promise = Promise.resolve().then(() => fetchData(request)).then(data => {
          if (!data || data.ok !== true) { const err = new Error('Invalid response'); err.code = 'INVALID_HTML'; throw err; }
          remember(key, data, ttl); return data;
        }).finally(() => pending.delete(key));
        pending.set(key, promise);
      }
      return { data: await pending.get(key), state: 'fresh' };
    } catch (error) {
      if (saved && now() - saved.storedAt <= STALE_MS) return { data: saved.data, state: 'stale' };
      throw error;
    }
  }

  return async function kworbHandler(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET, OPTIONS');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(405).json({ status: false, code: 'METHOD_NOT_ALLOWED', message: 'Gunakan metode GET.' });
    }
    try {
      const request = parseQuery(req.query || {}, scraper);
      if (request.action === 'meta') {
        res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
        return res.status(200).json({ status: true, result: {
          source: 'https://kworb.net/spotify/', songYears: scraper.supportedYears,
          listenerPages: scraper.listenerPageCount, defaultLimit: DEFAULT_LIMIT, maxLimit: MAX_LIMIT,
          actions: [...ACTIONS], periods: ['daily','weekly'], audioAvailable: false
        } });
      }
      const result = await cachedData(request);
      res.setHeader('Cache-Control', result.state === 'stale' ? 'public, max-age=0, s-maxage=60' : 'public, max-age=0, s-maxage=600, stale-while-revalidate=300');
      res.setHeader('X-Kworb-Cache', result.state);
      return res.status(200).json({ status: true, result: present(result.data, request), cache: {
        state: result.state, stale: result.state === 'stale', retrievedAt: result.data.scrapedAt || null
      } });
    } catch (error) {
      const bad = error.code === 'BAD_INPUT';
      const missing = error.status === 404 || error.code === 'EMPTY';
      const busy = error.code === 'BUSY';
      const timeout = error.code === 'TIMEOUT';
      const status = bad ? 400 : missing ? 404 : busy ? 503 : timeout ? 504 : 502;
      res.setHeader('Cache-Control', 'no-store');
      if (!bad && !missing) res.setHeader('Retry-After', '30');
      return res.status(status).json({ status: false, code: bad ? 'BAD_INPUT' : missing ? 'NOT_FOUND' : timeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNAVAILABLE', message:
        bad ? error.message : missing ? 'Data ini belum tersedia di Kworb.' : timeout ? 'Kworb belum merespons. Coba lagi sebentar.' : 'Sumber Kworb sedang tidak tersedia. Silakan coba lagi nanti.'
      });
    }
  };
}

module.exports = { createKworbHandler, parseQuery, present };
