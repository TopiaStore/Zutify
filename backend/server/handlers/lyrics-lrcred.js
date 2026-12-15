'use strict';
   
                                                                     
  
                                                                                 
                                                                          
                                      
                                                                               
                                                                       
                                                                           
                                                                    
                                              
   

const { fetchJson, fetchText, parseTtml, candidateMatches, isSyncedLines } = require('./lyrics-util.js');

const BASE = process.env.LRCRED_BASE || 'https://lrc.red';
const BINI_BASE = process.env.BINILYRICS_BASE || 'https://lyrics-api.binimum.org';
const ISRC = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;

function documentUrl(isrc) {
    const code = String(isrc || '').trim().toUpperCase();
    return ISRC.test(code) ? `${BASE}/s/${code}.ttml` : null;
}

function pickBest(candidates, query) {
    const want = Number(query.duration) || 0;
    const ok = candidates.filter((c) => c.url && candidateMatches(query, c, { durationTolerance: 12 }));
    if (!ok.length) return null;
    ok.sort((a, b) => {
        const da = want > 0 && a.duration ? Math.abs(a.duration - want) : 99;
        const db = want > 0 && b.duration ? Math.abs(b.duration - want) : 99;
        if (da !== db) return da - db;
        // Dokumen dengan timing kata lebih dulu.
        return (b.timing === 'word') - (a.timing === 'word');
    });
    return ok[0];
}

async function searchApi(query, timeoutMs, base) {
    const params = new URLSearchParams();
    params.set('track', query.title);
    params.set('artist', query.artist);
    if (query.album) params.set('album', query.album);
    const seconds = Math.round(Number(query.duration) || 0);
    if (seconds > 0) params.set('duration', String(seconds));
    const url = base === BINI_BASE ? `${BINI_BASE}/?${params}` : `${BASE}/api/v1?${params}`;
    const data = await fetchJson(url, { timeoutMs }).catch(() => null);
    const results = Array.isArray(data?.results) ? data.results : [];
    return results.map((row) => ({
        isrc: row.isrc || row.id || '',
        title: row.track_name || row.title || '',
        artist: row.artist_name || row.artist || '',
        duration: Number(row.duration) || 0,
        timing: String(row.timing_type || '').toLowerCase(),
        url: row.lyricsUrl || documentUrl(row.isrc || row.id),
    }));
}

async function searchJson(query, timeoutMs) {
    const params = new URLSearchParams();
    params.set('q', `${query.title} ${query.artist}`.trim());
    const data = await fetchJson(`${BASE}/search.json?${params}`, { timeoutMs }).catch(() => null);
    const hits = Array.isArray(data?.hits) ? data.hits : [];
    return hits.map((row) => ({
        isrc: row.isrc || '',
        title: row.title || '',
        artist: row.artist || '',
        duration: Number(row.duration) || 0,
        timing: '',
        url: documentUrl(row.isrc),
    }));
}

   
                                                                                    
   
async function getLrcRedLyrics({ title, artist, album = '', duration = 0, isrc = '' } = {}, { timeoutMs = 4500 } = {}) {
    if (!title || !String(title).trim()) return null;
    const query = { title: String(title).trim(), artist: String(artist || '').trim(), album: String(album || '').trim(), duration };
    const started = Date.now();
    const remaining = () => Math.max(600, timeoutMs - (Date.now() - started));

    let hit = null;
    const known = documentUrl(isrc);
    if (known) hit = { isrc, url: known, title: query.title, artist: query.artist, duration };

    if (!hit) {
        // lrc.red API v1 dan BiniLyrics ditanya bersamaan (backend sama, tapi
        // host berbeda → bila salah satu mati yang lain tetap menjawab).
        const [fromApi, fromBini] = await Promise.all([
            searchApi(query, remaining(), BASE).catch(() => []),
            searchApi(query, remaining(), BINI_BASE).catch(() => []),
        ]);
        hit = pickBest(fromApi, query) || pickBest(fromBini, query);
        if (!hit) hit = pickBest(await searchJson(query, remaining()).catch(() => []), query);
    }
    if (!hit || !hit.url) return null;

    const ttml = await fetchText(hit.url, { timeoutMs: remaining(), headers: { Accept: 'application/ttml+xml, text/xml, */*' } }).catch(() => null);
    if (!ttml || !/<tt[\s>]/i.test(ttml)) return null;
    const lines = parseTtml(ttml);
    if (!lines.length) return null;
    return {
        lines,
        type: isSyncedLines(lines) ? 'synced' : 'plain',
        estimated: false,
        recordDuration: Number(hit.duration) || Number(duration) || 0,
        isrc: hit.isrc || '',
        provider: 'lrcred',
    };
}

module.exports = { getLrcRedLyrics, documentUrl };
