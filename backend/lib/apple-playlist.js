'use strict';
   
                                                                          
                                                                          
                                             
                                                                         
                                                                              
                                                                       
                                                                                 
                         
                                                                               
                                                                             
                                                                                 
                            
   

const TIMEOUT_MS = Number(process.env.APPLE_PLAYLIST_TIMEOUT_MS) || 18_000;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const APPLE_ID_RE = /^pl\.(?:u-)?[A-Za-z0-9_-]{6,64}$/i;

function galat(pesan, kode) {
    const err = new Error(pesan);
    err.code = kode;
    return err;
}

function toText(value, max) {
    const text = String(value == null ? '' : value)
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();
    return max ? text.slice(0, max) : text;
}

   
                                              
            
                                                                
                                                    
                                                             
   
function parseApplePlaylistUrl(input) {
    const raw = String(input == null ? '' : input).trim();
    if (!raw) {
        throw galat('Masukkan URL playlist Apple Music.', 'INVALID_INPUT');
    }

    if (APPLE_ID_RE.test(raw)) {
        return {
            id: raw,
            storefront: 'id',
            canonicalUrl: 'https://music.apple.com/id/playlist/' + raw
        };
    }

    let url;
    try {
        url = new URL(raw);
    } catch (_) {
        throw galat('Input harus berupa URL playlist Apple Music yang valid.', 'INVALID_INPUT');
    }

    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || (host !== 'music.apple.com' && host !== 'embed.music.apple.com' && host !== 'itunes.apple.com')) {
        throw galat('URL harus menggunakan https://music.apple.com.', 'INVALID_INPUT');
    }

    const segments = url.pathname.split('/').filter(Boolean);
    const plIdx = segments.findIndex((s) => s.toLowerCase() === 'playlist');
    if (plIdx === -1) {
        throw galat('URL tersebut bukan URL playlist Apple Music yang valid.', 'INVALID_INPUT');
    }

    const storefront = plIdx >= 1 && /^[a-z]{2}(?:-[a-z]{2})?$/i.test(segments[0]) ? segments[0].toLowerCase() : 'us';
    const lastSeg = segments[segments.length - 1] || '';
    if (!APPLE_ID_RE.test(lastSeg)) {
        throw galat('ID playlist Apple Music (pl....) tidak ditemukan pada URL.', 'INVALID_INPUT');
    }

    const slugPart = segments.length > plIdx + 2 ? segments[plIdx + 1] + '/' : '';
    return {
        id: lastSeg,
        storefront,
        canonicalUrl: 'https://music.apple.com/' + storefront + '/playlist/' + slugPart + lastSeg
    };
}

