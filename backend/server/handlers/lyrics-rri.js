'use strict';

   
                                                        
                                                                              
                     
                                                                              
                                                                               
                                                                              
                                        
                                                                                            
                                                                 
  
                             
                                                                              
                                                                             
                                                                          
                                                               
  
                                                                            
                                                                      
                                                                                  
                                                                           
                                                                  
                                                                           
                                                   
  
       
                                                   
                                                            
                                                                  
   

const https = require('https');
const cheerio = require('cheerio');

const ENABLED = String(process.env.LYRICS_RRI || '').toLowerCase() !== 'off';
const DIRECT_FIRST = String(process.env.LYRICS_RRI_DIRECT || '') === '1';
const TIMEOUT = Math.max(2000, Number(process.env.LYRICS_RRI_TIMEOUT || 6000));
const CACHE_TTL = 12 * 60 * 60 * 1000;
const CACHE_MAX = 300;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const ORIGIN = 'https://rri.co.id';
const PROXY_HOST = 'https://rri-co-id.translate.goog';
const PROXY_QUERY = '?_x_tr_sl=auto&_x_tr_tl=en&_x_tr_hl=en';

function allowedRriUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      ['rri.co.id', 'rri-co-id.translate.goog'].includes(url.hostname.toLowerCase());
  } catch (_) { return false; }
}

const DEBUG = String(process.env.LYRICS_RRI_DEBUG || '') === '1';
const cache = new Map();

function dbg(...args) { if (DEBUG) console.log('[RRI]', ...args); }

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL) { cache.delete(key); return null; }
  return hit.value;
}
function cacheSet(key, value) {
  cache.set(key, { value, at: Date.now() });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

function normWords(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normKey(text) {
  return normWords(text).replace(/\s/g, '');
}

function getHtml(url, deadline) {
  return new Promise((resolve) => {
    const left = deadline - Date.now();
    if (left <= 250) { resolve(null); return; }
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    let req;
    try {
      req = https.get(url, {
        headers: {
          'User-Agent': UA,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
          'Cache-Control': 'no-cache'
        }
      }, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          finish(null);
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
          if (body.length > 900000) { req.destroy(); finish(body); }
        });
        res.on('end', () => finish(body));
      });
    } catch (e) { finish(null); return; }
    req.on('error', () => finish(null));
    req.setTimeout(Math.max(800, Math.min(left, 6000)), () => { try { req.destroy(); } catch (e) {} finish(null); });
  });
}

                                                           
function toProxyUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (raw.indexOf(PROXY_HOST) === 0) return raw;
  let path = raw;
  if (path.indexOf(ORIGIN) === 0) path = path.slice(ORIGIN.length);
  if (path.charAt(0) !== '/') path = '/' + path;
  return PROXY_HOST + path + (path.indexOf('?') === -1 ? PROXY_QUERY : '&' + PROXY_QUERY.slice(1));
}
function toOriginUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (raw.indexOf(PROXY_HOST) === 0) {
    const path = raw.slice(PROXY_HOST.length).split('?')[0];
    return ORIGIN + path;
  }
  if (raw.indexOf(ORIGIN) === 0) return raw;
  return ORIGIN + (raw.charAt(0) === '/' ? raw : '/' + raw);
}

                                                                  
async function fetchPage(path, deadline) {
  const attempts = DIRECT_FIRST
    ? [toOriginUrl(path), toProxyUrl(path)]
    : [toProxyUrl(path), toOriginUrl(path)];
  for (const url of attempts) {
    if (!allowedRriUrl(url)) continue;
    dbg('GET', url);
    const html = await getHtml(url, deadline);
    dbg('  ->', html ? html.length + ' bytes' : 'null');
    if (html && html.length > 2000 && !/Just a moment\.\.\./.test(html.slice(0, 4000))) return html;
  }
  return null;
}

                                                                       
                    
                                                                        

                                                                                    
function slugify(text) {
  return normWords(text).replace(/\s+/g, '-');
}

                                                                           
function parseSlug(href) {
  const m = /\/lirik-lagu-([a-z0-9-]+?)(?:-oleh-([a-z0-9-]+))?\/?(?:\?|$)/i.exec(String(href || ''));
  if (!m) return null;
  return { titleSlug: m[1], artistSlug: m[2] || '', href: String(href).split('?')[0] };
}

   
                                  
                                                                                              
   
