const https = require('https');

const BASE_URL = 'https://lrclib.net';
const USER_AGENT = 'MusicPlayer/1.0';
const TIMEOUT = 12000;

// LRCLIB sering membalas 503 "ServerOverloaded" hanya untuk beberapa detik.
// Tanpa retry, lirik yang sebenarnya ADA ikut hilang, lalu pemutar jatuh ke
// transkrip (lambat) atau menampilkan "lirik tidak tersedia" secara acak.
const RETRY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const RETRY_DELAYS = [350, 900, 1600];

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function requestOnce(path) {
    return new Promise((resolve, reject) => {
        const url = new URL(path, BASE_URL);
        const options = {
            hostname: url.hostname,
            path: url.pathname + url.search,
            method: 'GET',
            headers: {
                'User-Agent': USER_AGENT,
                'Accept': 'application/json',
            },
            timeout: TIMEOUT,
        };

        const req = https.request(options, (res) => {
            let data = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                if (res.statusCode === 404) return resolve(null);
                if (res.statusCode < 200 || res.statusCode >= 300) {
                    const err = new Error(`HTTP ${res.statusCode}: ${data.slice(0, 200)}`);
                    err.statusCode = res.statusCode;
                    err.retryable = RETRY_STATUS.has(res.statusCode);
                    return reject(err);
                }
                try {
                    resolve(data ? JSON.parse(data) : null);
                } catch (e) {
                    reject(new Error('Invalid JSON response'));
                }
            });
        });

        req.on('timeout', () => {
            req.destroy();
            const err = new Error('Request timeout');
            err.retryable = true;
            reject(err);
        });
        req.on('error', (err) => { err.retryable = true; reject(err); });
        req.end();
    });
}

async function request(path) {
    let lastError = null;
    for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
        try {
            return await requestOnce(path);
        } catch (err) {
            lastError = err;
            if (!err || !err.retryable) throw err;
            if (attempt < RETRY_DELAYS.length) await sleep(RETRY_DELAYS[attempt]);
        }
    }
    throw lastError || new Error('Request gagal');
}

function toArray(data) {
    if (!data) return [];
    if (Array.isArray(data)) return data;
    if (typeof data === 'object') return [data];
    return [];
}

function hasSynced(item) {
    return !!item && typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim() !== '';
}

function hasLyrics(item) {
    return hasSynced(item) ||
        (!!item && typeof item.plainLyrics === 'string' && item.plainLyrics.trim() !== '');
}

function mapItem(item) {
    return {
        id: item.id,
        trackName: item.trackName || item.name || null,
        artistName: item.artistName || null,
        albumName: item.albumName || null,
        duration: typeof item.duration === 'number' ? item.duration : (parseFloat(item.duration) || null),
        instrumental: !!item.instrumental,
        hasWordSync: !!item.hasWordSync,
        syncedLyrics: item.syncedLyrics || null,
        plainLyrics: item.plainLyrics || null,
    };
}

function durationDelta(rec, duration) {
    const d = parseFloat(rec && rec.duration);
    if (!(duration > 0) || !isFinite(d) || d <= 0) return Infinity;
    return Math.abs(d - duration);
}

   
                                                
  
                                                                         
                                                                       
                                                                         
                                                                         
                                                     
  
                    
                                                        
                                  
                                 
                                              
                                              
   
function rankOf(rec, duration) {
    const synced = hasSynced(rec);
    const delta = durationDelta(rec, duration);
    if (synced && delta <= 3) return 0;
    if (synced && delta <= 12) return 1;
    if (!synced && delta <= 3) return 2;
    if (synced) return 3;
    return 4;
}

function pickRecord(records, { duration = 0 } = {}) {
    const list = (records || []).filter(hasLyrics);
    if (!list.length) return null;

    let best = null;
    for (const rec of list) {
        const rank = rankOf(rec, duration);
        const delta = durationDelta(rec, duration);
        if (!best ||
            rank < best.rank ||
            (rank === best.rank && delta < best.delta - 0.5) ||
            (rank === best.rank && Math.abs(delta - best.delta) <= 0.5 && hasSynced(rec) && !hasSynced(best.rec))) {
            best = { rec, rank, delta };
        }
    }
    return best.rec;
}

   
                                        
                                                      
   
async function searchLyrics(query) {
    if (!query || typeof query !== 'string' || query.trim() === '') {
        return { success: false, error: 'Query tidak boleh kosong', query: query || '', total: 0, results: [] };
    }

    const keyword = query.trim();

    try {
        const data = await request(`/api/search?q=${encodeURIComponent(keyword)}`);
        if (data && !Array.isArray(data)) {
            return { success: false, error: 'Response tidak valid (bukan array)', query: keyword, total: 0, results: [] };
        }

        const results = toArray(data)
            .filter((item) => typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim() !== '')
            .map(mapItem);

        return { success: true, query: keyword, total: results.length, results };
    } catch (err) {
        return { success: false, error: err.message || 'Terjadi kesalahan saat request', query: keyword, total: 0, results: [] };
    }
}

   
                                                                           
                                                                                                             
                                                           
   
async function searchCandidates(params = {}) {
    const qs = new URLSearchParams();
    if (params.trackName) qs.set('track_name', params.trackName);
    if (params.artistName) qs.set('artist_name', params.artistName);
    if (params.albumName) qs.set('album_name', params.albumName);
    if (params.q) qs.set('q', params.q);
    if (![...qs.keys()].length) return [];

    try {
        const data = await request(`/api/search?${qs.toString()}`);
        const list = toArray(data).filter(hasLyrics);
        return params.syncedOnly ? list.filter(hasSynced).map(mapItem) : list.map(mapItem);
    } catch (e) {
        return [];
    }
}

   
                                                                 
                                                                                 
  
                                                                             
                                                                
  
                                  
   
async function getLyrics({ trackName, artistName, albumName, duration } = {}) {
    if (!trackName || !artistName) return null;

    const dur = parseFloat(duration) || 0;
    const pool = [];

    const attempts = [];
    if (dur > 0) {
        attempts.push({ kind: 'get', params: { track_name: trackName, artist_name: artistName, duration: Math.round(dur) } });
    }
    attempts.push({ kind: 'get', params: { track_name: trackName, artist_name: artistName } });
    if (albumName) {
        attempts.push({ kind: 'get', params: { track_name: trackName, artist_name: artistName, album_name: albumName } });
    }
    attempts.push({ kind: 'search', params: { q: `${trackName} ${artistName}` } });

    for (const attempt of attempts) {
        try {
            const path = attempt.kind === 'search'
                ? `/api/search?q=${encodeURIComponent(attempt.params.q)}`
                : `/api/get?${new URLSearchParams(attempt.params).toString()}`;
            const data = await request(path);

            if (attempt.kind === 'search') {
                pool.push(...toArray(data).filter(hasLyrics).map(mapItem));
            } else if (data && typeof data === 'object' && hasLyrics(data)) {
                pool.push(mapItem(data));
            }
        } catch (e) {                               }

        // Berhenti lebih awal hanya kalau sudah dapat synced yang durasinya pas.
        // Ini menghemat request supaya tidak kena rate-limit LRCLIB.
        if (pool.some((rec) => hasSynced(rec) && durationDelta(rec, dur) <= 3)) break;
    }

    return pickRecord(pool, { duration: dur });
}

module.exports = {
    searchLyrics,
    searchCandidates,
    getLyrics,
    hasLyrics,
    hasSynced,
    pickRecord,
    durationDelta,
};
