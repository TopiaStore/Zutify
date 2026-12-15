'use strict';
   
                                                                            
                                                                 
  
                                                                     
                                                                             
                                                                            
                               
   

const { parseBetterLyricsTtml } = require('../../lib/betterlyrics.js');

const DEFAULT_AGENT = 'Rikimusicfy/1.0 (+https://github.com/akunffke2riki-debug/soft-sound-music)';

async function fetchWithTimeout(url, { timeoutMs = 5000, headers = {}, method = 'GET', body } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(300, timeoutMs));
    try {
        return await fetch(url, {
            method,
            headers: { 'User-Agent': DEFAULT_AGENT, ...headers },
            body,
            redirect: 'follow',
            signal: controller.signal,
        });
    } finally {
        clearTimeout(timer);
    }
}

async function fetchText(url, options = {}) {
    const response = await fetchWithTimeout(url, options);
    if (!response.ok) return null;
    return response.text();
}

async function fetchJson(url, options = {}) {
    const response = await fetchWithTimeout(url, { ...options, headers: { Accept: 'application/json', ...(options.headers || {}) } });
    if (!response.ok) return null;
    const text = await response.text();
    try { return JSON.parse(text); } catch { return null; }
}

function round2(value) {
    return Math.round(value * 100) / 100;
}

function toSeconds(mm, ss, frac) {
    let f = 0;
    if (frac) f = frac.length === 3 ? parseInt(frac, 10) / 1000 : parseInt(frac, 10) / 100;
    return parseInt(mm, 10) * 60 + parseInt(ss, 10) + f;
}

   
                                                         
                                                                 
   
function parseLrc(raw) {
    if (!raw || typeof raw !== 'string') return [];
    let offset = 0;
    const offsetMatch = raw.match(/\[offset:\s*([+-]?\d+)\]/i);
    if (offsetMatch) offset = parseInt(offsetMatch[1], 10) / 1000;

    const timeTag = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
    const wordTag = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
    const lines = [];

    for (const rawLine of raw.split(/\r?\n/)) {
        const stamps = [];
        let m;
        timeTag.lastIndex = 0;
        while ((m = timeTag.exec(rawLine)) !== null) stamps.push(toSeconds(m[1], m[2], m[3]));
        if (!stamps.length) continue;

        const rest = rawLine.replace(timeTag, '').replace(/\[[a-zA-Z]+:[^\]]*\]/g, '');
        const marks = [];
        wordTag.lastIndex = 0;
        while ((m = wordTag.exec(rest)) !== null) marks.push({ index: m.index, end: wordTag.lastIndex, time: toSeconds(m[1], m[2], m[3]) });

        let segments = null;
        if (marks.length >= 2) {
            const collected = [];
            for (let k = 0; k < marks.length; k++) {
                const stop = k + 1 < marks.length ? marks[k + 1].index : rest.length;
                const chunk = rest.slice(marks[k].end, stop);
                if (!chunk.trim()) continue;
                const next = k + 1 < marks.length ? marks[k + 1].time : null;
                collected.push({ time: round2(Math.max(0, marks[k].time - offset)), end: next != null ? round2(Math.max(0, next - offset)) : undefined, text: chunk });
            }
            if (collected.length >= 2) {
                // Rapikan: spasi di awal baris dibuang, spasi antar kata dipertahankan.
                collected[0].text = collected[0].text.replace(/^\s+/, '');
                collected[collected.length - 1].text = collected[collected.length - 1].text.replace(/\s+$/, '');
                segments = collected.filter((seg) => seg.text.length);
            }
        }

        const text = rest.replace(wordTag, '').replace(/\s+/g, ' ').trim();
        for (const stamp of stamps) {
            const item = { time: round2(Math.max(0, stamp - offset)), text };
            if (segments && stamps.length === 1) {
                const joined = segments.map((seg) => seg.text).join('').replace(/\s+/g, ' ').trim();
                if (joined === text) item.segments = segments;
            }
            lines.push(item);
        }
    }

    lines.sort((a, b) => a.time - b.time);
    return lines.filter((l, i) => i === 0 || l.time !== lines[i - 1].time || l.text !== lines[i - 1].text);
}

                                                                    
function parseTtml(ttml) {
    const lines = parseBetterLyricsTtml(ttml) || [];
    return lines.map((line) => {
        const item = { time: round2(line.time), text: line.text };
        if (Number.isFinite(line.endTime)) item.endTime = round2(line.endTime);
        if (Array.isArray(line.segments) && line.segments.length) {
            item.segments = line.segments.map((seg) => ({ time: round2(seg.time), end: Number.isFinite(seg.end) ? round2(seg.end) : undefined, text: seg.text }));
        }
        return item;
    });
}

