const { getLyrics1 } = require('./lyrics1.js');
const { getLyrics2 } = require('./lyrics2.js');
const { getPlainLyrics } = require('./lyrics-plain.js');
const { estimatePlainTiming } = require('./lyrics1.js');
const { getKugouLyrics } = require('./lyrics-kugou.js');
const { getKapanLagiLyrics } = require('./lyrics-kapanlagi.js');
const { getRriLyrics } = require('./lyrics-rri.js');
const { getBetterLyrics, parseDurationSeconds } = require('../../lib/betterlyrics.js');
const { getLyricsPlus } = require('./lyrics-lyricsplus.js');
const { getLrcRedLyrics } = require('./lyrics-lrcred.js');
const { getSimpMusicLyrics } = require('./lyrics-simpmusic.js');
const { getUnisonLyrics } = require('./lyrics-unison.js');
const { getPaxSenixLyrics } = require('./lyrics-paxsenix.js');
const { getYouTubeMusicLyrics, getYouTubeSubtitleLyrics } = require('./lyrics-youtube.js');
const { hasWordSync, candidateMatches } = require('./lyrics-util.js');

// Batas waktu API 1 (LRCLIB). Kalau lewat, langsung lanjut ke sumber berikutnya
// supaya user tidak menunggu terlalu lama (player abort di 25 dtk).
//
// Dulu 15 detik. Ketika LRCLIB membalas 502 dari Cloudflare, permintaan tetap
// menunggu 15 detik penuh + transkrip → total 17,5 detik dan hasilnya kosong.
// Sekarang 6 detik: sumber yang sehat menjawab < 2 detik, sumber yang mati
// dipotong cepat sehingga cadangan bisa jalan.
const LYRICS1_TIMEOUT = Math.max(1200, Number(process.env.LYRICS1_TIMEOUT_MS || 2500));
// Batas waktu sumber plain (lyrics.ovh).
const LYRICS_PLAIN_TIMEOUT = Math.max(1500, Number(process.env.LYRICS_PLAIN_TIMEOUT || 5000));
const LYRICS_KUGOU_TIMEOUT = Math.max(2000, Number(process.env.LYRICS_KUGOU_TIMEOUT || 6000));
// Batas waktu scraper KapanLagi (lirik.kapanlagi.com). Scrape halaman butuh
// 1-2 request (tebak slug, lalu index artis) → 5 detik cukup.
const LYRICS_KAPANLAGI_TIMEOUT = Math.max(1500, Number(process.env.LYRICS_KAPANLAGI_TIMEOUT || 5000));
// Batas waktu RRI (rubrik "Lirik Lagu"). Pencarian + ambil artikel ±1 dtk;
// 6 dtk memberi ruang bila proxy lambat.
const LYRICS_RRI_TIMEOUT = Math.max(2000, Number(process.env.LYRICS_RRI_TIMEOUT || 6000));
// Better Lyrics supplies TTML with syllable-level timing. Keep it in parallel
// with the existing Indonesia-heavy lyric providers so misses stay cheap.
const LYRICS_BETTERLYRICS_TIMEOUT = Math.max(1200, Number(process.env.LYRICS_BETTERLYRICS_TIMEOUT_MS || 3200));
// Penyedia tambahan (ikut gelombang paralel pertama). Semuanya menjawab < 1 dtk
// saat sehat; batas 4-5 dtk hanya pengaman bila salah satu mirror lambat.
const LYRICS_LYRICSPLUS_TIMEOUT = Math.max(1200, Number(process.env.LYRICS_LYRICSPLUS_TIMEOUT_MS || 4500));
const LYRICS_LRCRED_TIMEOUT = Math.max(1200, Number(process.env.LYRICS_LRCRED_TIMEOUT_MS || 4500));
const LYRICS_SIMPMUSIC_TIMEOUT = Math.max(1200, Number(process.env.LYRICS_SIMPMUSIC_TIMEOUT_MS || 4000));
const LYRICS_UNISON_TIMEOUT = Math.max(1200, Number(process.env.LYRICS_UNISON_TIMEOUT_MS || 4000));
const LYRICS_PAXSENIX_TIMEOUT = Math.max(1200, Number(process.env.LYRICS_PAXSENIX_TIMEOUT_MS || 5000));
const LYRICS_YTMUSIC_TIMEOUT = Math.max(1200, Number(process.env.LYRICS_YTMUSIC_TIMEOUT_MS || 5000));
const LYRICS_YTSUBTITLE_TIMEOUT = Math.max(1200, Number(process.env.LYRICS_YTSUBTITLE_TIMEOUT_MS || 5000));
// Penyedia bisa dimatikan lewat env LYRICS_DISABLED_PROVIDERS="paxsenix,unison".
const DISABLED_PROVIDERS = new Set(String(process.env.LYRICS_DISABLED_PROVIDERS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));

   
                          
                                                                              
                                                                              
                                                           
   
