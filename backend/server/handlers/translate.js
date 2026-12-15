'use strict';
   
                                                       
                                                       
                                                                                           
                                                                                            
                                                                                  
                                                                                  
                                                                      
                                                                                
  
             
                                                       
                                                                                                                       
   

const https = require('https');

const SUPPORTED_LANGS = {
    id: { name: 'Bahasa Indonesia', deepl: 'ID' },
    en: { name: 'English', deepl: 'EN' },
    ja: { name: '日本語 (Jepang)', deepl: 'JA' },
    ko: { name: '한국어 (Korea)', deepl: 'KO' },
    es: { name: 'Español', deepl: 'ES' },
    fr: { name: 'Français', deepl: 'FR' },
    de: { name: 'Deutsch', deepl: 'DE' },
    ar: { name: 'العربية (Arab)', deepl: 'AR' },
    zh: { name: '中文 (Mandarin)', deepl: 'ZH' },
    ms: { name: 'Bahasa Melayu', deepl: null },
    jv: { name: 'Basa Jawa', deepl: null },
    pt: { name: 'Português', deepl: 'PT-BR' },
    ru: { name: 'Русский', deepl: 'RU' },
    th: { name: 'ไทย (Thailand)', deepl: null },
    vi: { name: 'Tiếng Việt', deepl: null },
    tr: { name: 'Türkçe', deepl: 'TR' },
    it: { name: 'Italiano', deepl: 'IT' },
    nl: { name: 'Nederlands', deepl: 'NL' }
};

const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX = 400;
const translationCache = new Map();

function normalizeLang(raw) {
    const clean = String(raw || 'id').trim().toLowerCase();
    if (SUPPORTED_LANGS[clean]) return clean;
    const base = clean.split(/[-_]/)[0];
    if (SUPPORTED_LANGS[base]) return base;
    return 'id';
}

function cacheGet(key) {
    const hit = translationCache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.at > CACHE_TTL_MS) {
        translationCache.delete(key);
        return null;
    }
    return hit.value;
}

function cacheSet(key, value) {
    if (translationCache.size >= CACHE_MAX) {
        translationCache.delete(translationCache.keys().next().value);
    }
    translationCache.set(key, { at: Date.now(), value });
}

function httpsGetJson(url, timeoutMs = 8000) {
    return new Promise((resolve) => {
        let settled = false;
        const done = (v) => { if (!settled) { settled = true; resolve(v); } };
        const req = https.get(url, {
            timeout: timeoutMs,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                Accept: 'application/json'
            }
        }, (res) => {
            if (res.statusCode < 200 || res.statusCode >= 300) {
                res.resume();
                return done(null);
            }
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (c) => {
                body += c;
                if (body.length > 512 * 1024) { req.destroy(); done(null); }
            });
            res.on('end', () => {
                try { done(JSON.parse(body)); } catch (_) { done(null); }
            });
            res.on('error', () => done(null));
        });
        req.on('timeout', () => { req.destroy(); done(null); });
        req.on('error', () => done(null));
    });
}

