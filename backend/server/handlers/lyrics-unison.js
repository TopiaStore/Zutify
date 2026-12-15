'use strict';
   
                                                                     
  
                                                                       
  
                                                                                 
                                                                        
   

const { fetchJson, parseLrc, parseTtml, plainToLines, isSyncedLines } = require('./lyrics-util.js');

const BASE = process.env.UNISON_LYRICS_BASE || 'https://unison.boidu.dev/lyrics';

function linesOf(entry) {
    const text = String(entry?.lyrics || '').trim();
    if (!text) return null;
    const format = String(entry.format || '').toLowerCase();
    const syncType = String(entry.syncType || '').toLowerCase();
    if (format === 'ttml' || /^<tt[\s>]/.test(text)) {
        const lines = parseTtml(text);
        return lines.length ? { lines, type: 'synced' } : null;
    }
    if (syncType === 'plain') {
        const lines = plainToLines(text);
        return lines.length ? { lines, type: 'plain' } : null;
    }
    const lines = parseLrc(text);
    if (lines.length) return { lines, type: 'synced' };
    const plain = plainToLines(text);
    return plain.length ? { lines: plain, type: 'plain' } : null;
}

   
                                                                    
   
async function getUnisonLyrics({ title, artist, album = '', duration = 0 } = {}, { timeoutMs = 4000 } = {}) {
    if (!title || !String(title).trim()) return null;
    const params = new URLSearchParams();
    params.set('song', String(title).trim());
    params.set('artist', String(artist || '').trim());
    if (album) params.set('album', String(album).trim());
    const seconds = Math.round(Number(duration) || 0);
    if (seconds > 0) params.set('duration', String(seconds));

    const data = await fetchJson(`${BASE}?${params}`, { timeoutMs }).catch(() => null);
    if (!data || data.success !== true || !data.data) return null;
    const parsed = linesOf(data.data);
    if (!parsed) return null;
    return {
        lines: parsed.lines,
        type: parsed.type === 'synced' && isSyncedLines(parsed.lines) ? 'synced' : 'plain',
        estimated: false,
        // Durasi rekaman tidak dikembalikan API Unison. Jangan salin durasi
        // yang diminta (membuat skor durasi palsu sempurna). 0 = netral.
        recordDuration: 0,
        title: data.data.song || '',
        artist: data.data.artist || '',
        album: data.data.album || '',
    };
}

module.exports = { getUnisonLyrics };
