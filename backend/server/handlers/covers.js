'use strict';
   
                                                                            
                                                                             
                          
                                                                             
                                                                           
                                                                         
                                                                           
                                                   
  
                                                                             
                                                                            
                                                                      
  
            
                                                                             
                                                                        
                                                   
                                                                    
  
                                                                                   
  
                             
                                                                             
                                                                           
                                                                          
                                                                    
                                                                          
                            
   

const { searchYouTubeMusic, toSiteSongs } = require('../../lib/ytm-search.js');
const { hdCover, titleScore, artistScore } = require('../../lib/spotify-resolve.js');

const MAX_ITEMS = 40;
const CONCURRENCY = 6;
const ITEM_TIMEOUT_MS = Math.max(1500, Number(process.env.COVERS_ITEM_TIMEOUT_MS || 5000));
const TOTAL_BUDGET_MS = Math.max(3000, Number(process.env.COVERS_BUDGET_MS || 12000));
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const cache = new Map(); // videoId -> { url, at }

function isAlbumArt(url) {
    const u = String(url || '');
    return u.indexOf('googleusercontent.com') !== -1 || u.indexOf('ggpht.com') !== -1;
}

function withTimeout(promise, ms) {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), ms);
        Promise.resolve(promise)
            .then((value) => { clearTimeout(timer); resolve(value); })
            .catch(() => { clearTimeout(timer); resolve(null); });
    });
}

function cleanItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const videoId = String(raw.videoId || raw.id || '').trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
    return {
        videoId,
        title: String(raw.title || '').trim().slice(0, 160),
        artist: String(raw.artist || '').trim().slice(0, 160)
    };
}

function parseItems(req) {
    const raw = req.query.items || req.body?.items;
    if (Array.isArray(raw)) return raw.map(cleanItem).filter(Boolean);

    if (typeof raw === 'string' && raw.trim()) {
        let text = raw.trim();
        // base64url JSON (aman untuk URL panjang)
        if (text.charAt(0) === '[') {
            try {
                const arr = JSON.parse(text);
                if (Array.isArray(arr)) return arr.map(cleanItem).filter(Boolean);
            } catch (_) {                                }
        } else {
            try {
                const decoded = Buffer.from(text.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
                const arr = JSON.parse(decoded);
                if (Array.isArray(arr)) return arr.map(cleanItem).filter(Boolean);
            } catch (_) {                                }
        }
        // format ringkas: "videoId|judul|artis~videoId|judul|artis"
        return text.split('~').map((chunk) => {
            const parts = chunk.split('|');
            return cleanItem({ videoId: parts[0], title: parts[1], artist: parts[2] });
        }).filter(Boolean);
    }

    const q = String(req.query.q || '').trim();
    if (q) {
        return q.split('~').map((chunk) => {
            const parts = chunk.split('|');
            return cleanItem({ videoId: parts[0], title: parts[1], artist: parts[2] });
        }).filter(Boolean);
    }
    return [];
}

   
                                                      
                                                                       
                                                                          
                                            
   
async function resolveOne(item) {
    const hit = cache.get(item.videoId);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.url;

    const query = [item.title, item.artist].filter(Boolean).join(' ').trim() || item.videoId;
    let songs = [];
    try {
        const payload = await searchYouTubeMusic(query, 'songs', 8);
        songs = toSiteSongs(payload, { limit: 8 });
    } catch (_) {
        songs = [];
    }

    // Skor memakai fungsi pencocokan yang sama dengan impor Spotify
    // (titleScore 0–60, artistScore 0–28) — bukan persentase, jadi ambang di
    // bawah ini memakai skala itu.
    const rank = (song) => {
        const ts = item.title ? titleScore(item.title, song.title) : 30;
        const as = item.artist ? artistScore(item.artist, song.artist) : 14;
        return ts + as;
    };

    let best = null;
    for (const song of songs) {
        const score = rank(song) + (isAlbumArt(song.thumbnail) ? 8 : 0);
        if (!best || score > best.score) best = { song, score };
    }

    let url = '';
    if (best && best.song) {
        url = hdCover(best.song.thumbnail, best.song.videoId);
        // Kalau hasil terbaik hanya thumbnail video, cari kandidat album art
        // lain yang judulnya masih mirip sebelum menyerah.
        if (!isAlbumArt(url)) {
            const alt = songs
                .filter((s) => isAlbumArt(s.thumbnail) && (!item.title || titleScore(item.title, s.title) >= 30))
                .sort((a, b) => rank(b) - rank(a))[0];
            if (alt) url = hdCover(alt.thumbnail, alt.videoId);
        }
    }
    if (!url) url = hdCover('', item.videoId);

    cache.set(item.videoId, { url, at: Date.now() });
    return url;
}

async function mapLimit(items, limit, worker) {
    const results = new Array(items.length);
    let cursor = 0;
    const runners = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
        while (cursor < items.length) {
            const index = cursor++;
            results[index] = await worker(items[index], index);
        }
    });
    await Promise.all(runners);
    return results;
}

module.exports = async (req, res) => {
    if (req.method === 'OPTIONS') { res.status(200).end(); return; }
    if (req.method !== 'GET' && req.method !== 'POST') {
        res.status(405).json({ status: false, message: 'Method not allowed' });
        return;
    }

    const all = parseItems(req);
    if (!all.length) {
        res.status(400).json({ status: false, message: 'Parameter items wajib diisi' });
        return;
    }
    const items = all.slice(0, MAX_ITEMS);

    const startedAt = Date.now();
    const urls = await mapLimit(items, CONCURRENCY, (item) => {
        const left = TOTAL_BUDGET_MS - (Date.now() - startedAt);
        if (left <= 250) return Promise.resolve(hdCover('', item.videoId));
        return withTimeout(resolveOne(item), Math.min(ITEM_TIMEOUT_MS, left))
            .then((url) => url || hdCover('', item.videoId));
    });

    const covers = {};
    let resolved = 0;
    items.forEach((item, i) => {
        const url = urls[i] || '';
        if (!url) return;
        covers[item.videoId] = url;
        if (isAlbumArt(url)) resolved++;
    });

    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).json({
        status: true,
        creator: 'Rikiz',
        result: { covers, resolved, total: items.length, truncated: all.length > items.length }
    });
};