async function googleTranslateSingle(text, to) {
    const clean = String(text || '').trim();
    if (!clean) return { translated: '', detectedLang: 'auto' };

    const gtxUrl = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=' +
        encodeURIComponent(to) + '&dt=t&q=' + encodeURIComponent(clean);
    const data = await httpsGetJson(gtxUrl, 8000);
    if (Array.isArray(data) && Array.isArray(data[0])) {
        const translated = data[0].map((seg) => (Array.isArray(seg) && seg[0] ? seg[0] : '')).join('');
        const detectedLang = typeof data[2] === 'string' ? data[2] : 'auto';
        if (translated) return { translated, detectedLang };
    }

    // Cadangan gratis tanpa key: MyMemory API
    const mmUrl = 'https://api.mymemory.translated.net/get?q=' +
        encodeURIComponent(clean.slice(0, 480)) + '&langpair=autodetect|' + encodeURIComponent(to);
    const mm = await httpsGetJson(mmUrl, 7000);
    if (mm && mm.responseData && typeof mm.responseData.translatedText === 'string' && mm.responseStatus === 200) {
        return { translated: mm.responseData.translatedText, detectedLang: 'auto' };
    }

    throw Object.assign(new Error('Layanan Google Translate sedang sibuk. Silakan coba lagi sebentar.'), { code: 'GOOGLE_FAILED' });
}

   
                                                                                
   
async function translateLinesGoogle(lines, to) {
    const SEP = '\n⟦MRK⟧\n';
    const batches = [];
    let current = [];
    let currentLen = 0;

    for (let i = 0; i < lines.length; i++) {
        const text = String(lines[i] || '').replace(/\r?\n/g, ' ').trim();
        if (currentLen + text.length + SEP.length > 2600 && current.length > 0) {
            batches.push(current);
            current = [];
            currentLen = 0;
        }
        current.push({ index: i, text });
        currentLen += text.length + SEP.length;
    }
    if (current.length) batches.push(current);

    const out = new Array(lines.length).fill('');
    let detectedLang = 'auto';

    for (const batch of batches) {
        const nonEmpty = batch.filter((b) => b.text && !/^[♪♫♬\s.…—-]+$/.test(b.text));
        if (!nonEmpty.length) continue;

        const joined = nonEmpty.map((b) => b.text).join('\n');
        const res = await googleTranslateSingle(joined, to);
        if (res.detectedLang && res.detectedLang !== 'auto') detectedLang = res.detectedLang;
        const parts = String(res.translated || '').split(/\r?\n/);

        if (parts.length === nonEmpty.length) {
            nonEmpty.forEach((item, idx) => {
                out[item.index] = (parts[idx] || '').trim();
            });
        } else {
            // Bila pemisahan baris meleset karena tanda baca, terjemahkan paralel dalam pool kecil
            let cursor = 0;
            const workers = Array.from({ length: Math.min(5, nonEmpty.length) }, async () => {
                while (cursor < nonEmpty.length) {
                    const item = nonEmpty[cursor++];
                    try {
                        const single = await googleTranslateSingle(item.text, to);
                        out[item.index] = (single.translated || '').trim();
                    } catch (_) {
                        out[item.index] = '';
                    }
                }
            });
            await Promise.all(workers);
        }
    }

    return { translations: out, detectedLang, engineUsed: 'google' };
}

   
                                                                         
   
async function translateLinesAI(lines, to, meta) {
    const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
        throw Object.assign(
            new Error('Terjemahan pintar belum tersedia saat ini. Silakan pilih terjemahan standar gratis.'),
            { code: 'AI_UNCONFIGURED', status: 503 }
        );
    }

    const targetInfo = SUPPORTED_LANGS[to] || { name: to };
    const numbered = lines.map((line, i) => ({
        i,
        t: String(line || '').replace(/\r?\n/g, ' ').trim()
    }));

    const contextLine = meta && (meta.title || meta.artist)
        ? `Lagu: "${String(meta.title || '').slice(0, 120)}" oleh "${String(meta.artist || '').slice(0, 120)}".\n`
        : '';

    const prompt =
        `${contextLine}Terjemahkan setiap baris lirik berikut ke bahasa ${targetInfo.name} (${to}) secara alami, akurat, dan tetap puitis sesuai konteks lagu.\n` +
        `ATURAN WAJIB:\n` +
        `1. Kembalikan HANYA JSON murni berbentuk {"translations":["...", "..."], "detectedLang":"xx"} dengan jumlah elemen SAMA PERSIS (${numbered.length} elemen).\n` +
        `2. Untuk baris kosong atau simbol musik (♪), kembalikan string kosong "".\n` +
        `3. Jangan menggabungkan atau memecah baris agar sinkronisasi waktu lirik tetap akurat.\n\n` +
        `INPUT:\n${JSON.stringify(numbered.map((x) => x.t))}`;

    const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
    let lastErr = null;

    for (const model of models) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 18000);
        try {
            const resp = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    signal: controller.signal,
                    body: JSON.stringify({
                        contents: [{ role: 'user', parts: [{ text: prompt }] }],
                        generationConfig: {
                            temperature: 0.25,
                            responseMimeType: 'application/json'
                        }
                    })
                }
            );
            clearTimeout(timer);
            if (!resp.ok) {
                lastErr = new Error('HTTP ' + resp.status);
                continue;
            }
            const data = await resp.json();
            const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
            const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
            const parsed = JSON.parse(cleaned);
            const arr = Array.isArray(parsed) ? parsed : parsed.translations;
            if (Array.isArray(arr) && arr.length === lines.length) {
                return {
                    translations: arr.map((s) => String(s == null ? '' : s).trim()),
                    detectedLang: String(parsed.detectedLang || 'auto'),
                    engineUsed: 'ai'
                };
            }
        } catch (err) {
            clearTimeout(timer);
            lastErr = err;
        }
    }

    throw Object.assign(
        new Error('Terjemahan pintar sedang sibuk sebentar. Coba lagi nanti atau gunakan terjemahan standar.'),
        { code: 'AI_FAILED', status: 502 }
    );
}

   
                                                  
   
async function translateLinesDeepL(lines, to) {
    const apiKey = String(process.env.DEEPL_API_KEY || '').trim();
    if (!apiKey) {
        throw Object.assign(
            new Error('Pilihan terjemahan ini belum aktif sekarang. Silakan gunakan terjemahan standar.'),
            { code: 'DEEPL_UNCONFIGURED', status: 503 }
        );
    }

    const langSpec = SUPPORTED_LANGS[to];
    if (!langSpec || !langSpec.deepl) {
        throw Object.assign(
            new Error('Bahasa tujuan ini belum tersedia di pilihan tersebut. Silakan gunakan terjemahan standar.'),
            { code: 'DEEPL_UNSUPPORTED_LANG', status: 400 }
        );
    }

    const host = /:fx$/i.test(apiKey) ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
    const cleanLines = lines.map((l) => String(l || '').replace(/\r?\n/g, ' ').trim());

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
        const resp = await fetch(`${host}/v2/translate`, {
            method: 'POST',
            signal: controller.signal,
            headers: {
                Authorization: `DeepL-Auth-Key ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                text: cleanLines,
                target_lang: langSpec.deepl
            })
        });
        clearTimeout(timer);
        if (!resp.ok) {
            throw Object.assign(new Error('Layanan terjemahan sedang sibuk sebentar. Silakan coba lagi.'), { code: 'DEEPL_FAILED', status: 502 });
        }
        const data = await resp.json();
        const list = Array.isArray(data && data.translations) ? data.translations : [];
        if (list.length !== cleanLines.length) {
            throw Object.assign(new Error('Hasil terjemahan belum lengkap. Silakan coba sekali lagi.'), { code: 'DEEPL_INVALID', status: 502 });
        }
        const detected = (list[0] && list[0].detected_source_language || 'auto').toLowerCase();
        return {
            translations: list.map((item, idx) => (cleanLines[idx] ? String(item.text || '').trim() : '')),
            detectedLang: detected,
            engineUsed: 'deepl'
        };
    } catch (err) {
        clearTimeout(timer);
        if (err && err.code) throw err;
        throw Object.assign(new Error('Belum berhasil terhubung ke layanan terjemahan. Periksa koneksi lalu coba lagi.'), { code: 'DEEPL_UNREACHABLE', status: 502 });
    }
}

module.exports = async function translateHandler(req, res) {
    if (req.method === 'OPTIONS') return res.status(200).end();

    // Endpoint info kapabilitas mesin (tanpa membocorkan rahasia!)
    if (req.method === 'GET' && String(req.query && req.query.capabilities || '') === '1') {
        return res.status(200).json({
            status: true,
            engines: {
                google: { available: true, label: 'Google Translate (Gratis)' },
                ai: { available: Boolean(String(process.env.GEMINI_API_KEY || '').trim()), label: 'AI Translation' },
                deepl: { available: Boolean(String(process.env.DEEPL_API_KEY || '').trim()), label: 'DeepL' }
            },
            languages: Object.entries(SUPPORTED_LANGS).map(([code, info]) => ({
                code,
                name: info.name,
                deepl: Boolean(info.deepl)
            }))
        });
    }

    if (req.method !== 'GET' && req.method !== 'POST') {
        return res.status(405).json({ status: false, message: 'Metode tidak didukung.' });
    }

    const body = (req.body && typeof req.body === 'object') ? req.body : {};
    const query = (req.query && typeof req.query === 'object') ? req.query : {};

    const to = normalizeLang(body.to || query.to || 'id');
    const rawEngine = String(body.engine || body.provider || query.engine || query.provider || 'google').toLowerCase().trim();
    const engine = (rawEngine === 'ai' || rawEngine === 'deepl') ? rawEngine : 'google';

    // Mode batch baris lirik (POST { lines: [...] })
    if (Array.isArray(body.lines)) {
        if (!body.lines.length) {
            return res.status(400).json({ status: false, message: 'Daftar baris lirik kosong.' });
        }
        if (body.lines.length > 250) {
            return res.status(400).json({ status: false, message: 'Maksimal 250 baris lirik per permintaan.' });
        }

        const sanitizedLines = body.lines.map((l) => String(l == null ? '' : l).slice(0, 600));
        const cacheKey = `${engine}|${to}|${sanitizedLines.join('\u0001')}`;
        const cached = cacheGet(cacheKey);
        if (cached) {
            return res.status(200).json(Object.assign({ status: true, cached: true }, cached));
        }

        try {
            let result;
            if (engine === 'ai') {
                result = await translateLinesAI(sanitizedLines, to, { title: body.title, artist: body.artist });
            } else if (engine === 'deepl') {
                result = await translateLinesDeepL(sanitizedLines, to);
            } else {
                result = await translateLinesGoogle(sanitizedLines, to);
            }

            const payload = {
                translations: result.translations,
                detectedLang: result.detectedLang || 'auto',
                targetLang: to,
                engine: result.engineUsed
            };
            cacheSet(cacheKey, payload);
            return res.status(200).json(Object.assign({ status: true }, payload));
        } catch (err) {
            const status = Number(err && err.status) || 502;
            return res.status(status).json({
                status: false,
                code: (err && err.code) || 'TRANSLATE_ERROR',
                message: (err && err.message) || 'Gagal menerjemahkan lirik.'
            });
        }
    }

    // Mode teks tunggal (kompatibilitas mundur GET /api/translate?text=...&to=...)
    const text = String(body.text || query.text || '').trim();
    if (!text) {
        return res.status(400).json({ status: false, message: 'Parameter teks wajib diisi.' });
    }
    if (text.length > 4000) {
        return res.status(400).json({ status: false, message: 'Teks terlalu panjang (maksimal 4000 karakter).' });
    }

    const singleKey = `single|${engine}|${to}|${text}`;
    const hit = cacheGet(singleKey);
    if (hit) return res.status(200).json(Object.assign({ status: true, cached: true }, hit));

    try {
        let singleResult;
        if (engine === 'ai') {
            const r = await translateLinesAI(text.split('\n'), to, { title: body.title || query.title, artist: body.artist || query.artist });
            singleResult = { original: text, translated: r.translations.join('\n'), detectedLang: r.detectedLang, targetLang: to, engine: 'ai' };
        } else if (engine === 'deepl') {
            const r = await translateLinesDeepL(text.split('\n'), to);
            singleResult = { original: text, translated: r.translations.join('\n'), detectedLang: r.detectedLang, targetLang: to, engine: 'deepl' };
        } else {
            const r = await googleTranslateSingle(text, to);
            singleResult = { original: text, translated: r.translated, detectedLang: r.detectedLang, targetLang: to, engine: 'google' };
        }
        cacheSet(singleKey, singleResult);
        return res.status(200).json(Object.assign({ status: true }, singleResult));
    } catch (err) {
        const status = Number(err && err.status) || 502;
        return res.status(status).json({
            status: false,
            code: (err && err.code) || 'TRANSLATE_ERROR',
            message: (err && err.message) || 'Terjemahan gagal diproses.'
        });
    }
};
