'use strict';
   
                                                
                                                
                                                                              
                                                              
                                                                            
                                                                           
                                                                       
  
                                                                           
                  
   

const { searchYouTubeMusic, toSiteSongs } = require('./ytm-search');

const ACCEPT_SCORE = 40;
const MAX_SEARCH_RESULTS = 5;

const NOISE = /\b(feat|featuring|ft|with|prod|remaster|remastered|version|versi|deluxe|explicit|official|audio|video|lyric|lyrics|hd|hq)\b/g;
const NOISE_TEST = /\b(feat|featuring|ft|with|prod|remaster|remastered|version|versi|deluxe|explicit|official|audio|video|lyric|lyrics|hd|hq)\b/i;
const BRACKETS = /[\(\[\{]([^\)\]\}]*)[\)\]\}]/g;

                                                      
function normalize(text) {
    return String(text == null ? '' : text)
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

                                                                                 
function tokens(text) {
    return normalize(text).split(' ').filter(Boolean);
}

function coreTokens(text) {
    return tokens(text).filter(function (t) { return t.length > 1; });
}

function overlapCount(a, b) {
    const setB = new Set(b);
    let count = 0;
    const seen = new Set();
    a.forEach(function (token) {
        if (seen.has(token)) return;
        seen.add(token);
        if (setB.has(token)) count++;
    });
    return count;
}

function titleScore(wanted, found) {
    const a = normalize(wanted);
    const b = normalize(found);
    if (!a || !b) return 0;
    if (a === b) return 60;
    if (b.indexOf(a) === 0 || a.indexOf(b) === 0) return 45;
    if (b.indexOf(a) !== -1 || a.indexOf(b) !== -1) return 38;
    const at = coreTokens(wanted);
    if (!at.length) return 0;
    const ratio = overlapCount(at, coreTokens(found)) / at.length;
    return Math.round(ratio * 36);
}

function artistScore(wanted, found) {
    const at = coreTokens(String(wanted || '').split(/,|&|feat\.?|ft\.?/i).join(' '));
    if (!at.length) return 12; // artis tidak diketahui → jangan menghukum
    const bt = coreTokens(found);
    if (!bt.length) return 0;
    if (overlapCount(at, bt) > 0) return 28;
    // Artis ditulis berbeda (mis. "Noah" vs "NOAH Band") tetap diberi sedikit.
    return 0;
}

function versionPenalty(wanted, found) {
    const w = normalize(wanted);
    const f = normalize(found);
    let penalty = 0;
    ['sped up', 'slowed', 'reverb', 'nightcore', 'instrumental', 'karaoke', 'cover'].forEach(function (marker) {
        if (f.indexOf(marker) !== -1 && w.indexOf(marker) === -1) penalty += 22;
    });
    if (/\blive\b/.test(f) && !/\blive\b/.test(w)) penalty += 12;
    return penalty;
}

                                                        
function scoreCandidate(track, song) {
    if (!track || !song) return 0;
    const title = titleScore(track.name, song.title);
    const artist = artistScore(track.artist, song.artist);
    const penalty = versionPenalty(track.name || '', (song.title || '') + ' ' + (song.album || ''));
    const score = title + artist - penalty;
    return Math.max(0, Math.min(100, score));
}

function betterCandidate(current, candidate) {
    if (!current) return candidate;
    if (candidate.score !== current.score) return candidate.score > current.score ? candidate : current;
    return candidate.album ? current : candidate;
}

                                                                              
function hdCover(url, videoId) {
    if (!url && videoId) return 'https://i.ytimg.com/vi_webp/' + videoId + '/hqdefault.webp';
    if (!url) return '';
    let hd = String(url);
    // v3.15.7: penanda `...-rw` dan `=s800-c-...` MEMOTONG gambar (center crop),
    // sehingga sampul hasil impor tampak "tidak sesuai". Pakai ukuran album art
    // YT Music (=w800-h800-l90-rj) yang utuh, atau thumbnail 16:9 apa adanya.
    if (hd.indexOf('googleusercontent.com') !== -1 || hd.indexOf('ggpht.com') !== -1) {
        if (/=w\d+-h\d+/i.test(hd)) hd = hd.replace(/=w\d+-h\d+[^?#]*/i, '=w800-h800-l90-rj');
        else if (/=s\d+/i.test(hd)) hd = hd.replace(/=s\d+[^?#]*/i, '=w800-h800-l90-rj');
        else if (/=w\d+/i.test(hd)) hd = hd.replace(/=w\d+[^?#]*/i, '=w800-h800-l90-rj');
    } else if (hd.indexOf('ytimg.com') !== -1 || hd.indexOf('img.youtube.com') !== -1) {
        hd = hd.replace('img.youtube.com/vi/', 'i.ytimg.com/vi/')
               .replace(/\/(maxres|sd|mq|hq|)default\.(jpg|jpeg|png|webp)/i, '/hqdefault.jpg');
    }
    return hd;
}

                                                                               
function cleanTitle(name) {
    let text = String(name == null ? '' : name);
    text = text.replace(BRACKETS, function (match, inner) {
        return NOISE_TEST.test(inner) ? ' ' : match;
    });
    text = text.replace(NOISE, ' ');
    text = text.replace(/[\(\[\{\)\]\}]/g, ' ');
    text = text.replace(/\s+-\s*$/g, ' ');
    return text.replace(/\s+/g, ' ').trim();
}

function buildQuery(track) {
    const name = cleanTitle(track && track.name);
    const artist = String(track && track.artist || '').split(/,|&|feat\.?|ft\.?/i)[0].trim();
    return (name + ' ' + artist).trim();
}

                                                                            
function toSong(track, match) {
    return {
        id: match.videoId,
        videoId: match.videoId,
        title: String(track.name || match.title || '').slice(0, 300),
        artist: String(track.artist || match.artist || '').slice(0, 300),
        cover: hdCover(match.thumbnail, match.videoId),
        artistId: match.artistId || '',
        album: match.album || '',
        duration: match.duration || '',
        ytUrl: 'https://music.youtube.com/watch?v=' + match.videoId,
        source: 'spotify'
    };
}

   
                                           
                                                                         
   
async function matchTrack(track) {
    const query = buildQuery(track);
    if (!query) return { song: null, score: 0, reason: 'EMPTY_QUERY' };

    let payload;
    try {
        payload = await searchYouTubeMusic(query, 'songs', MAX_SEARCH_RESULTS);
    } catch (error) {
        return { song: null, score: 0, reason: 'SEARCH_FAILED' };
    }

    const candidates = toSiteSongs(payload, { limit: MAX_SEARCH_RESULTS });
    if (!candidates.length) return { song: null, score: 0, reason: 'NO_RESULT' };

    let best = null;
    for (const song of candidates) {
        const score = scoreCandidate(track, song);
        best = betterCandidate(best, { score: score, song: song, videoId: song.videoId, title: song.title, artist: song.artist, album: song.album, artistId: song.artistId, duration: song.duration, thumbnail: song.thumbnail });
    }

    if (!best || best.score < ACCEPT_SCORE) {
        return { song: null, score: best ? best.score : 0, reason: 'LOW_CONFIDENCE' };
    }
    return { song: toSong(track, best), score: best.score, reason: 'OK' };
}

                                                 
async function runPool(items, concurrency, worker) {
    const results = new Array(items.length);
    let cursor = 0;
    const size = Math.max(1, Math.min(concurrency || 1, items.length || 1));
    const runners = [];
    for (let i = 0; i < size; i++) {
        runners.push((async function () {
            while (true) {
                const index = cursor++;
                if (index >= items.length) return;
                results[index] = await worker(items[index], index);
            }
        })());
    }
    await Promise.all(runners);
    return results;
}

   
                                  
                                                      
                                                                                            
   
async function resolveTracks(tracks, options) {
    const opts = options || {};
    const limit = Math.max(1, Math.min(Number(opts.limit) || 100, tracks.length || 1));
    const concurrency = Math.max(1, Math.min(Number(opts.concurrency) || 6, 10));
    const cache = opts.cache instanceof Map ? opts.cache : null;
    const list = tracks.slice(0, limit);

    const results = await runPool(list, concurrency, async function (track) {
        const cacheKey = normalize(track.name) + '|' + normalize(track.artist);
        if (cache && cache.has(cacheKey)) {
            const hit = cache.get(cacheKey);
            if (hit && hit.expiresAt > Date.now()) return hit.value;
        }
        const outcome = await matchTrack(track);
        if (cache) {
            if (cache.size > 800) cache.clear();
            cache.set(cacheKey, { value: outcome, expiresAt: Date.now() + 30 * 60 * 1000 });
        }
        return outcome;
    });

    const songs = [];
    const unmatched = [];
    const seen = Object.create(null);

    results.forEach(function (outcome, index) {
        const track = list[index];
        if (outcome && outcome.song && !seen[outcome.song.videoId]) {
            seen[outcome.song.videoId] = true;
            songs.push(outcome.song);
        } else {
            unmatched.push({
                index: index,
                name: track.name,
                artist: track.artist || '',
                reason: outcome ? outcome.reason : 'UNKNOWN'
            });
        }
    });

    return { songs: songs, unmatched: unmatched, total: list.length };
}

module.exports = {
    ACCEPT_SCORE,
    normalize,
    titleScore,
    artistScore,
    scoreCandidate,
    buildQuery,
    cleanTitle,
    hdCover,
    matchTrack,
    resolveTracks
};
