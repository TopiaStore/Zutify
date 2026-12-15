'use strict';
   
                                                                        
                                                                       
                                                                              
                                                              
                                                                      
                                                                 
                                                                        
                                                                       
  
                                                                        
                                                                      
  
                                                                       
                                                                    
   

const axios = require('axios');

const API_URL = process.env.ANABOT_API_URL
    || (process.env.ANABOT_BASE_URL ? String(process.env.ANABOT_BASE_URL).replace(/\/+$/, '') + '/api/spotify/playlist' : 'https://anabot.my.id/api/spotify/playlist');
// AnaBot's documented shared free-tier key; never use a paid/private key from the source repo.
const API_KEY = process.env.ANABOT_API_KEY || process.env.ANABOT_APIKEY || 'freeApikey';
const TIMEOUT_MS = Number(process.env.ANABOT_TIMEOUT_MS) || 20_000;

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;

function galat(pesan, kode) {
    const error = new Error(pesan);
    error.code = kode;
    return error;
}

                                                                        
                                                   
function siapkanMasukan(input) {
    const nilai = String(input == null ? '' : input).trim();
    const uri = nilai.match(/^spotify:playlist:([A-Za-z0-9]{22})$/i);
    return uri ? uri[1] : nilai;
}

function ambilIdPlaylist(input) {
    const nilai = siapkanMasukan(input);

    if (!nilai) {
        throw galat('Masukkan URL atau ID playlist Spotify.', 'INVALID_INPUT');
    }

    if (SPOTIFY_ID.test(nilai)) return nilai;

    let url;
    try {
        url = new URL(nilai);
    } catch {
        throw galat('Input harus berupa URL atau ID playlist Spotify yang valid.', 'INVALID_INPUT');
    }

    if (url.protocol !== 'https:' || url.hostname !== 'open.spotify.com' || url.username || url.password || url.port) {
        throw galat('URL harus menggunakan https://open.spotify.com.', 'INVALID_INPUT');
    }

    const cocok = url.pathname.match(
        /(?:^|\/)playlist\/([A-Za-z0-9]{22})(?:\/|$)/
    );

    if (!cocok) {
        throw galat('URL tersebut bukan URL playlist Spotify yang valid.', 'INVALID_INPUT');
    }

    return cocok[1];
}

function pesanApi(data) {
    if (!data || typeof data !== 'object') return '';

    if (typeof data.error === 'string') {
        return data.error.trim();
    }

    if (data.error && typeof data.error.message === 'string') {
        return data.error.message.trim();
    }

    if (typeof data.message === 'string') {
        return data.message.trim();
    }

    return '';
}

async function ambilPlaylist(id) {
    let response;

    try {
        response = await axios.get(API_URL, {
            params: {
                id,
                apikey: API_KEY
            },
            headers: {
                Accept: 'application/json'
            },
            timeout: TIMEOUT_MS,
            responseType: 'text',
            validateStatus: () => true
        });
    } catch (error) {
        if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
            throw galat(`Permintaan timeout setelah ${TIMEOUT_MS / 1000} detik.`, 'PROVIDER_TIMEOUT');
        }

        throw galat(`Gagal menghubungi AnaBot: ${error.message}`, 'PROVIDER_UNREACHABLE');
    }

    let data;

    try {
        data = JSON.parse(response.data);
    } catch {
        const prefix =
            response.status < 200 || response.status >= 300
                ? `HTTP ${response.status}: `
                : '';

        throw galat(`${prefix}Respons API bukan JSON yang valid.`, 'PROVIDER_INVALID');
    }

    if (response.status < 200 || response.status >= 300) {
        throw galat(
            `HTTP ${response.status}: ${pesanApi(data) || 'Permintaan gagal.'}`,
            'PROVIDER_REJECTED'
        );
    }

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw galat('Struktur respons API tidak valid.', 'PROVIDER_INVALID');
    }

    if (data.success !== true) {
        throw galat(
            `API gagal: ${pesanApi(data) || 'Tidak ada pesan kesalahan.'}`,
            'PROVIDER_REJECTED'
        );
    }

    if (
        !data.result ||
        typeof data.result !== 'object' ||
        Array.isArray(data.result)
    ) {
        throw galat('Data playlist tidak ditemukan dalam respons API.', 'PROVIDER_INVALID');
    }

    if (!Array.isArray(data.result.tracks)) {
        throw galat(
            'Respons API tidak valid: daftar tracks tidak tersedia.',
            'PROVIDER_INVALID'
        );
    }

    return data.result;
}

                                                                        
                                                                         
                                                                        

function spotifyPlaylistUrl(id) {
    return 'https://open.spotify.com/playlist/' + id;
}

function toText(value, max) {
    const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    return max ? text.slice(0, max) : text;
}

