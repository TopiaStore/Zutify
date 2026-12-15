'use strict';

   
                                                                  
                                                                              
                      
                                                                              
                                                                          
                                             
  
                                                                       
                                                         
                                                  
                                                    
                                                    
  
       
                                                   
                                                       
   

const http = require('http');
const { parseSyncedLyrics, estimatePlainTiming } = require('./lyrics1.js');

const ENABLED = String(process.env.LYRICS_KUGOU || '').toLowerCase() !== 'off';
const TIMEOUT = Math.max(2000, Number(process.env.LYRICS_KUGOU_TIMEOUT || 6000));
const CACHE_TTL = 6 * 60 * 60 * 1000;
const CACHE_MAX = 300;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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

function getJson(url, deadline) {
  return new Promise((resolve) => {
    const budget = Math.max(800, deadline - Date.now());
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    let req;
    try {
      req = http.get(url, { timeout: budget, headers: { 'User-Agent': UA, Accept: 'application/json' } }, (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); return done(null); }
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { data += c; if (data.length > 1024 * 1024) { req.destroy(); done(null); } });
        res.on('end', () => { try { done(JSON.parse(data)); } catch (e) { done(null); } });
        res.on('error', () => done(null));
      });
    } catch (e) { return done(null); }
    req.on('timeout', () => { req.destroy(); done(null); });
    req.on('error', () => done(null));
  });
}

