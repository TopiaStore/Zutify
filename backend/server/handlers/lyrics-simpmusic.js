'use strict';
   
                                                                     
  
                                                      
                                                                  
  
                                                                                
                                                                            
                                                                       
                                              
   

const { fetchJson, parseLrc, plainToLines, isSyncedLines, isVideoId } = require('./lyrics-util.js');

const BASE = process.env.SIMPMUSIC_LYRICS_BASE || 'https://api-lyrics.simpmusic.org/v1/';
const DURATION_TOLERANCE = 10;

function pickEntry(entries, durationSec) {
    const want = Number(durationSec) || 0;
    const usable = entries.filter((e) => e && (e.richSyncLyrics || e.syncedLyrics || e.plainLyric || e.plainLyrics));
    const filtered = usable.filter((e) => {
        const have = Number(e.durationSeconds ?? e.duration) || 0;
        return want <= 0 || have <= 0 || Math.abs(have - want) <= DURATION_TOLERANCE;
    });
    filtered.sort((a, b) => {
        const syncA = Boolean(a.richSyncLyrics || a.syncedLyrics);
        const syncB = Boolean(b.richSyncLyrics || b.syncedLyrics);
        if (syncA !== syncB) return syncA ? -1 : 1;
        const va = Number(a.vote) || 0; const vb = Number(b.vote) || 0;
        if (va !== vb) return vb - va;
        const da = want > 0 ? Math.abs((Number(a.durationSeconds) || 0) - want) : 0;
        const db = want > 0 ? Math.abs((Number(b.durationSeconds) || 0) - want) : 0;
        return da - db;
    });
    return filtered[0] || null;
}

function linesOf(entry) {
    const rich = String(entry.richSyncLyrics || '').trim();
    if (rich) {
        const lines = parseLrc(rich);
        if (lines.length) return { lines, type: 'synced' };
    }
    const synced = String(entry.syncedLyrics || '').trim();
    if (synced) {
        const lines = parseLrc(synced);
        if (lines.length) return { lines, type: 'synced' };
    }
    const plain = String(entry.plainLyric || entry.plainLyrics || '').trim();
    if (plain) {
        // Beberapa entri menyimpan enhanced LRC di kolom plain.
        if (/<\d{1,3}:\d{2}[.:]\d{1,3}>/.test(plain)) {
            const withStamps = plain.split(/\r?\n/).map((line) => {
                const m = line.match(/<(\d{1,3}:\d{2}[.:]\d{1,3})>/);
                return m && !/^\[/.test(line) ? `[${m[1]}] ${line}` : line;
            }).join('\n');
            const lines = parseLrc(withStamps);
            if (lines.length) return { lines, type: 'synced' };
        }
        const lines = plainToLines(plain);
        if (lines.length) return { lines, type: 'plain' };
    }
    return null;
}

   
                                                                    
   
async function getSimpMusicLyrics({ videoId, duration = 0 } = {}, { timeoutMs = 4000 } = {}) {
    if (!isVideoId(videoId)) return null;
    const data = await fetchJson(BASE + videoId, {
        timeoutMs,
        headers: { 'User-Agent': 'SimpMusicLyrics/1.0', Accept: 'application/json' },
    }).catch(() => null);
    if (!data || data.success !== true || !Array.isArray(data.data)) return null;
    const entry = pickEntry(data.data, duration);
    if (!entry) return null;
    const parsed = linesOf(entry);
    if (!parsed) return null;
    return {
        lines: parsed.lines,
        type: parsed.type === 'synced' && isSyncedLines(parsed.lines) ? 'synced' : 'plain',
        estimated: false,
        recordDuration: Number(entry.durationSeconds ?? entry.duration) || 0,
        title: entry.songTitle || '',
        artist: entry.artistName || '',
        album: entry.albumName || '',
    };
}

module.exports = { getSimpMusicLyrics, pickSimpMusicEntry: pickEntry };
