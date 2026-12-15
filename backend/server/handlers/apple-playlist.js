'use strict';
   
                                                                   
                                                                   
                                                                    
                                                                               
   

const { parseApplePlaylistUrl, fetchApplePlaylist } = require('../../lib/apple-playlist');
const { resolveTracks } = require('../../lib/spotify-resolve');

const MAX_TRACKS = 100;
const PLAYLIST_CACHE_TTL_MS = 10 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 8;

const playlistCache = new Map();
const trackCache = new Map();
const rateBuckets = new Map();

function clientKey(req) {
    const forwarded = String((req.headers && req.headers['x-forwarded-for']) || '').split(',')[0].trim();
    return forwarded || (req.socket && req.socket.remoteAddress) || 'local';
}

function checkRateLimit(req) {
    const now = Date.now();
    const key = clientKey(req);
    const recent = (rateBuckets.get(key) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
    if (recent.length >= RATE_MAX_REQUESTS) {
        rateBuckets.set(key, recent);
        return false;
    }
    recent.push(now);
    if (rateBuckets.size > 500) rateBuckets.clear();
    rateBuckets.set(key, recent);
    return true;
}

function statusForError(code) {
    if (code === 'INVALID_INPUT') return 400;
    if (code === 'EMPTY_PLAYLIST') return 422;
    if (code === 'PROVIDER_TIMEOUT') return 504;
    if (code === 'PROVIDER_REJECTED' || code === 'PROVIDER_INVALID' || code === 'PROVIDER_UNREACHABLE') return 502;
    return 500;
}

function clampLimit(raw) {
    const parsed = parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return MAX_TRACKS;
    return Math.min(parsed, MAX_TRACKS);
}

module.exports = async function applePlaylistHandler(req, res) {
    res.setHeader('Cache-Control', 'no-store');

    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET') {
        return res.status(405).json({ status: false, code: 'METHOD_NOT_ALLOWED', message: 'Gunakan metode GET.' });
    }

    const rawInput = (req.query && (req.query.url || req.query.id)) || '';
    const limit = clampLimit(req.query && req.query.limit);
    const metaOnly = String((req.query && req.query.meta) || '') === '1';

    let info;
    try {
        info = parseApplePlaylistUrl(rawInput);
    } catch (error) {
        return res.status(400).json({
            status: false,
            code: error.code || 'INVALID_INPUT',
            message: error.message
        });
    }

    if (!checkRateLimit(req)) {
        return res.status(429).json({
            status: false,
            code: 'RATE_LIMITED',
            message: 'Terlalu banyak permintaan impor. Tunggu sebentar lalu coba lagi.'
        });
    }

    try {
        const cacheKey = info.storefront + ':' + info.id;
        let playlist = null;
        const cached = playlistCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            playlist = cached.value;
        } else {
            playlist = await fetchApplePlaylist(rawInput);
            if (playlistCache.size > 120) playlistCache.clear();
            playlistCache.set(cacheKey, { value: playlist, expiresAt: Date.now() + PLAYLIST_CACHE_TTL_MS });
        }

        const header = {
            id: playlist.id,
            platform: 'apple',
            url: playlist.url,
            name: playlist.name,
            owner: playlist.owner,
            description: playlist.description,
            cover: playlist.cover,
            totalTracks: playlist.totalTracks,
            declaredTotalTracks: playlist.declaredTotalTracks,
            truncated: playlist.totalTracks > limit,
            limit: limit,
            platformNote: 'Ekstraksi publik Apple Music membaca metadata web legal hingga 100 lagu pertama pada playlist publik tanpa memerlukan token akun Apple Music.'
        };

        if (metaOnly) {
            return res.status(200).json({
                status: true,
                playlist: header,
                tracks: playlist.tracks.slice(0, limit)
            });
        }

        const resolved = await resolveTracks(playlist.tracks, {
            limit: limit,
            concurrency: 6,
            cache: trackCache
        });

        const songs = (resolved.songs || []).map((s) => Object.assign({}, s, { source: 'apple' }));

        return res.status(200).json({
            status: true,
            playlist: header,
            matchedCount: songs.length,
            requestedCount: resolved.total,
            unmatchedCount: resolved.unmatched.length,
            songs: songs,
            unmatched: resolved.unmatched
        });
    } catch (error) {
        const status = statusForError(error && error.code);
        return res.status(status).json({
            status: false,
            code: (error && error.code) || 'INTERNAL_ERROR',
            message: (error && error.message) || 'Terjadi kesalahan saat mengimpor playlist Apple Music.'
        });
    }
};