function normalizeTrack(item, index) {
    if (!item) return null;
    if (typeof item === 'string') {
        const text = toText(item, 300);
        return text ? { index: index, name: text, artist: '' } : null;
    }
    const name = toText(item.name || item.title || item.song || item.track || item.trackName, 300);
    let artist = item.artist || item.artists || item.artistName || item.singer || '';
    if (Array.isArray(artist)) artist = artist.map(function (a) { return (a && (a.name || a)) || ''; }).join(', ');
    else if (artist && typeof artist === 'object') artist = artist.name || '';
    return name ? { index: index, name: name, artist: toText(artist, 300) } : null;
}

                                                                         
function normalizePlaylistPayload(result, id) {
    const data = (result && typeof result === 'object') ? result : {};
    const rawTracks = Array.isArray(data.tracks) ? data.tracks : [];

    const tracks = [];
    const seen = Object.create(null);
    rawTracks.forEach(function (item, index) {
        const track = normalizeTrack(item, index);
        if (!track) return;
        const key = (track.name + '|' + track.artist).toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        tracks.push(track);
    });

    const declared = Number(data.total_tracks);
    const playlistId = toText(data.id, 64) || id;

    return {
        id: playlistId,
        url: spotifyPlaylistUrl(playlistId),
        uri: toText(data.uri, 120),
        name: toText(data.name || data.title || 'Playlist Spotify', 200),
        owner: toText(data.owner || data.user || data.creator, 120),
        description: toText(data.description || data.desc, 800),
        cover: '',
        totalTracks: tracks.length,
        declaredTotalTracks: Number.isFinite(declared) && declared > 0 ? declared : tracks.length,
        tracks: tracks
    };
}

                                                                                
async function ambilSampul(id) {
    try {
        const response = await axios.get('https://open.spotify.com/oembed', {
            params: { url: spotifyPlaylistUrl(id) },
            headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; Zutify/3.10)' },
            timeout: 6000,
            validateStatus: () => true
        });
        const cover = toText(response.data && response.data.thumbnail_url, 500);
        return /^https:\/\//i.test(cover) ? cover : '';
    } catch (_) {
        return '';
    }
}

                                                                                    
async function ambilPlaylistEmbedFallback(id) {
    try {
        const response = await axios.get('https://open.spotify.com/embed/playlist/' + id, {
            headers: {
                Accept: 'text/html,application/xhtml+xml',
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
            },
            timeout: 12000,
            responseType: 'text',
            validateStatus: () => true
        });
        if (response.status < 200 || response.status >= 300 || typeof response.data !== 'string') return null;
        const m = response.data.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
        if (!m || !m[1]) return null;
        const json = JSON.parse(m[1]);
        const entity = json && json.props && json.props.pageProps && json.props.pageProps.state && json.props.pageProps.state.data && json.props.pageProps.state.data.entity;
        if (!entity || !Array.isArray(entity.trackList) || !entity.trackList.length) return null;
        const sources = entity.visualIdentity && entity.visualIdentity.image || (entity.coverArt && entity.coverArt.sources) || [];
        const bestCover = Array.isArray(sources) && sources.length ? (sources[sources.length - 1].url || sources[0].url || '') : '';
        return {
            id: id,
            name: entity.name || entity.title || 'Playlist Spotify',
            owner: entity.subtitle || 'Spotify',
            description: '',
            uri: entity.uri || ('spotify:playlist:' + id),
            total_tracks: entity.trackList.length,
            cover: bestCover,
            tracks: entity.trackList.map(function (t) {
                return {
                    name: t && (t.title || t.name) || '',
                    artist: t && (t.subtitle || t.artist) || ''
                };
            })
        };
    } catch (_) {
        return null;
    }
}

   
                                                        
                                                                        
                                           
   
async function fetchSpotifyPlaylist(id, options) {
    const opts = options || {};
    if (!SPOTIFY_ID.test(String(id || ''))) {
        throw galat('Input harus berupa URL atau ID playlist Spotify yang valid.', 'INVALID_INPUT');
    }

    let rawResult = null;
    let primaryError = null;
    try {
        rawResult = await ambilPlaylist(id);
    } catch (err) {
        primaryError = err;
        rawResult = await ambilPlaylistEmbedFallback(id);
        if (!rawResult) throw primaryError;
    }

    const playlist = normalizePlaylistPayload(rawResult, id);
    if (!playlist.tracks.length) {
        const fb = await ambilPlaylistEmbedFallback(id);
        if (fb) {
            const fbPlaylist = normalizePlaylistPayload(fb, id);
            if (fbPlaylist.tracks.length) {
                fbPlaylist.cover = fb.cover || (opts.withCover !== false ? await ambilSampul(fbPlaylist.id) : '');
                return fbPlaylist;
            }
        }
        throw galat('Playlist ini tidak berisi lagu yang bisa dibaca. Pastikan playlist bersifat publik.', 'EMPTY_PLAYLIST');
    }
    if (rawResult && rawResult.cover && /^https:\/\//i.test(rawResult.cover)) {
        playlist.cover = rawResult.cover;
    } else if (opts.withCover !== false) {
        playlist.cover = await ambilSampul(playlist.id);
    }
    return playlist;
}

module.exports = {
    API_URL,
    API_KEY,
    TIMEOUT_MS,
    SPOTIFY_ID,
    spotifyPlaylistUrl,
    ambilIdPlaylist,
    pesanApi,
    ambilPlaylist,
    ambilSampul,
    normalizeTrack,
    normalizePlaylistPayload,
    fetchSpotifyPlaylist
};
