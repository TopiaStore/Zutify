'use strict';
   
                                                       
  
                                                                            
                                                                 
                                             
                                                                                 
                                                                        
                                                                             
  
                                                                          
                                                                            
   

const { fetchJson, fetchText, parseLrc, parseTtml, plainToLines, candidateMatches, isSyncedLines, round2 } = require('./lyrics-util.js');

const PUBLIC_BASE = process.env.PAXSENIX_LYRICS_BASE || 'https://lyrics.paxsenix.org';
const API_BASE = process.env.PAXSENIX_API_BASE || 'https://api.paxsenix.org';
const API_KEY = String(process.env.PAXSENIX_API_KEY || '').trim();
const ITUNES = 'https://itunes.apple.com/search';

async function findAppleTrack(query, timeoutMs) {
    const countries = [String(process.env.ITUNES_COUNTRY || 'ID').toUpperCase(), 'US'];
    for (const country of [...new Set(countries)]) {
        const params = new URLSearchParams();
        params.set('term', `${query.title} ${query.artist}`.trim());
        params.set('entity', 'song');
        params.set('limit', '8');
        params.set('country', country);
        const data = await fetchJson(`${ITUNES}?${params}`, { timeoutMs }).catch(() => null);
        const results = Array.isArray(data?.results) ? data.results : [];
        const want = Number(query.duration) || 0;
        const candidates = results
            .map((row) => ({ id: row.trackId, title: row.trackName || '', artist: row.artistName || '', duration: Math.round((Number(row.trackTimeMillis) || 0) / 1000) }))
            .filter((c) => c.id && candidateMatches(query, c, { durationTolerance: 12 }))
            .sort((a, b) => (want > 0 ? Math.abs(a.duration - want) - Math.abs(b.duration - want) : 0));
        if (candidates.length) return candidates[0];
    }
    return null;
}

function decodeTtml(value) {
    const text = String(value || '');
    return /&lt;tt/i.test(text)
        ? text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
        : text;
}

function findTimedContent(node, depth = 0) {
    if (!node || depth > 4) return null;
    if (Array.isArray(node)) {
        if (node.some((row) => row && typeof row === 'object' && row.timestamp != null && Array.isArray(row.text))) return node;
        for (const item of node) { const found = findTimedContent(item, depth + 1); if (found) return found; }
        return null;
    }
    if (typeof node === 'object') {
        for (const value of Object.values(node)) { const found = findTimedContent(value, depth + 1); if (found) return found; }
    }
    return null;
}

function parseTimedContent(rows) {
    const lines = [];
    rows.forEach((row, index) => {
        if (!row || typeof row !== 'object') return;
        const start = Number(row.timestamp);
        const words = Array.isArray(row.text) ? row.text : [];
        if (!Number.isFinite(start) || !words.length) return;
        const segments = [];
        words.forEach((word, wordIndex) => {
            if (!word || typeof word !== 'object') return;
            const text = String(word.text || '').trim();
            if (!text) return;
            const wordStart = Number(word.timestamp);
            const wordEnd = Number(word.endtime ?? words[wordIndex + 1]?.timestamp);
            const joins = word.part === true;
            segments.push({ time: Number.isFinite(wordStart) ? round2(wordStart / 1000) : round2(start / 1000), end: Number.isFinite(wordEnd) ? round2(wordEnd / 1000) : undefined, text: joins ? text : `${text} ` });
        });
        if (!segments.length) return;
        segments[segments.length - 1].text = segments[segments.length - 1].text.replace(/\s+$/, '');
        const text = segments.map((s) => s.text).join('');
        const item = { time: round2(start / 1000), text };
        if (segments.length >= 2) item.segments = segments;
        const next = Number(rows[index + 1]?.timestamp);
        const end = Number(row.endtime);
        if (Number.isFinite(end) && end > start) item.endTime = round2(end / 1000);
        else if (Number.isFinite(next) && next > start) item.endTime = round2(next / 1000);
        lines.push(item);
    });
    return lines;
}

function parseResponse(raw) {
    if (!raw) return null;
    let root = null;
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (/^<tt[\s>]|www\.w3\.org\/ns\/ttml/i.test(trimmed)) {
            const lines = parseTtml(trimmed);
            return lines.length ? { lines, type: 'synced' } : null;
        }
        try { root = JSON.parse(trimmed); } catch { root = null; }
        if (!root) {
            const lines = parseLrc(trimmed);
            return lines.length ? { lines, type: 'synced' } : null;
        }
    } else root = raw;
    if (!root || typeof root !== 'object' || root.ok === false || root.isError === true) return null;
    const type = String(root.type || '').toLowerCase();

    const lrc = typeof root.lrc === 'string' ? root.lrc : '';
    if (lrc && type !== 'none') {
        const lines = parseLrc(lrc);
        if (lines.length >= 2) return { lines, type: 'synced' };
    }
    const ttmlRaw = root.ttml || root.ttmlContent || (typeof root.content === 'string' && /<tt/i.test(root.content) ? root.content : '');
    if (ttmlRaw && type !== 'none') {
        const lines = parseTtml(decodeTtml(ttmlRaw));
        if (lines.length) return { lines, type: 'synced' };
    }
    const timed = findTimedContent(root);
    if (timed && type !== 'none') {
        const lines = parseTimedContent(timed);
        if (lines.length) return { lines, type: 'synced' };
    }
    const plain = root.plain || root.plainLyrics || (typeof root.lyrics === 'string' ? root.lyrics : '') || (typeof root.content === 'string' ? root.content : '');
    if (plain) {
        const lines = plainToLines(plain);
        if (lines.length >= 2) return { lines, type: 'plain' };
    }
    return null;
}

   
                                                                             
   
async function getPaxSenixLyrics({ title, artist, album = '', duration = 0 } = {}, { timeoutMs = 5000 } = {}) {
    if (!title || !String(title).trim()) return null;
    const started = Date.now();
    const remaining = () => Math.max(600, timeoutMs - (Date.now() - started));
    const query = { title: String(title).trim(), artist: String(artist || '').trim(), album, duration };
    const track = await findAppleTrack(query, remaining());
    if (!track) return null;

    const attempts = [];
    if (API_KEY) attempts.push({ url: `${API_BASE}/lyrics/apple-music?id=${encodeURIComponent(track.id)}&ttml=true`, headers: { Authorization: `Bearer ${API_KEY}` } });
    attempts.push({ url: `${PUBLIC_BASE}/apple-music/lyrics?id=${encodeURIComponent(track.id)}&ttml=true`, headers: {} });

    for (const attempt of attempts) {
        const text = await fetchText(attempt.url, { timeoutMs: remaining(), headers: { Accept: 'application/json, text/plain, */*', ...attempt.headers } }).catch(() => null);
        const parsed = parseResponse(text);
        if (parsed && parsed.lines.length) {
            return {
                lines: parsed.lines,
                type: parsed.type === 'synced' && isSyncedLines(parsed.lines) ? 'synced' : 'plain',
                estimated: false,
                recordDuration: track.duration || Number(duration) || 0,
                appleId: track.id,
                title: track.title,
                artist: track.artist,
            };
        }
    }
    return null;
}

module.exports = { getPaxSenixLyrics, parsePaxSenixResponse: parseResponse, findAppleTrack };
