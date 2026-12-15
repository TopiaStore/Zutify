'use strict';
   
                                                                              
                                                   
  
                                                                          
  
                                                                              
                                                                                   
  
                                                                            
                                                                            
   

const { fetchJson, round2, isSyncedLines } = require('./lyrics-util.js');

const MIRRORS = (process.env.LYRICSPLUS_MIRRORS || [
    'https://lyricsplus.prjktla.my.id',
    'https://lyricsplus.atomix.one',
    'https://lyricsplus.binimum.org',
    'https://lyricsplus.prjktla.workers.dev',
    'https://lyricsplus-seven.vercel.app',
].join(',')).split(',').map((s) => s.trim()).filter(Boolean);

const SOURCES = process.env.LYRICSPLUS_SOURCES || 'apple,lyricsplus,musixmatch-word,musixmatch,spotify';

let lastGood = '';

function buildUrl(host, { title, artist, album, duration }) {
    const params = new URLSearchParams();
    params.set('title', title);
    params.set('artist', artist);
    if (album) params.set('album', album);
    const seconds = Math.round(Number(duration) || 0);
    if (seconds > 0) params.set('duration', String(seconds));
    params.set('source', SOURCES);
    return `${host}/v2/lyrics/get?${params}`;
}

function parseResponse(response) {
    const rows = Array.isArray(response?.lyrics) ? response.lyrics : [];
    const lines = [];
    for (const row of rows) {
        const start = Number(row?.time);
        if (!Number.isFinite(start)) continue;
        const syllables = Array.isArray(row.syllabus) ? row.syllabus.filter((s) => s && String(s.text || '').length && Number.isFinite(Number(s.time))) : [];
        if (syllables.length >= 2) {
            const segments = syllables.map((s) => {
                const time = Number(s.time) / 1000;
                const dur = Number(s.duration);
                return { time: round2(time), end: Number.isFinite(dur) && dur > 0 ? round2(time + dur / 1000) : undefined, text: String(s.text) };
            });
            segments[0].text = segments[0].text.replace(/^\s+/, '');
            segments[segments.length - 1].text = segments[segments.length - 1].text.replace(/\s+$/, '');
            const text = segments.map((s) => s.text).join('');
            if (!text.trim()) continue;
            const item = { time: round2(Math.min(start / 1000, segments[0].time)), text, segments };
            const dur = Number(row.duration);
            if (Number.isFinite(dur) && dur > 0) item.endTime = round2(start / 1000 + dur / 1000);
            lines.push(item);
            continue;
        }
        const text = String(row.text || '').trim();
        if (!text) continue;
        const item = { time: round2(start / 1000), text };
        const dur = Number(row.duration);
        if (Number.isFinite(dur) && dur > 0) item.endTime = round2(start / 1000 + dur / 1000);
        lines.push(item);
    }
    lines.sort((a, b) => a.time - b.time);
    return lines;
}

async function fetchMirror(host, query, timeoutMs) {
    const data = await fetchJson(buildUrl(host, query), { timeoutMs }).catch(() => null);
    if (!data || data.error) return null;
    const lines = parseResponse(data);
    if (!lines.length) return null;
    const type = String(data.type || '').toLowerCase();
    return {
        lines,
        type: type === 'static' || !isSyncedLines(lines) ? 'plain' : 'synced',
        estimated: false,
        // Durasi rekaman tidak diketahui dari respons mirror. Jangan salin
        // durasi yang diminta — itu membuat skor durasi selalu sempurna dan
        // kandidat salah lagu bisa mengalahkan yang benar. 0 = netral.
        recordDuration: 0,
        source: data.metadata?.source || '',
        host,
    };
}

   
                                                                            
   
async function getLyricsPlus({ title, artist, album = '', duration = 0 } = {}, { timeoutMs = 4500 } = {}) {
    if (!title || !String(title).trim()) return null;
    const hosts = lastGood ? [lastGood, ...MIRRORS.filter((h) => h !== lastGood)] : MIRRORS;
    const query = { title: String(title).trim(), artist: String(artist || '').trim(), album: String(album || '').trim(), duration };

    return new Promise((resolve) => {
        let pending = hosts.length;
        let done = false;
        const finish = (value) => { if (!done) { done = true; resolve(value); } };
        for (const host of hosts) {
            fetchMirror(host, query, timeoutMs).then((result) => {
                if (result) { lastGood = host; finish(result); }
            }).catch(() => null).finally(() => { pending -= 1; if (pending <= 0) finish(null); });
        }
        if (!hosts.length) finish(null);
    });
}

module.exports = { getLyricsPlus, parseLyricsPlusResponse: parseResponse, MIRRORS };
