'use strict';
   
                                                                         
  
                 
                                                                     
                             
                                                                
                                                                          
                                                                              
                                                                              
  
                    
                                                                      
                                                                          
                                                                         
                                           
   

const { fetchWithTimeout, isVideoId, round2, plainToLines } = require('./lyrics-util.js');

const MUSIC_BASE = 'https://music.youtube.com/youtubei/v1';
const WWW_BASE = 'https://www.youtube.com/youtubei/v1';
const HL = process.env.YTM_HL || 'en';
const GL = process.env.YTM_GL || 'US';

const WEB_REMIX = {
    context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20260213.01.00', hl: HL, gl: GL, platform: 'DESKTOP' } },
    headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
        'X-YouTube-Client-Name': '67',
        'X-YouTube-Client-Version': '1.20260213.01.00',
    },
};
const ANDROID_MUSIC = {
    context: { client: { clientName: 'ANDROID_MUSIC', clientVersion: '7.27.52', androidSdkVersion: 34, hl: HL, gl: GL, platform: 'MOBILE', osName: 'Android', osVersion: '14' } },
    headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'com.google.android.apps.youtube.music/7.27.52 (Linux; U; Android 14; en_US) gzip',
        'X-YouTube-Client-Name': '21',
        'X-YouTube-Client-Version': '7.27.52',
    },
};
const ANDROID = {
    context: { client: { clientName: 'ANDROID', clientVersion: '19.44.38', androidSdkVersion: 34, hl: HL, gl: GL, osName: 'Android', osVersion: '14' } },
    headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'com.google.android.youtube/19.44.38 (Linux; U; Android 14; en_US) gzip',
        'X-YouTube-Client-Name': '3',
        'X-YouTube-Client-Version': '19.44.38',
    },
};

async function innertube(base, endpoint, client, payload, timeoutMs) {
    const response = await fetchWithTimeout(`${base}/${endpoint}?prettyPrint=false`, {
        method: 'POST',
        timeoutMs,
        headers: client.headers,
        body: JSON.stringify({ ...payload, context: client.context }),
    });
    if (!response.ok) return null;
    const text = await response.text();
    try { return JSON.parse(text); } catch { return null; }
}

function* walk(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 40) return;
    if (Array.isArray(node)) { for (const item of node) yield* walk(item, depth + 1); return; }
    yield node;
    for (const value of Object.values(node)) yield* walk(value, depth + 1);
}

function findKey(node, key) {
    for (const obj of walk(node)) if (obj[key] !== undefined) return obj[key];
    return null;
}

function findAll(node, key) {
    const found = [];
    for (const obj of walk(node)) if (obj[key] !== undefined) found.push(obj[key]);
    return found;
}

function runsText(value) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (Array.isArray(value.runs)) return value.runs.map((run) => run.text || '').join('');
    if (typeof value.simpleText === 'string') return value.simpleText;
    return '';
}

function findLyricsBrowseId(nextResponse) {
    const tabs = [];
    for (const obj of walk(nextResponse)) if (obj.tabRenderer) tabs.push(obj.tabRenderer);
    const isLyricsTab = (tab) => /lyrics|lirik/i.test(String(tab.title || '')) || (findKey(tab, 'browseId') || '').startsWith('MPLYt');
    const tab = tabs.find(isLyricsTab) || tabs[1];
    if (!tab) return null;
    const endpoint = findKey(tab, 'browseEndpoint');
    const browseId = endpoint?.browseId || findKey(tab, 'browseId');
    if (!browseId || typeof browseId !== 'string') return null;
    return { browseId, params: endpoint?.params || undefined };
}

// timedLyricsModel: tiap baris punya `cueRange` bila lagu memang tersinkron;
// kalau tidak (lirik polos), hanya `lyricLine` → dikembalikan sebagai plain.
function timedLines(page) {
    // Respons bisa memuat beberapa model timedLyricsData (mis. satu dengan
    // cueRange, satu tanpa). Semua diperiksa; yang tersinkron menang.
    const datasets = findAll(page, 'timedLyricsData').filter(Array.isArray);
    if (!datasets.length) return null;
    let bestPlain = null;
    for (const data of datasets) {
        const synced = [];
        const plain = [];
        for (const row of data) {
            const raw = String(row?.lyricLine || '').trim();
            if (!raw) continue;
            // Baris "♪" = penanda instrumental → teks kosong (tidak dirender,
            // tapi dipakai engine untuk mengakhiri baris sebelumnya).
            const text = /^[♪\s]+$/.test(raw) ? '' : raw;
            if (text) plain.push({ time: -1, text });
            const start = Number(row?.cueRange?.startTimeMilliseconds);
            if (!Number.isFinite(start)) continue;
            const end = Number(row?.cueRange?.endTimeMilliseconds);
            const item = { time: round2(start / 1000), text };
            if (Number.isFinite(end) && end > start) item.endTime = round2(end / 1000);
            synced.push(item);
        }
        if (synced.filter((l) => l.text).length >= 2 && synced.length >= Math.floor(data.length * 0.8)) {
            synced.sort((a, b) => a.time - b.time);
            return { lines: synced, type: 'synced' };
        }
        if (plain.length >= 2 && (!bestPlain || plain.length > bestPlain.length)) bestPlain = plain;
    }
    return bestPlain ? { lines: bestPlain, type: 'plain' } : null;
}