function plainToLines(text) {
    return String(text || '')
        .replace(/\r/g, '')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !/^\[[^\]]+\]$/.test(line))
        .map((line) => ({ time: -1, text: line }));
}

function isSyncedLines(lines) {
    return Array.isArray(lines) && lines.length > 0 && lines.every((line) => Number.isFinite(line.time) && line.time >= 0)
        && lines.some((line) => line.time > 0);
}

function hasWordSync(lines) {
    if (!Array.isArray(lines) || !lines.length) return false;
    const withSegments = lines.filter((line) => Array.isArray(line.segments) && line.segments.length > 1).length;
    return withSegments >= Math.max(2, Math.floor(lines.length * 0.5));
}

                                                     
function norm(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\(.*?\)|\[.*?\]/g, ' ')
        .replace(/\bfeat\.?\b|\bft\.?\b/g, ' ')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function tokens(value) {
    return new Set(norm(value).split(' ').filter(Boolean));
}

function overlap(a, b) {
    const ta = tokens(a);
    const tb = tokens(b);
    if (!ta.size || !tb.size) return 0;
    let hit = 0;
    for (const token of ta) if (tb.has(token)) hit++;
    return hit / Math.max(ta.size, tb.size);
}

   
                                                                      
                                                      
   
function candidateMatches({ title, artist, duration }, candidate, { durationTolerance = 8 } = {}) {
    const titleScore = overlap(title, candidate.title);
    const normTitle = norm(title);
    const normCand = norm(candidate.title);
    const titleOk = titleScore >= 0.6 || (normTitle && normCand && (normCand.includes(normTitle) || normTitle.includes(normCand)));
    if (!titleOk) return false;
    const want = Number(duration) || 0;
    const have = Number(candidate.duration) || 0;
    if (want > 0 && have > 0 && Math.abs(want - have) > durationTolerance) return false;
    if (artist && candidate.artist) {
        const artistScore = overlap(artist, candidate.artist);
        const a = norm(artist); const b = norm(candidate.artist);
        const artistOk = artistScore >= 0.3 || (a && b && (a.includes(b) || b.includes(a)));
        // Nama artis bisa ditulis dalam aksara lain (mis. katalog Apple
        // memakai "トゥルス" untuk Tulus). Bila judul sama persis DAN durasi
        // cocok ≤3 dtk, rekaman dianggap sama walau nama artis tidak cocok.
        const exactTitle = normTitle && normTitle === normCand;
        const tightDuration = want > 0 && have > 0 && Math.abs(want - have) <= 3;
        if (!artistOk && !(exactTitle && tightDuration)) return false;
    }
    return true;
}

function isVideoId(value) {
    return /^[A-Za-z0-9_-]{11}$/.test(String(value || ''));
}

module.exports = {
    DEFAULT_AGENT,
    fetchWithTimeout,
    fetchText,
    fetchJson,
    parseLrc,
    parseTtml,
    plainToLines,
    isSyncedLines,
    hasWordSync,
    norm,
    overlap,
    candidateMatches,
    isVideoId,
    round2,
};
