'use strict';
// Source: aksariki541-sketch/rikimusicfy@c517a095; React adaptation documented
// in docs/SPOTIFY-IMPORT-SOURCE.md. Never accept provider keys from the browser.
   
                                                                        
                                                                        
             
                                                                  
                                                                           
                                                                       
                                             
                                                               
                                                                        
                                                                       
                                                                             
                                 
  
                                                                          
                                                                   
  
                                                                             
                                                                            
                                                                            
   

const { ambilIdPlaylist, fetchSpotifyPlaylist } = require('../../lib/spotify-playlist');
const { resolveTracks } = require('../../lib/spotify-resolve');

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 100;
const METADATA_TTL = 10 * 60 * 1000;
const METADATA_CACHE_MAX = 120;

const metadataCache = new Map();
const matchCache = new Map();

function cacheGet(cache, key) {
    const hit = cache.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= Date.now()) {
        cache.delete(key);
        return null;
    }
    return hit.value;
}

function cacheSet(cache, key, value, ttl, max) {
    if (cache.size >= max) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, { value: value, expiresAt: Date.now() + ttl });
}

async function loadPlaylist(id, withCover) {
    const key = id + (withCover ? '|cover' : '');
    const cached = cacheGet(metadataCache, key);
    if (cached) return cached;
    const playlist = await fetchSpotifyPlaylist(id, { withCover: withCover });
    cacheSet(metadataCache, key, playlist, METADATA_TTL, METADATA_CACHE_MAX);
    return playlist;
}

function clampLimit(value) {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return DEFAULT_LIMIT;
    return Math.max(1, Math.min(Math.floor(number), MAX_LIMIT));
}

// Bound original playlist positions, not the first100 surviving unique songs.
function eligibleTracks(tracks, limit) {
    return tracks.filter((track, position) => (Number.isInteger(track.index) ? track.index : position) < limit).slice(0, limit);
}

module.exports = async function spotifyPlaylist(req, res) {
    if (req.method === 'OPTIONS') { res.status(200).end(); return; }
    if (req.method !== 'GET') {
        res.status(405).json({ status: false, creator: 'Rikiz', message: 'Method not allowed' });
        return;
    }

    const query = req.query || {};
    const input = String(query.url || query.id || query.link || query.q || '').trim();

    // Validasi memakai aturan AnaBot: https://open.spotify.com/... atau ID 22 karakter.
    let playlistId;
    try {
        playlistId = ambilIdPlaylist(input);
    } catch (error) {
        res.status(400).json({
            status: false,
            creator: 'Rikiz',
            code: error && error.code ? error.code : 'INVALID_INPUT',
            message: (error && error.message) || 'URL atau ID playlist Spotify tidak valid.'
        });
        return;
    }

    const wantsResolve = String(query.resolve == null ? '1' : query.resolve) !== '0';
    const limit = clampLimit(query.limit);

    try {
        // Fase 1 — metadata. Sampul hanya diambil saat tidak perlu mencocokkan;
        // jalur resolve memakai sampul lagu pertama sebagai sampul playlist.
        const playlist = await loadPlaylist(playlistId, !wantsResolve);
        const tracks = eligibleTracks(playlist.tracks, limit);

        const result = {
            id: playlist.id,
            url: playlist.url,
            name: playlist.name,
            owner: playlist.owner,
            description: playlist.description,
            cover: playlist.cover || '',
            totalTracks: playlist.totalTracks,
            declaredTotalTracks: playlist.declaredTotalTracks,
            limitedTo: Math.min(limit, playlist.totalTracks),
            resolved: false,
            songs: [],
            unmatched: [],
            tracks: tracks.map(function (track) {
                return { index: track.index, name: track.name, artist: track.artist };
            })
        };

        if (!wantsResolve) {
            res.json({ status: true, creator: 'Rikiz', result: result });
            return;
        }

        // Fase 2 — cocokkan ke YouTube Music (siap diputar & disimpan).
        const matched = await resolveTracks(tracks, {
            limit: limit,
            concurrency: 6,
            cache: matchCache
        });

        result.resolved = true;
        result.songs = matched.songs;
        result.unmatched = matched.unmatched;
        result.tracks = [];
        result.songCount = matched.songs.length;
        result.unmatchedCount = matched.unmatched.length;
        if (!result.cover && matched.songs.length) result.cover = matched.songs[0].cover;

        res.json({ status: true, creator: 'Rikiz', result: result });
    } catch (error) {
        const kode = (error && error.code) || 'IMPORT_FAILED';
        const ditolak = kode === 'INVALID_INPUT' || kode === 'EMPTY_PLAYLIST';
        const gagalPenyedia = typeof kode === 'string' && kode.indexOf('PROVIDER') === 0;
        res.status(ditolak ? 400 : (gagalPenyedia ? 502 : 500)).json({
            status: false,
            creator: 'Rikiz',
            code: kode,
            message: (error && error.message) || 'Playlist Spotify gagal diambil.'
        });
    }
};

module.exports.MAX_LIMIT = MAX_LIMIT;
module.exports.DEFAULT_LIMIT = DEFAULT_LIMIT;

module.exports.clampLimit = clampLimit;
module.exports.eligibleTracks = eligibleTracks;