const LRCLIB_COOLDOWN_MS = Math.max(30000, Number(process.env.LYRICS_LRCLIB_COOLDOWN_MS || 300000));
let lrclibDownUntil = 0;

function withTimeout(promise, ms, label) {
    if (!ms) return promise;
    return Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error(label + ' timeout')), ms)),
    ]);
}

function hasLines(data) {
    return !!(data && data.lyrics && Array.isArray(data.lyrics.lines) && data.lyrics.lines.length > 0);
}

   
                                                                     
                                                                       
                                                             
                                                                            
   
function withEstimatedTiming(lines, durationSec) {
    if (!Array.isArray(lines) || !lines.length) return lines;
    const dur = Number(durationSec) || 0;
    const guessed = estimatePlainTiming(lines, dur);
    if (Array.isArray(guessed) && guessed.length >= 3) {
        return { lines: guessed.map((l) => ({ time: l.time, text: l.text })), estimated: true };
    }
    return { lines, estimated: false };
}

module.exports = async (req, res) => {
    if (req.method === 'OPTIONS') { res.status(200).end(); return; }
    if (req.method !== 'GET') { res.status(405).json({ status: false, message: 'Method not allowed' }); return; }
    const videoId = (req.query.id || req.body?.id || '').trim();
    const title = (req.query.title || req.body?.title || '').trim();
    const artist = (req.query.artist || req.body?.artist || '').trim();
    const album = (req.query.album || req.body?.album || '').trim();
    const duration = (req.query.duration || req.body?.duration || '').toString().trim();
    if (!videoId) { res.status(400).json({ status: false, message: 'Parameter id wajib diisi' }); return; }

    try {
        // ===== API 1: LRCLIB + KUGOU DIJALANKAN PARALEL =====
        // Dulu berurutan: LRCLIB dulu, baru cadangan. Saat LRCLIB mati, setiap
        // permintaan kehilangan 6 detik lebih dulu (terukur 8,7 detik di
        // produksi). Dengan paralel, waktu tunggu = sumber TERCEPAT.
        // LRCLIB tetap dipilih bila ia berhasil (kualitas sinkronisasi terbaik).
        const targetDurSec = parseDurationSeconds(duration);
        let lrclibErrored = false;
        const lrclibPromise = (Date.now() > lrclibDownUntil)
            ? withTimeout(getLyrics1(videoId, title, artist, targetDurSec), LYRICS1_TIMEOUT, 'lyrics1')
                .catch(() => { lrclibErrored = true; return null; })
            : Promise.resolve(null);
        const kugouPromise = withTimeout(
            getKugouLyrics({ title, artist, duration: targetDurSec }).catch(() => null),
            LYRICS_KUGOU_TIMEOUT,
            'lyrics-kugou'
        ).catch(() => null);
        const betterLyricsPromise = getBetterLyrics(
            { title, artist, album, duration: targetDurSec, videoId },
            { timeoutMs: LYRICS_BETTERLYRICS_TIMEOUT }
        ).catch(() => null);

        // ===== PENYEDIA TAMBAHAN (paralel, satu gelombang) =====
        // LyricsPlus (Apple/Musixmatch/Spotify per kata), lrc.red + BiniLyrics
        // (TTML Apple per ISRC), SimpMusic (komunitas, per videoId), Unison
        // (komunitas ODbL), PaxSenix (proksi Apple Music), YouTube Music (tab
        // lirik), YouTube Subtitle (caption video). Semua dibungkus timeout +
        // catch → yang gagal cukup menghasilkan null.
        const extraQuery = { title, artist, album, duration: targetDurSec, videoId };
        const runExtra = (name, factory, timeoutMs) => {
            if (DISABLED_PROVIDERS.has(name)) return Promise.resolve(null);
            let promise;
            try { promise = Promise.resolve(factory()); } catch { return Promise.resolve(null); }
            return withTimeout(promise.catch(() => null), timeoutMs, 'lyrics-' + name).catch(() => null);
        };
        const extraPromises = {
            lyricsplus: runExtra('lyricsplus', () => getLyricsPlus(extraQuery, { timeoutMs: LYRICS_LYRICSPLUS_TIMEOUT }), LYRICS_LYRICSPLUS_TIMEOUT + 300),
            lrcred: runExtra('lrcred', () => getLrcRedLyrics(extraQuery, { timeoutMs: LYRICS_LRCRED_TIMEOUT }), LYRICS_LRCRED_TIMEOUT + 300),
            simpmusic: runExtra('simpmusic', () => getSimpMusicLyrics(extraQuery, { timeoutMs: LYRICS_SIMPMUSIC_TIMEOUT }), LYRICS_SIMPMUSIC_TIMEOUT + 300),
            unison: runExtra('unison', () => getUnisonLyrics(extraQuery, { timeoutMs: LYRICS_UNISON_TIMEOUT }), LYRICS_UNISON_TIMEOUT + 300),
            paxsenix: runExtra('paxsenix', () => getPaxSenixLyrics(extraQuery, { timeoutMs: LYRICS_PAXSENIX_TIMEOUT }), LYRICS_PAXSENIX_TIMEOUT + 300),
            ytmusic: runExtra('ytmusic', () => getYouTubeMusicLyrics(extraQuery, { timeoutMs: LYRICS_YTMUSIC_TIMEOUT }), LYRICS_YTMUSIC_TIMEOUT + 300),
        };
        // Subtitle YouTube baru di-await di gelombang cadangan (kualitasnya
        // setara transkrip), tapi permintaannya sudah dimulai sekarang.
        const ytSubtitlePromise = runExtra('ytsubtitle', () => getYouTubeSubtitleLyrics(extraQuery, { timeoutMs: LYRICS_YTSUBTITLE_TIMEOUT }), LYRICS_YTSUBTITLE_TIMEOUT + 300);

        const extraNames = Object.keys(extraPromises);
        // Batas total gelombang pertama: sumber tercepat dijamin terpakai, yang
        // lambat tidak menahan seluruh respons (dulu semua di-await penuh).
        const FIRST_WAVE_BUDGET = Math.max(1500, Number(process.env.LYRICS_FIRST_WAVE_MS || 7000));
        const wave = [lrclibPromise, kugouPromise, betterLyricsPromise, ...extraNames.map((name) => extraPromises[name])];
        // Promise.race menang lebih dulu; yang telat diabaikan (tidak menahan
        // respons). Penyedia yang lambat hanya kehilangan kesempatan kali ini.
        const settled = await Promise.race([
            Promise.all(wave),
            new Promise((resolve) => setTimeout(() => resolve(null), FIRST_WAVE_BUDGET)),
        ]);
        const results = settled || [];
        const lrclibResult = results[0] || null;
        const kg = results[1] || null;
        const betterLyrics = results[2] || null;
        const extraResults = results.slice(3);
        const extra = {};
        extraNames.forEach((name, index) => { extra[name] = extraResults[index]; });
        const data1 = lrclibResult;
        if (lrclibErrored) lrclibDownUntil = Date.now() + LRCLIB_COOLDOWN_MS;
        else if (data1) lrclibDownUntil = 0;

        const scoreCandidateSource = (isRealSync, recDur) => {
            let sc = isRealSync ? 100 : 45;
            if (targetDurSec > 0 && recDur > 0) {
                const diff = Math.abs(recDur - targetDurSec);
                if (diff <= 4) sc += 35;
                else if (diff <= 9) sc += 20;
                else if (diff <= 16) sc += 5;
                else if (diff > 25) sc -= 35;
            }
            return sc;
        };

        const hasLrc = hasLines(data1);
        const hasKg = Boolean(kg && Array.isArray(kg.lines) && kg.lines.length);
        const hasBetter = Boolean(betterLyrics && Array.isArray(betterLyrics.lines) && betterLyrics.lines.length);

        // ===== PEMILIHAN KANDIDAT TERBAIK (satu tempat untuk semua sumber) =====
        // Skor: sinkron asli 100 / polos 45, +kesesuaian durasi (scoreCandidateSource),
        // +40 bila ada timing per kata (karaoke), +prioritas kecil per penyedia
        // sebagai pemecah seri. Hasil polos tetap ikut: bila tidak ada sumber
        // sinkron sama sekali, lirik polos terbaik diberi timing perkiraan.
        const PROVIDER_PRIORITY = {
            betterlyrics: 12, lyricsplus: 11, lrcred: 10, paxsenix: 9, lrclib: 8,
            simpmusic: 6, kugou: 5, ytmusic: 4, unison: 3,
        };
        const candidates = [];
        const pushCandidate = (provider, data, meta = {}) => {
            if (!data || !Array.isArray(data.lines) || !data.lines.length) return;
            if (!data.lines.some((line) => line && String(line.text || '').trim())) return;
            // Verifikasi judul/artis/durasi kandidat terhadap lagu yang diminta.
            // Tanpa ini, lirik lagu lain dengan durasi mirip bisa menang dan
            // pengguna melihat lirik yang tidak sesuai dengan lagu yang diputar.
            // Kandidat yang membawa judul/artisnya sendiri wajib cocok; yang
            // tidak membawa metadata (mis. LRCLIB/Kugou yang sudah memfilter
            // di handler-nya) tetap diterima.
            const candTitle = data.title || meta.title || '';
            const candArtist = data.artist || meta.artist || '';
            if (candTitle || candArtist) {
                const matches = candidateMatches(
                    { title, artist, duration: targetDurSec },
                    { title: candTitle, artist: candArtist, duration: Number(data.recordDuration) || 0 },
                    { durationTolerance: 12 }
                );
                if (!matches) return;
            }
            const isRealSync = data.type === 'synced' && !data.estimated;
            const recDur = Number(data.recordDuration) || 0;
            const wordSync = isRealSync && hasWordSync(data.lines);
            let score = scoreCandidateSource(isRealSync, recDur);
            if (wordSync) score += 40;
            score += PROVIDER_PRIORITY[provider] || 0;
            // Skor kepercayaan BetterLyrics dipakai: skor rendah = kurang yakin
            // cocok, jangan diberi prioritas penuh.
            if (provider === 'betterlyrics' && Number.isFinite(meta.providerScore)) {
                if (meta.providerScore < 0.6) score -= 25;
                else if (meta.providerScore >= 0.85) score += 8;
            }
            candidates.push({ provider, data, score, isRealSync, wordSync, recDur, ...meta });
        };
        // recordDuration BetterLyrics tidak diketahui (API tidak mengembalikan
        // durasi rekaman). Dulu diisi durasi yang diminta sehingga bonus durasi
        // selalu sempurna — kandidat salah lagu bisa mengalahkan yang benar.
        // 0 = netral, penilaian mengandalkan skor kepercayaan API.
        if (hasBetter) pushCandidate('betterlyrics', { lines: betterLyrics.lines, type: 'synced', estimated: false, recordDuration: 0, title: betterLyrics.title || '', artist: betterLyrics.artist || '' }, { providerScore: betterLyrics.score });
        if (hasLrc) pushCandidate('lrclib', { lines: data1.lyrics.lines, type: data1.lyrics.type, estimated: data1.lyrics.estimated, recordDuration: data1.recordDuration }, { source: 'lyrics1', recordId: data1.recordId || null });
        if (hasKg) pushCandidate('kugou', kg);
        for (const name of extraNames) pushCandidate(name, extra[name]);
        candidates.sort((a, b) => b.score - a.score);

        const best = candidates[0];
        // Sumber polos dari gelombang ini hanya dipakai bila tidak ada sumber
        // sinkron; kalau ada, biarkan KapanLagi/RRI (lirik Indonesia lebih
        // lengkap) dicoba dulu? Tidak — lirik sinkron selalu lebih berguna,
        // dan sumber polos di sini (YouTube Music, Unison) sudah terverifikasi
        // per lagu, jadi tetap dipakai sebelum scraper berbasis judul.
        if (best) {
            let lines = best.data.lines;
            let type = best.data.type === 'synced' ? 'synced' : 'plain';
            let estimated = Boolean(best.data.estimated);
            if (!best.isRealSync) {
                const timed = withEstimatedTiming(lines, targetDurSec);
                lines = timed.lines;
                estimated = estimated || timed.estimated;
                if (timed.estimated) type = 'synced';
            }
            const providerTitle = best.provider === 'lrclib' ? data1.title : (best.data.title || '');
            const providerArtist = best.provider === 'lrclib' ? data1.artist : (best.data.artist || '');
            const providerAlbum = best.provider === 'lrclib' ? data1.album : (best.data.album || '');
            res.status(200).json({
                status: true,
                input: { id: videoId },
                result: {
                    videoId,
                    title: title || providerTitle || data1?.title || '',
                    artist: artist || providerArtist || data1?.artist || '',
                    album: album || providerAlbum || data1?.album || '',
                    source: best.source || (type === 'synced' ? 'lyrics-synced' : 'lyrics-plain'),
                    provider: best.provider,
                    wordSync: best.wordSync,
                    recordDuration: best.recDur || targetDurSec || Number(data1?.recordDuration) || 0,
                    recordId: best.recordId || null,
                    candidates: candidates.map((c) => ({ provider: c.provider, score: c.score, synced: c.isRealSync, wordSync: c.wordSync })),
                    lyrics: { type, lines, estimated }
                }
            });
            return;
        }

        // ===== API 1b: PLAIN LYRICS (cadangan independen) =====
        // Ditambahkan karena LRCLIB bisa mati total (502 Cloudflare) sementara
        // transkrip butuh sumber audio yang juga bisa mati → dulu hasilnya
        // "Lirik belum tersedia" untuk semua lagu. Sumber ini hanya butuh
        // judul + artis, tidak bergantung pada audio maupun LRCLIB.
        // KapanLagi dijalankan PARALEL dengan lyrics.ovh: keduanya hanya butuh
        // judul + artis, jadi tidak menambah waktu tunggu. KapanLagi didahulukan
        // karena katalog lirik Indonesia-nya jauh lebih lengkap
        // (lyrics.ovh hanya kena 1 dari 4 lagu uji).
        const lookupQuery = { title: data1?.title || title, artist: data1?.artist || artist };
        // Keduanya sudah mulai jalan bersamaan, tapi hasil KapanLagi di-await
        // lebih dulu: kalau KapanLagi kena, pengguna tidak perlu menunggu
        // lyrics.ovh yang bisa lambat/timeout. Kalau KapanLagi kosong, hasil
        // lyrics.ovh sudah setengah jalan sehingga tidak menambah waktu total.
        const kapanlagiPromise = withTimeout(
            getKapanLagiLyrics(lookupQuery).catch(() => null),
            LYRICS_KAPANLAGI_TIMEOUT,
            'lyrics-kapanlagi'
        ).catch(() => null);
        const plainPromise = withTimeout(
            getPlainLyrics(lookupQuery).catch(() => null),
            LYRICS_PLAIN_TIMEOUT,
            'lyrics-plain'
        ).catch(() => null);
        // RRI (rubrik "Lirik Lagu") — sumber tambahan untuk lagu daerah,
        // dangdut, dan rilisan baru yang tidak ada di LRCLIB/Kugou/lyrics.ovh.
        // Dijalankan paralel sehingga tidak menambah waktu tunggu.
        const rriPromise = withTimeout(
            getRriLyrics({ title: lookupQuery.title, artist: lookupQuery.artist, url: req.query.url || '' }).catch(() => null),
            LYRICS_RRI_TIMEOUT,
            'lyrics-rri'
        ).catch(() => null);

        const kapanlagi = await kapanlagiPromise;

        // ===== API 1b-0: KAPANLAGI (scraper lirik.kapanlagi.com) =====
        if (kapanlagi && kapanlagi.lines && kapanlagi.lines.length) {
            const timed = withEstimatedTiming(kapanlagi.lines, targetDurSec);
            res.status(200).json({
                status: true,
                input: { id: videoId },
                result: {
                    videoId,
                    title: data1?.title || title || '',
                    artist: data1?.artist || artist || '',
                    album: data1?.album || '',
                    source: timed.estimated ? 'lyrics-synced' : 'plain',
                    provider: 'kapanlagi',
                    recordDuration: data1?.recordDuration || 0,
                    recordId: null,
                    lyrics: { type: timed.estimated ? 'synced' : 'plain', lines: timed.lines, estimated: true }
                }
            });
            return;
        }

        const rri = await rriPromise;

        // ===== API 1b-(-1): RRI (rri.co.id) =====
        // Berbentuk paragraf tanpa timestamp → diberi timing perkiraan dari
        // durasi lagu supaya tetap bergulir (bukan teks diam).
        if (rri && rri.lines && rri.lines.length) {
            const timed = withEstimatedTiming(rri.lines, targetDurSec);
            res.status(200).json({
                status: true,
                input: { id: videoId, url: rri.url },
                result: {
                    videoId,
                    title: rri.meta && rri.meta.title ? rri.meta.title : (data1?.title || title || ''),
                    artist: rri.meta && rri.meta.artist ? rri.meta.artist : (data1?.artist || artist || ''),
                    album: data1?.album || '',
                    source: timed.estimated ? 'lyrics-synced' : 'plain',
                    provider: 'rri',
                    sourceUrl: rri.url,
                    recordDuration: data1?.recordDuration || 0,
                    recordId: null,
                    lyrics: { type: timed.estimated ? 'synced' : 'plain', lines: timed.lines, estimated: true }
                }
            });
            return;
        }

        const plain = await plainPromise;
        if (plain && plain.lines && plain.lines.length) {
            const timed = withEstimatedTiming(plain.lines, targetDurSec);
            res.status(200).json({
                status: true,
                input: { id: videoId },
                result: {
                    videoId,
                    title: data1?.title || title || '',
                    artist: data1?.artist || artist || '',
                    album: data1?.album || '',
                    source: timed.estimated ? 'lyrics-synced' : 'plain',
                    provider: plain.provider || 'plain',
                    recordDuration: data1?.recordDuration || 0,
                    recordId: null,
                    lyrics: { type: timed.estimated ? 'synced' : 'plain', lines: timed.lines, estimated: true }
                }
            });
            return;
        }

        // ===== API 1c: YOUTUBE SUBTITLE (caption video) =====
        // Permintaannya sudah dimulai di gelombang pertama; di sini tinggal
        // di-await. Lebih murah dan lebih cepat daripada transkrip audio.
        const ytSubtitle = await ytSubtitlePromise;
        if (ytSubtitle && Array.isArray(ytSubtitle.lines) && ytSubtitle.lines.length) {
            res.status(200).json({
                status: true,
                input: { id: videoId },
                result: {
                    videoId,
                    title: data1?.title || title || '',
                    artist: data1?.artist || artist || '',
                    album: data1?.album || '',
                    source: 'lyrics-synced',
                    provider: 'ytsubtitle',
                    language: ytSubtitle.language || '',
                    recordDuration: data1?.recordDuration || 0,
                    recordId: null,
                    lyrics: { type: 'synced', lines: ytSubtitle.lines, estimated: false }
                }
            });
            return;
        }

        // ===== API 2: fallback (transkrip audio asli) =====
        // Hanya dijalankan kalau API 1 tidak menemukan lirik, dan selalu
        // di-await penuh agar cleanup file temp di transcribe.js selesai
        // sebelum function Netlify dibekukan.
        const data2 = await getLyrics2(videoId).catch(() => null);

        if (hasLines(data2)) {
            res.status(200).json({
                status: true,
                input: { id: videoId },
                result: {
                    videoId,
                    title: data2.title || data1?.title || title || '',
                    artist: data2.artist || data1?.artist || artist || '',
                    album: data1?.album || '',
                    source: 'lyrics2',
                    provider: 'transcribe',
                    recordDuration: 0,
                    recordId: null,
                    lyrics: data2.lyrics
                }
            });
            return;
        }

        // Tidak ada lirik di kedua sumber.
        res.status(200).json({
            status: true,
            input: { id: videoId },
            result: {
                videoId,
                title: data1?.title || title || '',
                artist: data1?.artist || artist || '',
                album: data1?.album || '',
                source: 'none',
                provider: 'none',
                lyrics: { type: 'none', lines: [] }
            }
        });
    } catch (e) {
        res.status(500).json({ status: false, message: 'Gagal: ' + e.message });
    }
};