async function searchCandidateUrls(title, artist, deadline) {
  const queries = [];
  const t = String(title || '').trim();
  const a = String(artist || '').trim();
  if (t) queries.push(['lirik lagu', t, a].filter(Boolean).join(' '));
  if (t && a) queries.push(['lirik', t, a].filter(Boolean).join(' '));
  if (t) queries.push(['lirik lagu', t].filter(Boolean).join(' '));

  const seen = new Set();
  const out = [];
  for (const q of queries) {
    if (Date.now() > deadline - 400) break;
    const html = await fetchPage('/search?q=' + encodeURIComponent(q), deadline);
    if (!html) continue;
    const $ = cheerio.load(html);
    $('a[href]').each((i, el) => {
      const href = $(el).attr('href') || '';
      if (href.indexOf('/lirik-lagu-') === -1) return;
      const parsed = parseSlug(href);
      if (!parsed) return;
      if (seen.has(parsed.href)) return;
      seen.add(parsed.href);
      out.push({
        url: parsed.href,
        origin: toOriginUrl(parsed.href),
        titleSlug: parsed.titleSlug,
        artistSlug: parsed.artistSlug
      });
    });
    if (out.length) break;   // query pertama sudah memberi hasil
  }
  return out;
}

                                                                       
                                
                                                                        

const NOISE_LINE = /^(baca juga|iklan|iklan\b|advertisement|scroll untuk melanjutkan|simak|saksikan|lirik lagu|judul|artist|penyanyi|berikut lirik|memuat|loading|memuat berita|selengkapnya|lanjutkan membaca|halaman berikutnya|komentar|terpopuler|sorot|foto\s*:|sumber\s*:|reporter|editor|penulis)/i;
const END_MARKERS = /^(kata kunci|tags?\b|rekomendasi|berita terbaru|berita lain|share|bagikan|memuat|loading)/i;
// Teks antarmuka yang sering ikut terambil (bukan lirik) — dicocokkan di mana pun.
const UI_NOISE = /^(memuat|loading|advertisement|iklan)\b|berita terbaru|lanjutkan membaca|scroll untuk melanjutkan|simak juga|baca juga|lihat juga|kata kunci|tags\s*:|rekomendasi|share\s*:|bagikan\s*:|komentar/i;

   
                                           
  
                                                                               
                                                                       
                                                                        
   

   
                                                   
  
                                                                             
                                                                         
                                                                              
                                                                        
  
                                                                           
  
                          
                                                                                 
                      
   
