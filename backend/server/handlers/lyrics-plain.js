'use strict';

   
                                                    
                                                                              
                       
                                          
                                  
                                    
                                                                             
                                                                  
                                             
  
                                                                       
                                                                       
                                                                   
                                              
  
       
                                                   
                                                              
   

const https = require('https');

const ENABLED = String(process.env.LYRICS_PLAIN || '').toLowerCase() !== 'off';
const TIMEOUT = Math.max(1500, Number(process.env.LYRICS_PLAIN_TIMEOUT || 5000));
const CACHE_TTL = 6 * 60 * 60 * 1000;
const CACHE_MAX = 300;

const cache = new Map(); // key -> { at, value }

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

function requestJson(url) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => { if (!settled) { settled = true; resolve(value); } };
    let req;
    try {
      req = https.get(url, {
        timeout: TIMEOUT,
        headers: {
          'User-Agent': 'Zutify/3.9 (https://zutify-pi.vercel.app)',
          'Accept': 'application/json'
        }
      }, (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); return done(null); }
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { data += chunk; if (data.length > 512 * 1024) { req.destroy(); done(null); } });
        res.on('end', () => {
          try { done(JSON.parse(data)); } catch (e) { done(null); }
        });
        res.on('error', () => done(null));
      });
    } catch (e) { return done(null); }
    req.on('timeout', () => { req.destroy(); done(null); });
    req.on('error', () => done(null));
  });
}

                                                                                      
function cleanTitle(title) {
  return String(title || '')
    .replace(/\((?:official|lyric|lyrics|audio|video|visualizer|mv|m\/v)[^)]*\)/gi, ' ')
    .replace(/\[(?:official|lyric|lyrics|audio|video|visualizer|mv|m\/v)[^\]]*\]/gi, ' ')
    .replace(/\b(?:feat|ft)\.?\s+[^.(\[]+/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

                                                                          
function cleanArtist(artist) {
  return String(artist || '')
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\b(?:VEVO|Official)\b/gi, ' ')
    .split(/\s*(?:,|&|feat\.?|ft\.?|x)\s+/i)[0]
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function toLines(raw) {
  const lines = String(raw || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    // lyrics.ovh menempelkan paragraf jadi satu baris panjang; pecah per kalimat
    // bila satu baris > 140 karakter agar tetap terbaca di layar HP.
    .flatMap((line) => (line.length > 140 ? line.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean) : [line]))
    .filter((line) => line && !/^(?:paroles de la chanson|lyrics)/i.test(line))
    .map((line) => ({ time: null, text: line.slice(0, 1200) }));
  return lines.length >= 4 ? lines : [];
}

                                                               
async function fromLyricsOvh({ title, artist }) {
  const url = 'https://api.lyrics.ovh/v1/' + encodeURIComponent(artist) + '/' + encodeURIComponent(title);
  const json = await requestJson(url);
  if (!json || typeof json.lyrics !== 'string') return null;
  const lines = toLines(json.lyrics);
  if (!lines.length) return null;
  return { provider: 'lyrics.ovh', lines };
}

const PROVIDERS = [fromLyricsOvh];

   
                                                                                                 
   
async function getPlainLyrics({ title, artist } = {}) {
  if (!ENABLED) return null;
  const t = cleanTitle(title);
  const a = cleanArtist(artist);
  // Tanpa judul, pencarian tidak mungkin; tanpa artis masih bisa dicoba.
  if (!t) return null;

  const key = (a + '|' + t).toLowerCase();
  const cached = cacheGet(key);
  if (cached) return cached;

  for (const provider of PROVIDERS) {
    try {
      const hit = await provider({ title: t, artist: a });
      if (hit && hit.lines.length) {
        const value = { type: 'plain', provider: hit.provider, lines: hit.lines, estimated: true };
        cacheSet(key, value);
        return value;
      }
    } catch (e) {                                  }
  }
  cacheSet(key, null);
  return null;
}

module.exports = { getPlainLyrics, cleanTitle, cleanArtist, isEnabled: () => ENABLED };
