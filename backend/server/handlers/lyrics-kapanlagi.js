'use strict';

   
                                                  
                                                                              
                      
                                               
                                                                         
                                                                         
                                                      
  
                                                                          
                                              
                                                                             
                                                                             
                                                                       
                                                                           
  
                                                                          
                                                            
  
       
                                                       
                                  
   

const https = require('https');
const cheerio = require('cheerio');

const ENABLED = String(process.env.LYRICS_KAPANLAGI || '').toLowerCase() !== 'off';
const TIMEOUT = Math.max(1500, Number(process.env.LYRICS_KAPANLAGI_TIMEOUT || 5000));
const CACHE_TTL = 12 * 60 * 60 * 1000;
const CACHE_MAX = 300;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BASE = 'https://lirik.kapanlagi.com';

const cache = new Map();

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL) { cache.delete(key); return null; }
  return hit.value;
}
function cacheSet(key, value) {
  cache.set(key, { at: Date.now(), value });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

function getHtml(url, deadline, redirects = 0) {
  return new Promise((resolve) => {
    try {
      const source = new URL(url);
      if (source.protocol !== 'https:' || source.port ||
          !(source.hostname === 'kapanlagi.com' || source.hostname.endsWith('.kapanlagi.com')) || redirects > 3) {
        return resolve(null);
      }
    } catch (_) { return resolve(null); }
    const budget = Math.max(900, deadline - Date.now());
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    let req;
    try {
      req = https.get(url, {
        timeout: budget,
        headers: {
          'User-Agent': UA,
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8'
        }
      }, (res) => {
        // KapanLagi memakai 301/302 antar halaman artis.
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, url).href;
          return getHtml(next, deadline, redirects + 1).then(done);
        }
        if (res.statusCode !== 200) { res.resume(); return done(null); }
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { data += chunk; if (data.length > 2 * 1024 * 1024) { req.destroy(); done(null); } });
        res.on('end', () => done(data));
        res.on('error', () => done(null));
      });
    } catch (e) { return done(null); }
    req.on('timeout', () => { req.destroy(); done(null); });
    req.on('error', () => done(null));
  });
}

                                                                              
function slugVariants(name) {
  const raw = String(name || '').toLowerCase()
    .replace(/\b(?:feat|ft)\.?\s+.*$/, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) return [];
  const full = raw.replace(/\s+/g, '-');
  const out = [full];
  // Varian: buang kata depan yang umum ("muhammad", "the", "band").
  const parts = raw.split(' ');
  if (parts.length > 1) {
    out.push(parts[parts.length - 1].replace(/\s+/g, '-'));
    out.push(parts[0]);
  }
  return [...new Set(out.filter((s) => s.length > 1))];
}

   
                                                                           
                                                                           
                                                                           
                                                                              
   
function dropJunkLines(lines) {
  const out = (lines || []).filter((s) => {
    const t = String(s || '').trim();
    if (t.length > 120) return false;
    if (/(simak|berikut|inilah)\s+lirik|baca juga|lihat juga|kata kunci|tags\s*:/i.test(t)) return false;
    return true;
  });
  return out.length >= 4 ? out : (lines || []);
}

function titleSlug(title) {
  return String(title || '').toLowerCase()
    .replace(/\((?:official|lyric|lyrics|audio|video|visualizer|mv)[^)]*\)/gi, ' ')
    .replace(/\[(?:official|lyric|lyrics|audio|video|visualizer|mv)[^\]]*\]/gi, ' ')
    .replace(/\b(?:feat|ft)\.?\s+.*$/, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normWords(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

                                                                                           
function titleMatches(candidateSlug, wantedSlug) {
  const a = normWords(String(candidateSlug || '').replace(/-/g, ' '));
  const b = normWords(String(wantedSlug || '').replace(/-/g, ' '));
  if (!a || !b) return false;
  if (a === b) return true;
  const A = new Set(a.split(' '));
  const B = new Set(b.split(' '));
  let shared = 0;
  for (const w of B) if (A.has(w)) shared++;
  return shared / Math.max(A.size, B.size) >= 0.8;
}

                                                       
function parseLyrics(html) {
  const $ = cheerio.load(html);
  const lines = [];

  // Selector utama (terverifikasi): span.lirik_line di dalam .col-lirik
  $('.col-lirik .lirik_line, .lyric-body .lirik_line, span.lirik_line, .lirik-line').each((i, el) => {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (text) lines.push(text);
  });

  // Fallback: paragraf di badan lirik.
  if (lines.length < 4) {
    $('.col-lirik.lyric-body, .lyrics-detail, .artikel-detail-lirik').find('p, div > span').each((i, el) => {
      const text = $(el).children().length ? '' : $(el).text().replace(/\s+/g, ' ').trim();
      if (text && text.length > 1 && text.length < 400 && !/[{};]|function\s*\(/.test(text)) lines.push(text);
    });
  }

  // Dedupe berurutan + buang baris non-lirik & penanda struktur.
  const out = [];
  for (const line of lines) {
    if (out[out.length - 1] === line) continue;
    if (/^(?:lirik|lyrics|baca juga|baca:)/i.test(line)) continue;
    // Penanda struktur lagu: "[Verse 1]", "[Chorus]", "Chorus:", "Reff 2"
    if (/^[\[({]?\s*(?:verse|chorus|pre-?chorus|bridge|intro|outro|hook|refrain|reff|interlude|instrumental|solo|spoken)\b[^\])}]*[\])}]?:?$/i.test(line)) continue;
    out.push(line);
  }
  return out;
}