function plainLines(page) {
    const shelf = findKey(page, 'musicDescriptionShelfRenderer');
    if (!shelf) return null;
    const text = runsText(shelf.description).trim();
    const lines = plainToLines(text);
    return lines.length >= 2 ? lines : null;
}

   
                           
                                                                    
   
async function getYouTubeMusicLyrics({ videoId, duration = 0 } = {}, { timeoutMs = 5000 } = {}) {
    if (!isVideoId(videoId)) return null;
    const started = Date.now();
    const remaining = () => Math.max(600, timeoutMs - (Date.now() - started));

    const next = await innertube(MUSIC_BASE, 'next', WEB_REMIX, { videoId, isAudioOnly: true }, remaining()).catch(() => null);
    const target = next ? findLyricsBrowseId(next) : null;
    if (!target) return null;

    const payload = { browseId: target.browseId, ...(target.params ? { params: target.params } : {}) };
    const mobile = await innertube(MUSIC_BASE, 'browse', ANDROID_MUSIC, payload, remaining()).catch(() => null);
    const timed = mobile ? timedLines(mobile) : null;
    if (timed) return { lines: timed.lines, type: timed.type, estimated: false, recordDuration: 0 };
    const mobilePlain = mobile ? plainLines(mobile) : null;
    if (mobilePlain) return { lines: mobilePlain, type: 'plain', estimated: false, recordDuration: 0 };

    const web = await innertube(MUSIC_BASE, 'browse', WEB_REMIX, payload, remaining()).catch(() => null);
    const webPlain = web ? plainLines(web) : null;
    if (webPlain) return { lines: webPlain, type: 'plain', estimated: false, recordDuration: 0 };
    return null;
}

function pickCaptionTrack(tracks) {
    if (!Array.isArray(tracks) || !tracks.length) return null;
    const manual = tracks.filter((t) => t && t.baseUrl && t.kind !== 'asr');
    const pool = manual.length ? manual : tracks.filter((t) => t && t.baseUrl);
    if (!pool.length) return null;
    // Utamakan jalur yang cocok dengan bahasa UI (id/en), lalu yang pertama.
    const preferred = pool.find((t) => /^(id|en)/i.test(String(t.languageCode || '')));
    return preferred || pool[0];
}

function parseJson3(data) {
    const events = Array.isArray(data?.events) ? data.events : [];
    const lines = [];
    for (const event of events) {
        if (!Array.isArray(event?.segs)) continue;
        const text = event.segs.map((seg) => seg?.utf8 || '').join('').replace(/\s+/g, ' ').replace(/^[\s♪]+|[\s♪]+$/g, '').trim();
        if (!text) continue;
        const start = Number(event.tStartMs);
        if (!Number.isFinite(start)) continue;
        const dur = Number(event.dDurationMs);
        const item = { time: round2(start / 1000), text };
        if (Number.isFinite(dur) && dur > 0) item.endTime = round2((start + dur) / 1000);
        lines.push(item);
    }
    lines.sort((a, b) => a.time - b.time);
    return lines.filter((l, i) => i === 0 || l.time !== lines[i - 1].time || l.text !== lines[i - 1].text);
}

   
                                                                              
                                                 
                                                                              
   
async function getYouTubeSubtitleLyrics({ videoId, duration = 0 } = {}, { timeoutMs = 5000 } = {}) {
    if (!isVideoId(videoId)) return null;
    const started = Date.now();
    const remaining = () => Math.max(600, timeoutMs - (Date.now() - started));

    const player = await innertube(WWW_BASE, 'player', ANDROID, { videoId, contentCheckOk: true, racyCheckOk: true }, remaining()).catch(() => null);
    const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    const track = pickCaptionTrack(tracks);
    if (!track) return null;

    const url = `${track.baseUrl}${track.baseUrl.includes('fmt=') ? '' : '&fmt=json3'}`;
    const response = await fetchWithTimeout(url, { timeoutMs: remaining(), headers: ANDROID.headers }).catch(() => null);
    if (!response || !response.ok) return null;
    let data = null;
    try { data = JSON.parse(await response.text()); } catch { return null; }
    const lines = parseJson3(data);
    if (lines.length < 4) return null;
    return { lines, type: 'synced', estimated: false, recordDuration: 0, language: track.languageCode || '' };
}

module.exports = { getYouTubeMusicLyrics, getYouTubeSubtitleLyrics, parseJson3, timedLines, plainLines };