function formatArtworkUrl(templateOrUrl) {
    const raw = toText(templateOrUrl, 600);
    if (!raw || !/^https:\/\//i.test(raw)) return '';
    return raw
        .replace(/\{w\}/g, '600')
        .replace(/\{h\}/g, '600')
        .replace(/\{c\}/g, 'bb')
        .replace(/\{f\}/g, 'jpg')
        .replace(/\/\d+x\d+[a-zA-Z0-9._-]*\.(jpg|png|webp)(\?.*)?$/i, '/600x600bb.$1');
}

function extractMetaContent(html, prop) {
    const re1 = new RegExp('<meta[^>]+(?:property|name)=["\']' + prop + '["\'][^>]+content=["\']([^"\']+)["\']', 'i');
    const re2 = new RegExp('<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']' + prop + '["\']', 'i');
    const m = html.match(re1) || html.match(re2);
    return m ? toText(m[1], 600) : '';
}

   
                                                                       
                                                           
   
function extractApplePlaylistFromHtml(html, parsedInfo) {
    const sourceHtml = String(html || '');
    const info = parsedInfo || { id: '', canonicalUrl: '' };

    let name = '';
    let owner = '';
    let description = '';
    let cover = '';
    let declaredTotal = 0;
    const rawTracks = [];

    // 1. Ekstrak dari serialized-server-data (paling lengkap: memiliki artistName per lagu)
    const ssdMatch = sourceHtml.match(/<script[^>]*id=["']serialized-server-data["'][^>]*>([\s\S]*?)<\/script>/i);
    if (ssdMatch && ssdMatch[1]) {
        try {
            const ssd = JSON.parse(ssdMatch[1]);
            const walk = (node) => {
                if (!node || typeof node !== 'object') return;
                if (Array.isArray(node)) {
                    for (const item of node) walk(item);
                    return;
                }

                // Header playlist Apple Music storefront
                if (!name && node.itemKind === 'containerDetailHeaderLockup') {
                    if (node.title) name = toText(node.title, 200);
                    else if (Array.isArray(node.items) && node.items[0] && node.items[0].title) {
                        name = toText(node.items[0].title, 200);
                    }
                }
                if (!name && node.contentDescriptor && node.contentDescriptor.kind === 'playlist' && node.title && !node.artistName) {
                    name = toText(node.title, 200);
                }
                if (!owner && typeof node.subtitleLinks === 'object' && Array.isArray(node.subtitleLinks) && node.subtitleLinks[0] && node.subtitleLinks[0].title) {
                    owner = toText(node.subtitleLinks[0].title, 120);
                }
                if (!owner && node.curatorName) {
                    owner = toText(node.curatorName, 120);
                }
                if (!cover && node.artwork && node.artwork.dictionary && node.artwork.dictionary.url && !node.artistName) {
                    cover = formatArtworkUrl(node.artwork.dictionary.url);
                }
                if (!declaredTotal && Number.isFinite(Number(node.trackCount)) && Number(node.trackCount) > 0) {
                    declaredTotal = Number(node.trackCount);
                }

                // Item lagu dalam daftar tracklist storefront
                const isSongNode =
                    (node.contentDescriptor && (node.contentDescriptor.kind === 'song' || node.contentDescriptor.kind === 'musicVideo')) ||
                    (node.title && node.artistName && (node.duration || node.composerName || node.tertiaryLinks || node.isrc));

                if (isSongNode && node.title) {
                    let artist = node.artistName || '';
                    if (!artist && Array.isArray(node.subtitleLinks)) {
                        artist = node.subtitleLinks.map((s) => s && s.title).filter(Boolean).join(', ');
                    }
                    rawTracks.push({
                        name: toText(node.title, 300),
                        artist: toText(artist, 300),
                        durationMs: Number(node.duration) || 0
                    });
                } else if (node.attributes && node.attributes.name && node.attributes.artistName && (node.type === 'songs' || node.type === 'library-songs')) {
                    rawTracks.push({
                        name: toText(node.attributes.name, 300),
                        artist: toText(node.attributes.artistName, 300),
                        durationMs: Number(node.attributes.durationInMillis) || 0
                    });
                }

                for (const key of Object.keys(node)) {
                    walk(node[key]);
                }
            };
            walk(ssd);
        } catch (_) {
            // Lanjut ke fallback JSON-LD bila format berubah
        }
    }

    // 2. Ekstrak / lengkapi dari application/ld+json (MusicPlaylist)
    const ldBlocks = [...sourceHtml.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    for (const block of ldBlocks) {
        try {
            const ld = JSON.parse(block[1]);
            const candidates = Array.isArray(ld) ? ld : [ld];
            for (const item of candidates) {
                if (!item || typeof item !== 'object') continue;
                if (item['@type'] === 'MusicPlaylist' || Array.isArray(item.track)) {
                    if (!name && item.name) name = toText(item.name, 200);
                    if (!description && item.description) description = toText(item.description, 800);
                    if (!owner && item.author) {
                        owner = toText(typeof item.author === 'string' ? item.author : item.author.name, 120);
                    }
                    if (!declaredTotal && Number(item.numTracks) > 0) {
                        declaredTotal = Number(item.numTracks);
                    }
                    if (!rawTracks.length && Array.isArray(item.track)) {
                        for (const tr of item.track) {
                            if (!tr || !tr.name) continue;
                            let trArtist = '';
                            if (tr.byArtist) {
                                trArtist = typeof tr.byArtist === 'string' ? tr.byArtist : (tr.byArtist.name || '');
                            }
                            rawTracks.push({
                                name: toText(tr.name, 300),
                                artist: toText(trArtist, 300),
                                durationMs: 0
                            });
                        }
                    }
                }
            }
        } catch (_) {}
    }

    // 3. Fallback OpenGraph meta
    if (!name) {
        const ogTitle = extractMetaContent(sourceHtml, 'og:title');
        name = toText(ogTitle.replace(/\s+(?:on|di)\s+Apple\s+Music\s*$/i, ''), 200);
    }
    if (!description) {
        description = extractMetaContent(sourceHtml, 'og:description');
    }
    if (!cover) {
        cover = formatArtworkUrl(extractMetaContent(sourceHtml, 'og:image'));
    }
    if (!owner) {
        owner = 'Apple Music';
    }

    // Deduplikasi & rapikan daftar lagu
    const tracks = [];
    const seen = Object.create(null);
    rawTracks.forEach((item, idx) => {
        if (!item || !item.name) return;
        const key = (item.name + '|' + (item.artist || '')).toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        tracks.push({
            index: idx,
            name: item.name,
            artist: item.artist || '',
            durationMs: Number(item.durationMs) || 0
        });
    });

    return {
        id: info.id || '',
        platform: 'apple',
        url: info.canonicalUrl || '',
        name: name || 'Playlist Apple Music',
        owner,
        description,
        cover,
        totalTracks: tracks.length,
        declaredTotalTracks: declaredTotal >= tracks.length ? declaredTotal : tracks.length,
        tracks
    };
}

async function fetchApplePlaylist(input) {
    const info = parseApplePlaylistUrl(input);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    let response;
    try {
        response = await fetch(info.canonicalUrl, {
            method: 'GET',
            redirect: 'follow',
            signal: controller.signal,
            headers: {
                'User-Agent': UA,
                Accept: 'text/html,application/xhtml+xml',
                'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7'
            }
        });
    } catch (err) {
        clearTimeout(timer);
        if (err && err.name === 'AbortError') {
            throw galat('Permintaan ke Apple Music melewati batas waktu.', 'PROVIDER_TIMEOUT');
        }
        throw galat('Gagal menghubungi Apple Music: ' + (err && err.message ? err.message : 'jaringan bermasalah'), 'PROVIDER_UNREACHABLE');
    }
    clearTimeout(timer);

    if (response.status === 404) {
        throw galat('Playlist Apple Music tidak ditemukan atau bersifat pribadi.', 'PROVIDER_REJECTED');
    }
    if (!response.ok) {
        throw galat('Apple Music menolak permintaan (HTTP ' + response.status + ').', 'PROVIDER_REJECTED');
    }

    const html = await response.text();
    const playlist = extractApplePlaylistFromHtml(html, info);
    if (!playlist.tracks.length) {
        throw galat('Playlist ini kosong atau bersifat pribadi sehingga tidak dapat dibaca tanpa token akun Apple Music.', 'EMPTY_PLAYLIST');
    }
    return playlist;
}

module.exports = {
    APPLE_ID_RE,
    parseApplePlaylistUrl,
    extractApplePlaylistFromHtml,
    formatArtworkUrl,
    fetchApplePlaylist
};