function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(?:feat|ft)\.?\s+[^,]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

                                                                            
function similarity(a, b) {
  const A = new Set(norm(a).split(' ').filter(Boolean));
  const B = new Set(norm(b).split(' ').filter(Boolean));
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const t of A) if (B.has(t)) shared++;
  return shared / Math.max(A.size, B.size);
}

                                                                                           
function stripMeta(raw) {
  return String(raw || '')
    .replace(/\r/g, '')
    .split('\n')
    .filter((line) => !/^\[(?:ti|ar|al|by|offset|re|ve|kana|length):/i.test(line.trim()))
    .filter((line) => {
      // Baris kredit studio hasil unduhan Kugou:
      // "Composed by：Muhammad Tulus", "Lyrics by : ...", "Arranged by ..."
      const text = line.replace(/\[\d{1,3}:\d{2}(?:[.:]\d{2,3})?\]/g, '').trim();
      return !/^(?:composed|lyrics?|written|arranged|produced|mix(?:ed|ing)?|master(?:ed|ing)?|music|guitar|bass|drum|keyboard|piano|string|recorded|vocal|op\b|sp\b)\b[^a-z]/i.test(text)
        && !/^(?:composed|lyrics?|written|arranged|produced|mixed|mastered)\s+by\b/i.test(text);
    })
    .filter((line, index) => {
      if (index > 2) return true;
      // Baris judul hasil unduhan Kugou, mis. "[00:00.35]Teh Hijau - Tulus"
      const text = line.replace(/\[\d{1,3}:\d{2}(?:[.:]\d{2,3})?\]/g, '').trim();
      return !/\s[-–]\s/.test(text) || text.split(/\s[-–]\s/).length > 2;
    })
    .join('\n');
}

   
                                                                  
                                                                                                     
   
   
                                                                                
               
  
                                                                                 
                                                                             
                                                                             
                                                                             
                                                    
  
                                                                 
                                           
                                                           
                                                          
   
function verifyCandidates(raw, title, artist) {
  const t = String(title || '').trim();
  const a = String(artist || '').trim();
  return (Array.isArray(raw) ? raw : []).filter((c) => {
    const cSong = String((c && c.song) || '').trim();
    // Kandidat tanpa judul TIDAK bisa diverifikasi → tolak. Dulu dibiarkan lolos
    // sehingga lirik lagu lain (mis. "Selimut Hati" untuk "Kangen") bisa tampil.
    if (!cSong) return false;
    if (t && similarity(t, cSong) < 0.6) return false;
    const cSinger = String((c && c.singer) || '').trim();
    if (a && cSinger && similarity(a, cSinger) < 0.34) return false;
    return true;
  });
}

async function getKugouLyrics({ title, artist, duration } = {}) {
  if (!ENABLED) return null;
  const t = String(title || '').trim();
  if (!t) return null;
  const a = String(artist || '').trim();
  const key = (norm(t) + '|' + norm(a)).toLowerCase();
  const cached = cacheGet(key);
  if (cached) return cached;

  const deadline = Date.now() + TIMEOUT;
  const keyword = encodeURIComponent((t + ' ' + a).trim());
  const search = await getJson(
    'http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=' + keyword + '&page=1&pagesize=5',
    deadline
  );
  let list = (search && search.data && Array.isArray(search.data.info)) ? search.data.info : [];
  // Cadangan: cari dengan judul saja bila "judul + artis" tidak menemukan apa pun.
  if (!list.length && a) {
    const retry = await getJson(
      'http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=' + encodeURIComponent(t) + '&page=1&pagesize=5',
      deadline
    );
    list = (retry && retry.data && Array.isArray(retry.data.info)) ? retry.data.info : [];
  }
  if (!list.length) { cacheSet(key, null); return null; }

  // Pilih kandidat yang judul, artis, dan durasinya paling cocok.
  const targetSec = Number(duration) > 0 ? Number(duration) : 0;
  const cacheKeyWithDur = key + '|' + (targetSec ? Math.round(targetSec / 5) * 5 : 0);
  const cachedDur = cacheGet(cacheKeyWithDur);
  if (cachedDur) return cachedDur;

  let best = null;
  let bestScore = 0;
  for (const item of list) {
    const titleScore = similarity(t, item.songname || item.songname_original || '');
    const itemArtist = (item.singername || (Array.isArray(item.singer_name) ? item.singer_name.join(' ') : '') || '');
    const artistScore = a ? similarity(a, itemArtist) : 0.5;
    if (titleScore < 0.5) continue;
    if (a && artistScore < 0.34) continue;
    let durBonus = 0;
    const itemDur = Number(item.duration) || 0;
    if (targetSec > 0 && itemDur > 0) {
      const diff = Math.abs(itemDur - targetSec);
      if (diff <= 3) durBonus = 0.22;
      else if (diff <= 8) durBonus = 0.14;
      else if (diff <= 15) durBonus = 0.05;
      else if (diff > 30) durBonus = -0.18;
    }
    const score = titleScore * 0.60 + artistScore * 0.32 + durBonus;
    if (score > bestScore) { bestScore = score; best = item; }
  }
  if (!best) { cacheSet(cacheKeyWithDur, null); return null; }

  // Pencarian kandidat lirik butuh duration (ms) yang cocok. Bila tidak ada hasil
  // (mis. versi orkestra/live dengan durasi berbeda), ulangi tanpa duration.
  const targetMs = Math.round((targetSec || Number(best.duration) || 0) * 1000);
  const candUrl = (withDuration) =>
    'http://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=&' +
    (withDuration && targetMs > 0 ? 'duration=' + encodeURIComponent(String(targetMs)) + '&' : '') +
    'hash=' + encodeURIComponent(best.hash || '');
  let candidates = await getJson(candUrl(true), deadline);
  if (!(candidates && Array.isArray(candidates.candidates) && candidates.candidates.length)) {
    candidates = await getJson(candUrl(false), deadline);
  }
  // Kandidat dari krcs.kugou.com membawa judul/artisnya sendiri, dan TIDAK selalu
  // sama dengan item hasil pencarian: entry "Kangen - Dewa 19" bisa berisi lirik
  // "Selimut Hati". Jadi setiap kandidat diverifikasi dulu terhadap lagu yang
  // diminta, bukan sekadar mengambil kandidat pertama.
  const rawCand = (candidates && Array.isArray(candidates.candidates)) ? candidates.candidates : [];
  const candList = verifyCandidates(rawCand, t, a);
  let cand = candList[0] || null;
  if (candList.length > 1 && targetMs > 0) {
    cand = candList.slice().sort((c1, c2) => {
      const d1 = Math.abs((Number(c1 && c1.duration) || targetMs) - targetMs);
      const d2 = Math.abs((Number(c2 && c2.duration) || targetMs) - targetMs);
      return d1 - d2;
    })[0];
  }
  if (!cand || !cand.id || !cand.accesskey) { cacheSet(cacheKeyWithDur, null); return null; }

  const download = await getJson(
    'http://lyrics.kugou.com/download?ver=1&client=pc&id=' + encodeURIComponent(cand.id) +
      '&accesskey=' + encodeURIComponent(cand.accesskey) + '&fmt=lrc&charset=utf8',
    deadline
  );
  if (!download || typeof download.content !== 'string' || !download.content) { cacheSet(key, null); return null; }

  let lrc = '';
  try { lrc = Buffer.from(download.content, 'base64').toString('utf8'); } catch (e) { lrc = ''; }
  if (!lrc.trim()) { cacheSet(key, null); return null; }

  const clean = stripMeta(lrc);
  let result = null;
  const recordDurSec = Math.round(((Number(cand && cand.duration) || 0) / 1000) || Number(best && best.duration) || 0);
  if (/\[\d{1,3}:\d{2}/.test(clean)) {
    const lines = parseSyncedLyrics(clean) || [];
    const usable = lines.filter((line) => line && typeof line.text === 'string' && line.text.trim());
    if (usable.length >= 4) result = { type: 'synced', lines: usable, provider: 'kugou', recordDuration: recordDurSec };
  }
  if (!result) {
    const plain = clean.split('\n').map((s) => s.trim()).filter(Boolean).filter((s) => !/^\[/.test(s));
    if (plain.length >= 4) {
      const guessed = estimatePlainTiming(plain.map((text) => ({ time: null, text })), Number(duration) || 0);
      result = guessed && guessed.length
        ? { type: 'synced', lines: guessed, provider: 'kugou', estimated: true, recordDuration: recordDurSec }
        : { type: 'plain', lines: plain.map((text) => ({ time: null, text })), provider: 'kugou', recordDuration: recordDurSec };
    }
  }

  cacheSet(cacheKeyWithDur, result);
  cacheSet(key, result);
  return result;
}

module.exports = { getKugouLyrics, isEnabled: () => ENABLED, _verifyCandidates: verifyCandidates, _similarity: similarity };