function metaFromHtml(html) {
  const $ = cheerio.load(html);
  const title = ($('.head-lirik').first().text() || $('h1').first().text() || '').replace(/^lirik\s+/i, '').replace(/\s+/g, ' ').trim();
  const artist = ($('.lirik-author-name').first().text() || $('.lirik-top-info a').first().text() || '').replace(/\s+/g, ' ').trim();
  return { title, artist };
}

                                               
async function findFromArtistIndex(artistSlug, wantedTitle, deadline) {
  for (const page of ['', 'index2.html']) {
    const url = BASE + '/artis/' + artistSlug + '/' + page;
    const html = await getHtml(url, deadline);
    if (!html) continue;
    const $ = cheerio.load(html);
    let best = null;
    $('a[href]').each((i, el) => {
      const href = $(el).attr('href') || '';
      const m = href.match(/\/artis\/[^/]+\/([^/]+)\/?$/);
      if (!m) return;
      const slug = m[1];
      if (slug === 'index.html' || slug.startsWith('index')) return;
      if (!titleMatches(slug, wantedTitle)) return;
      best = href.startsWith('http') ? href : BASE + href;
    });
    if (best) return best;
  }
  return null;
}

   
                                                                                                 
   
async function getKapanLagiLyrics({ title, artist } = {}) {
  if (!ENABLED) return null;
  const t = String(title || '').trim();
  if (!t) return null;
  const a = String(artist || '').trim();
  const key = (normWords(a) + '|' + normWords(t)).toLowerCase();
  const cached = cacheGet(key);
  if (cached) return cached;

  const deadline = Date.now() + TIMEOUT;
  const tSlug = titleSlug(t);
  const artistSlugs = a ? slugVariants(a) : [];

  // 1) Tebak URL langsung (cepat, 1 request).
  for (const artistSlug of artistSlugs) {
    for (const candidateTitle of [tSlug, tSlug.replace(/-terjemahan$/, '')]) {
      const url = BASE + '/artis/' + artistSlug + '/' + candidateTitle + '/';
      const html = await getHtml(url, deadline);
      if (!html) continue;
      const lines = dropJunkLines(parseLyrics(html));
      if (lines.length >= 4) {
        const result = { type: 'plain', provider: 'kapanlagi', lines: lines.map((text) => ({ time: null, text })), url, meta: metaFromHtml(html) };
        cacheSet(key, result);
        return result;
      }
    }
  }

  // 2) Cari lewat halaman index artis (kalau slug judul berbeda).
  for (const artistSlug of artistSlugs) {
    const found = await findFromArtistIndex(artistSlug, tSlug, deadline);
    if (!found) continue;
    const html = await getHtml(found, deadline);
    if (!html) continue;
    const lines = dropJunkLines(parseLyrics(html));
    if (lines.length >= 4) {
      const result = { type: 'plain', provider: 'kapanlagi', lines: lines.map((text) => ({ time: null, text })), url: found, meta: metaFromHtml(html) };
      cacheSet(key, result);
      return result;
    }
  }

  cacheSet(key, null);
  return null;
}

module.exports = { getKapanLagiLyrics, isEnabled: () => ENABLED, _dropJunkLines: dropJunkLines, _parseLyrics: parseLyrics, _titleSlug: titleSlug, _slugVariants: slugVariants };