function collapseRepeats(lines, maxRepeat = 3) {
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  let out = lines.slice();
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (let len = 1; len <= 12 && len * 2 <= out.length; len++) {
      for (let i = 0; i + len * 2 <= out.length; i++) {
        const block = out.slice(i, i + len).map(norm).join('|');
        let reps = 1;
        while (i + (reps + 1) * len <= out.length) {
          const next = out.slice(i + reps * len, i + (reps + 1) * len).map(norm).join('|');
          if (next !== block) break;
          reps++;
        }
        if (reps > maxRepeat) {
          out.splice(i + maxRepeat * len, (reps - maxRepeat) * len);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return out;
}

function parseLyrics(html) {
  const $ = cheerio.load(html);

  // Buang blok non-konten lebih dulu supaya tidak ikut terbaca.
  $('.noncontent, table, .lihatjg, script, style, noscript, ins, iframe').remove();

  const paragraphs = [];
  $('p').each((i, el) => {
    const text = $(el).text().replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (text) paragraphs.push(text);
  });

  // Titik mulai: paragraf yang menyebut "berikut lirik".
  let start = -1;
  for (let i = 0; i < paragraphs.length; i++) {
    if (/berikut\s+lirik/i.test(paragraphs[i]) || /^lirik\s+['"“]/i.test(paragraphs[i])) { start = i + 1; break; }
  }
  // Tidak ada penanda: mulai dari paragraf yang paling banyak baris pendeknya.
  if (start === -1) start = 0;

  const lines = [];
  for (let i = start; i < paragraphs.length; i++) {
    const text = paragraphs[i];
    if (END_MARKERS.test(text)) break;
    if (/berikut\s+lirik/i.test(text)) continue;
    if (NOISE_LINE.test(text)) continue;
    if (UI_NOISE.test(text)) continue;
    // Paragraf naratif (kalimat panjang) di akhir artikel bukan lirik.
    if (/[.!?]$/.test(text) && text.split(' ').length > 18) break;
    lines.push(text);
    if (lines.length > 400) break;
  }

  // Bersihkan: buang baris pengulangan judul/artis di ujung, rapatkan spasi.
  const cleaned = lines
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0)
    .filter((l) => l.length <= 160 && !UI_NOISE.test(l) && !/^\[.*\]$/.test(l));
  return collapseRepeats(cleaned);
}

                                            
function metaFromHtml(html) {
  const $ = cheerio.load(html);
  const h1 = ($('h1').first().text() || '').replace(/\s+/g, ' ').trim();
  let title = '';
  let artist = '';
  const m = /lirik\s+lagu\s+['"“”‘’]?(.+?)['"“”‘’]?\s+(?:oleh|dari|oleh penyanyi)\s+(.+)$/i.exec(h1);
  if (m) { title = m[1].trim(); artist = m[2].trim(); }
  else {
    const m2 = /lirik\s+lagu\s+['"“”‘’]?(.+?)['"“”‘’]?\s*$/i.exec(h1);
    if (m2) title = m2[1].trim();
    if (/\s[-–—]\s/.test(title)) {
      const parts = title.split(/\s[-–—]\s/);
      artist = parts[0].trim();
      title = parts.slice(1).join(' - ').trim();
    }
  }
  // Buang keterangan dalam tanda kurung, mis. "(Official Lyric Video)".
  title = title.replace(/\s*\((?:official|lyric|lyrics|audio|video|mv)[^)]*\)/gi, '').trim();
  return { title, artist, headline: h1 };
}

                                                                          
function similar(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > Math.max(m, n) * 0.5) return 0;
  const prev = new Array(n + 1);
  const cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = cur[j];
  }
  return 1 - prev[n] / Math.max(m, n);
}

   
                                            
                                                                            
                                                                        
                               
   
function scoreMatch(item, title, artist) {
  const wantTitle = normKey(title);
  const wantArtist = normKey(artist);
  const gotTitle = normKey(item.titleSlug);
  const gotArtist = normKey(item.artistSlug);
  let score = 0;
  if (wantTitle && gotTitle) {
    if (gotTitle === wantTitle) score += 65;
    else {
      const sim = similar(wantTitle, gotTitle);
      if (sim >= 0.6) score += Math.round(sim * 60);
      else if (gotTitle.indexOf(wantTitle) !== -1 || wantTitle.indexOf(gotTitle) !== -1) score += 34;
    }
  }
  if (wantArtist && gotArtist) {
    if (gotArtist === wantArtist) score += 30;
    else {
      const sim = similar(wantArtist, gotArtist);
      if (sim >= 0.6) score += Math.round(sim * 28);
    }
  } else if (wantArtist && !gotArtist) {
    score += 6;   // slug tanpa "oleh-…": jangan dihukum berat
  }
  return score;
}

                                                                       
             
                                                                        

   
                                            
  
                                                              
                                                                                                                         
   
async function getRriLyrics({ title, artist, url } = {}) {
  if (!ENABLED) return null;
  const t = String(title || '').trim();
  const a = String(artist || '').trim();

  // Mode URL langsung (mis. pengguna menempel tautan RRI).
  if (url && allowedRriUrl(url) && new URL(url).hostname === 'rri.co.id') {
    const key = 'url|' + normKey(url);
    const cached = cacheGet(key);
    if (cached) return cached;
    const deadline = Date.now() + TIMEOUT;
    const html = await fetchPage(url, deadline);
    if (!html) return null;
    const lines = parseLyrics(html);
    if (lines.length < 3) return null;
    const result = {
      type: 'plain',
      provider: 'rri',
      lines: lines.map((text) => ({ time: null, text })),
      url: toOriginUrl(url),
      meta: metaFromHtml(html)
    };
    cacheSet(key, result);
    return result;
  }

  if (!t) return null;
  const key = (normWords(a) + '|' + normWords(t)).toLowerCase();
  const cached = cacheGet(key);
  if (cached) return cached;

  const deadline = Date.now() + TIMEOUT;

  // 1) Tebak slug langsung (paling cepat): /…/lirik-lagu-<judul>-oleh-<artis>
  //    Nomor artikel tidak diketahui, jadi tebakan langsung hanya dipakai bila
  //    pengguna menempel URL. Di sini kita mengandalkan pencarian.
  const candidates = await searchCandidateUrls(t, a, deadline);
  if (!candidates.length) return null;

  // Urutkan berdasarkan kecocokan slug judul/artis.
  candidates.sort((x, y) => scoreMatch(y, t, a) - scoreMatch(x, t, a));
  const best = candidates[0];
  if (scoreMatch(best, t, a) < 55) return null;   // terlalu jauh dari lagu yang dicari

  const html = await fetchPage(best.origin, deadline);
  if (!html) return null;
  const lines = parseLyrics(html);
  if (lines.length < 3) return null;

  const result = {
    type: 'plain',
    provider: 'rri',
    lines: lines.map((text) => ({ time: null, text })),
    url: best.origin,
    meta: metaFromHtml(html)
  };
  cacheSet(key, result);
  return result;
}

module.exports = {
  getRriLyrics,
  // Diekspor untuk pengujian tanpa jaringan:
  parseLyrics,
  metaFromHtml,
  parseSlug,
  scoreMatch,
  similar,
  collapseRepeats,
  toProxyUrl,
  toOriginUrl,
  slugify
};
