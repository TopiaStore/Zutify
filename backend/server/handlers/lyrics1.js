const lrclib = require('./lrclib.js');
const { translateLines } = require('./translate.js');

// Kunci publik YouTube Music Web (bukan rahasia) sebagai fallback.
const PUBLIC_YT_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
const API_KEY = String(process.env.YT_MUSIC_API_KEY || '').trim() || PUBLIC_YT_KEY;

// Ambang batas kepercayaan: bila skor kandidat terbaik di bawah nilai ini,
// lirik TIDAK ditampilkan (biarkan kosong agar pemanggil fallback ke sumber
// berikutnya).
const CONFIDENCE_MIN = 0.45;
// Guard: artis diketahui tapi jelas beda dari kandidat (cover/lagu lain dengan
// judul mirip) — skor di-cap di bawah ambang batas sehingga ditolak.
const ARTIST_MISMATCH_CAP = 0.30;
// Di bawah nilai ini, nama artis dianggap BUKAN orang yang sama. Dengan
// artistSimilarity() yang sadar-token, kecocokan sungguhan ("Muhammad Tulus"
// vs "Tulus") bernilai >= 0.86, sedangkan artis lain hanya ~0.21 dari
// kemiripan huruf judul/nama sehingga dulu bisa lolos ambang 0.45.
const ARTIST_TRUST_MIN = 0.45;
// Bobot kecil untuk lirik yang punya timestamp (synced), dipakai sebagai
// penentu saat dua kandidat skornya berdekatan.
const SYNCED_TIE_WINDOW = 0.08;
// Mode ketat: hanya terima lirik ber-timestamp (synced). Kalau lagu hanya
// punya plain lyrics, hasilnya dianggap kosong sehingga router lanjut ke
// API 2 (transkrip audio) yang tetap punya penanda waktu.
const REQUIRE_SYNCED = process.env.LYRICS_REQUIRE_SYNCED === '1';
// Lirik yang hanya tersedia plain (tanpa timestamp) tetap ditampilkan
// bergulir dengan waktu perkiraan. Set LYRICS_ESTIMATE_PLAIN=0 untuk mematikan.
const ESTIMATE_PLAIN = process.env.LYRICS_ESTIMATE_PLAIN !== '0';
// Anggaran waktu pencarian kandidat. Klien membatalkan request di 25 dtk dan
// router lyrics.js memotong di 15 dtk; tanpa batas ini variasi query yang
// tidak menemukan apa pun bisa memakan >20 dtk.
const SEARCH_BUDGET_MS = 9000;

function getRunsText(runs) { return Array.isArray(runs) ? runs.map(r => r.text || '').join('') : ''; }

// Parse LRC: [mm:ss.xx] / [mm:ss.xxx] / [mm:ss], beberapa timestamp per baris,
// plus tag [offset:+/-ms] dan word-sync <mm:ss.xx> di dalam baris.
//
// Baris yang memakai word-sync (LRC enhanced) juga mengembalikan `words`,
// yaitu daftar { t, text } dalam detik. Sebelumnya penanda <mm:ss.xx> hanya
// DIBUANG, sehingga engine karaoke terpaksa menebak timing per kata — sumber
// utama rasa "kadang cepat, kadang lambat".
function parseSyncedLyrics(raw) {
    if (!raw) return [];

    let offset = 0;
    const offsetMatch = raw.match(/\[offset:\s*([+-]?\d+)\]/i);
    if (offsetMatch) offset = parseInt(offsetMatch[1], 10) / 1000;

    const lines = [];
    const timeTag = /\[(\d{1,3}):(\d{2})(?:[.:](\d{2,3}))?\]/g;
    const wordTag = /<(\d{1,3}):(\d{2})(?:[.:](\d{2,3}))?>/g;

    const toSeconds = (mm, ss, frac) => {
        let f = 0;
        if (frac) f = frac.length === 3 ? parseInt(frac, 10) / 1000 : parseInt(frac, 10) / 100;
        return parseInt(mm, 10) * 60 + parseInt(ss, 10) + f;
    };

    for (const rawLine of raw.split('\n')) {
        const line = rawLine.replace(/\r/g, '');
        const stamps = [];
        let m;
        timeTag.lastIndex = 0;
        while ((m = timeTag.exec(line)) !== null) {
            stamps.push(toSeconds(m[1], m[2], m[3]));
        }
        if (!stamps.length) continue;

        // Timing per kata (bila ada): teks di antara dua penanda <mm:ss.xx>.
        const marks = [];
        wordTag.lastIndex = 0;
        while ((m = wordTag.exec(line)) !== null) {
            marks.push({ index: m.index, end: wordTag.lastIndex, time: toSeconds(m[1], m[2], m[3]) });
        }
        let segments = null;
        if (marks.length >= 2) {
            const collected = [];
            for (let k = 0; k < marks.length; k++) {
                const stop = k + 1 < marks.length ? marks[k + 1].index : line.length;
                const chunk = line.slice(marks[k].end, stop)
                    .replace(/\[[a-zA-Z]+:.*?\]/g, '')
                    .replace(/\[\d{1,3}:\d{2}(?:[.:]\d{2,3})?\]/g, '')
                    .trim();
                if (!chunk) continue;
                const startSec = Math.round(Math.max(0, marks[k].time - offset) * 100) / 100;
                const nextSec = k + 1 < marks.length ? Math.round(Math.max(0, marks[k + 1].time - offset) * 100) / 100 : null;
                collected.push({ time: startSec, end: nextSec != null && nextSec > startSec ? nextSec : undefined, text: chunk });
            }
            if (collected.length >= 2) {
                // Gabungan segments[].text HARUS sama dengan text baris (termasuk
                // spasi) agar karaoke per kata aktif di frontend. Tambahkan spasi
                // antar kata, lalu samakan text baris dengan gabungan tersebut.
                collected.forEach((seg, idx) => {
                    seg.text = idx < collected.length - 1 ? seg.text + ' ' : seg.text;
                });
                segments = collected;
            }
        }

        // Buang semua timestamp, tag metadata, dan penanda word-sync.
        let text = line
            .replace(timeTag, '')
            .replace(/\[[a-zA-Z]+:.*?\]/g, '')
            .replace(/<\d{1,3}:\d{2}(?:[.:]\d{2,3})?>/g, '')
            .trim();
        // Samakan dengan gabungan segmen agar validasi frontend lolos.
        if (segments) text = segments.map((seg) => seg.text).join('').trim();

        for (const stamp of stamps) {
            const t = stamp - offset;
            // Baris tanpa teks di LRC = penanda jeda/instrumental. Dulu diubah
            // jadi "• • •" sehingga tampil sebagai baris titik-titik yang ikut
            // terisi di layar. Sekarang dibiarkan kosong: dipakai engine untuk
            // menghitung kapan baris sebelumnya selesai dinyanyikan, lalu
            // tidak dirender.
            const item = { time: Math.round(Math.max(0, t) * 100) / 100, text };
            // Word-sync hanya valid untuk baris dengan satu timestamp.
            // Format segments { time, end, text } dipakai frontend; field
            // words { t, text } dipertahankan untuk kompatibilitas lama.
            if (segments && stamps.length === 1) {
                item.segments = segments;
                item.words = segments.map((seg) => ({ t: seg.time, text: seg.text.trim() }));
            }
            lines.push(item);
        }
    }

    // Metadata (ti: ar/ al/ length) seringkali tidak berurutan; urutkan saja.
    lines.sort((a, b) => a.time - b.time);

    // Dedup baris dengan waktu identik (hasil multi-timestamp yang sama).
    return lines.filter((l, i) => i === 0 || l.time !== lines[i - 1].time || l.text !== lines[i - 1].text);
}

function parsePlainLyrics(p) {
    if (!p) return [];
    return p.split('\n').map(t => t.trim()).filter(t => t).map(t => ({ time: -1, text: t }));
}

// Bobot kata untuk estimasi: jumlah gugus vokal (silabis). Untuk bahasa
// Indonesia ini jauh lebih akurat daripada jumlah huruf, karena durasi nyanyi
// mengikuti jumlah suku kata ("me-nel-pon" = 3, bukan 8).
function syllableWeight(text) {
    if (!text) return 1;
    // 'y' hanya vokal di akhir kata ("ba-by"), di tengah ia konsonan
    // ("sa-yang" bukan "sa-yang" satu suku). Tanpa aturan ini lagu Indonesia
    // seperti "sayang" salah dihitung 1 suku kata.
    let core = String(text).toLowerCase();
    // Aksen dibuang lebih dulu (é -> e) agar hitungan vokal tetap benar.
    try { core = core.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {               }
    core = core.replace(/[^a-z0-9]/g, '');
    if (/[bcdfghjklmnpqrstvwxz]y$/.test(core)) core = core.slice(0, -1) + 'i';
    const groups = core.match(/[aeiou]+/g);
    if (!groups || !groups.length) return Math.max(1, Math.round(core.length / 3) || 1);
    return Math.max(1, groups.length);
}

   
                                                                          
                                                                           
                                              
  
                                                                             
                                                                           
                                                                           
                                                     
  
                                                                               
   
function estimatePlainTiming(lines, durationSec) {
    const duration = parseFloat(durationSec) || 0;
    if (!Array.isArray(lines) || !(duration > 20)) return [];

    const items = [];
    for (const line of lines) {
        const text = (line && line.text ? String(line.text) : '').trim();
        if (!text) continue;
        // Baris yang diakhiri tanda baca biasanya disusul jeda napas.
        const pause = /[.!?…]$/.test(text) ? 1.3 : 1;
        items.push({ text, translation: line.translation || '', weight: syllableWeight(text) * pause });
    }
    if (items.length < 3) return [];

    const totalLyricWeight = items.reduce((sum, it) => sum + it.weight, 0);
    if (!(totalLyricWeight > 0)) return [];

    // --- Jeda struktural -----------------------------------------------------
    // Lagu pop/dangdut hampir selalu punya jeda instrumental: setelah chorus,
    // sebelum bait baru, dan menjelang outro. Sebelumnya semua waktu dibagi
    // rata ke baris lirik saja, sehingga tidak ada ruang untuk jeda itu dan
    // lirik "berlari" mendahului nyanyian (dikeluhkan: "terlalu cepat").
    // Jeda diberi bobot dalam satuan yang sama dengan bobot suku kata,
    // ditaksir relatif terhadap panjang baris rata-rata.
    const avgWeight = totalLyricWeight / items.length;
    const gaps = new Array(items.length).fill(0);
    const normText = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    for (let i = 1; i < items.length; i++) {
        let gap = 0;
        // Jeda kecil antarbaris (napas).
        gap += 0.18;
        // Kembali ke baris yang sudah pernah dinyanyikan → awal chorus/bait baru.
        const key = normText(items[i].text);
        const seenBefore = items.slice(0, i).some((it) => normText(it.text) === key);
        if (seenBefore && normText(items[i - 1].text) !== key) gap += 0.55;
        // Setiap 4 baris biasanya pergantian frasa.
        if (i % 4 === 0) gap += 0.35;
        gaps[i] = avgWeight * gap;
    }

    const intro = Math.min(20, Math.max(5, duration * 0.065));
    const outro = Math.min(12, Math.max(2, duration * 0.03));
    const span = duration - intro - outro;
    // Terlalu banyak baris untuk durasi sesingkat itu → hasil tebakan akan
    // kacau, lebih baik jangan ditebak.
    if (span <= items.length * 0.7) return [];

    const totalGap = gaps.reduce((a, b) => a + b, 0);
    // Jeda tidak boleh memakan lebih dari 30% durasi nyanyi.
    const maxGap = span * 0.3;
    const gapScale = totalGap > maxGap ? maxGap / totalGap : 1;
    const total = totalLyricWeight + totalGap * gapScale;

    let acc = 0;
    const out = [];
    for (let i = 0; i < items.length; i++) {
        acc += gaps[i] * gapScale;
        const time = intro + (span * acc) / total;
        acc += items[i].weight;
        out.push({
            time: Math.round(time * 100) / 100,
            text: items[i].text,
            translation: items[i].translation,
        });
    }
    return out;
}

function cleanT(t) {
    if (!t) return '';
    return t
        .replace(/(\(.*?(official|lyric|video|audio|mv|visualizer).*?\)|\[.*?(official|lyric|video|audio|mv|visualizer).*?\]|-.*?(official|lyric|video|audio|mv|visualizer).*?|Official\s*Music\s*Video|Official\s*Video|Official\s*Audio|Lyric\s*Video|Full\s*Audio)/gi, '')
        .replace(/f(ea)?t\..*/gi, '')
        .replace(/[-_]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function cleanA(a) {
    if (!a) return '';
    return a.replace(/-\s*Topic/gi, '').replace(/\s+/g, ' ').trim();
}

// Kata yang bukan bagian nama artis (dipakai saat membandingkan nama).
const ARTIST_NOISE = new Set([
    'the', 'official', 'music', 'musik', 'band', 'vevo', 'topic', 'channel',
    'indonesia', 'feat', 'ft', 'dan', 'and', 'x', 'ost', 'original', 'soundtrack',
]);

// Nama depan/honorifik yang sering HANYA ada di satu sisi. YouTube Music sering
// menulis "Muhammad Tulus" padahal LRCLIB menyimpannya sebagai "Tulus" — dulu
// perbedaan ini membuat pencarian lirik gagal total (lirik dianggap tidak ada).
const ARTIST_PREFIX = new Set([
    'muhammad', 'mohammad', 'mohamad', 'muhamad', 'mochamad', 'mochammad',
    'haji', 'hj', 'h.', 'raden', 'r.', 'gusti', 'de',
]);

   
                                                                      
  
                                                                               
                                                                             
                                                                               
                                                           
  
                                                               
   
function artistVariants(artist) {
    const out = [];
    const push = (value) => {
        const clean = String(value || '').replace(/\s+/g, ' ').trim();
        if (!clean) return;
        const key = clean.toLowerCase();
        if (out.some(x => x.toLowerCase() === key)) return;
        out.push(clean);
    };

    const base = cleanA(String(artist || ''))
        .replace(/\s*[|•·]\s*/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!base) return out;

    push(base);

    // Buang embel-embel kanal: "Tulus Official", "Tulus VEVO", "Tulus - Topic".
    const tanpaEmbel = base
        .replace(/\s*[-–]\s*topic$/i, '')
        .replace(/\s*\(?(official|vevo|music|channel)\s*\)?$/i, '')
        .replace(/\s*\(.*?\)\s*/g, ' ')
        .trim();
    push(tanpaEmbel);

    // Pisahkan kolaborasi: "Tulus, Nadin Amizah" / "Tulus feat. X".
    base.split(/\s*(?:,|&|\/|\bfeat\.?\b|\bft\.?\b|\bdan\b|\band\b|\bx\b)\s*/i)
        .forEach(part => push(part));

    // Buang nama depan/honorifik: "Muhammad Tulus" -> "Tulus".
    let toks = tanpaEmbel.split(' ').filter(Boolean);
    while (toks.length > 1 && ARTIST_PREFIX.has(toks[0].toLowerCase().replace(/\.$/, ''))) {
        toks = toks.slice(1);
        push(toks.join(' '));
    }

    // Masih panjang (> 2 kata): coba dua kata terakhir, biasanya bagian nama
    // panggung ("Sheila On 7" tetap utuh, tapi "Ahmad Dhani Dewa" -> "Dewa").
    if (toks.length > 2 && !/^(sheila|padi|dere|kahitna|slank|god|jamrud)$/i.test(toks[0])) {
        push(toks.slice(-2).join(' '));
    }

    return out;
}

function artistTokens(s) {
    const set = new Set();
    normText(s).split(' ').forEach(t => {
        if (t && !ARTIST_NOISE.has(t)) set.add(t);
    });
    return set;
}

   
                                                              
  
                                                                             
                                                                          
                                                                              
                                          
   
function artistSimilarity(a, b) {
    const A = artistTokens(a);
    const B = artistTokens(b);
    if (!A.size || !B.size) return 0;

    let inter = 0;
    A.forEach(t => {
        if (B.has(t)) { inter++; return; }
        // toleransi salah ketik/imbuhan ("tulus" vs "tuluss")
        if (t.length >= 4) {
            let found = false;
            B.forEach(u => {
                if (found) return;
                if (u.length >= 4 && (u.startsWith(t.slice(0, 4)) && Math.abs(u.length - t.length) <= 2)) found = true;
            });
            if (found) inter++;
        }
    });

    const minSize = Math.min(A.size, B.size);
    if (inter >= minSize && minSize > 0) {
        // Semua kata nama pendek ada di nama panjang => "Muhammad Tulus" == "Tulus".
        const extra = Math.max(A.size, B.size) - inter;
        return extra === 0 ? 1 : Math.max(0.86, 1 - extra * 0.04);
    }

    const union = A.size + B.size - inter;
    const jaccard = union > 0 ? inter / union : 0;
    return Math.max(textSimilarity(a, b), jaccard);
}

// ---------------- Scoring kemiripan (judul / artis / durasi) ----------------

function normText(s) {
    if (!s) return '';
    return String(s)
        .toLowerCase()
        .replace(/\(.*?\)|\[.*?\]/g, ' ')
        .replace(/f(ea)?t\..*$/g, ' ')
        .replace(/[^a-z0-9\u00C0-\u024F]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++) {
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        prev = cur;
    }
    return prev[b.length];
}

function textSimilarity(a, b) {
    a = normText(a);
    b = normText(b);
    if (!a || !b) return 0;
    if (a === b) return 1;
    const lev = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
    const ta = new Set(a.split(' ')), tb = new Set(b.split(' '));
    let inter = 0;
    ta.forEach(t => { if (tb.has(t)) inter++; });
    const union = ta.size + tb.size - inter;
    const jac = union ? inter / union : 0;
    let score = Math.max(lev, jac * 0.95);
    if (a.length >= 4 && b.includes(a)) score = Math.min(1, score + Math.min(0.2, a.length / b.length));
    else if (b.length >= 4 && a.includes(b)) score = Math.min(1, score + Math.min(0.2, b.length / a.length));
    return Math.max(0, Math.min(1, score));
}

// Skor kesesuaian durasi: selisih <= 3 dtk = 1.0, >= 90 dtk = 0.
function durationScore(knownSec, candSec) {
    const diff = Math.abs(knownSec - candSec);
    if (diff <= 3) return 1;
    if (diff >= 90) return 0;
    return (90 - diff) / 87;
}

// trackName LRCLIB kadang menyertakan nama artis ("TULUS - Teh Hijau").
// Buang prefix artis bila memang terdeteksi supaya judul dinilai apa adanya.
function stripArtistPrefix(trackName, artistName) {
    if (!trackName) return '';
    const parts = String(trackName).split(/\s+-\s+/);
    if (parts.length < 2) return trackName;
    const head = parts[0].trim();
    const tail = parts.slice(1).join(' - ').trim();
    const artistKnown = !!artistName && textSimilarity(head, artistName) >= 0.5;
    const headLooksLikeArtist = /^[A-Z0-9 .&'’]+$/.test(head) || head.split(' ').length <= 4;
    if (artistKnown || headLooksLikeArtist) return tail || trackName;
    return trackName;
}

// Skor satu kandidat: judul 0.50 + artis 0.30 + durasi 0.20.
function scoreCandidate(rec, cTitle, cArtist, durationSec, isExactMatch) {
    const artistKnown = !!(cArtist && cArtist.toLowerCase() !== 'unknown');
    const candTitle = stripArtistPrefix(rec.trackName, cArtist || rec.artistName);
    const titleSim = Math.max(
        textSimilarity(cTitle, rec.trackName),
        textSimilarity(cTitle, candTitle)
    );
    const artistSim = artistKnown ? artistSimilarity(cArtist, rec.artistName) : 1;
    const candDur = parseFloat(rec.duration);
    const hasDur = durationSec > 0 && isFinite(candDur) && candDur > 0;

    const parts = [[0.50, titleSim]];
    if (artistKnown) parts.push([0.30, artistSim]);
    if (hasDur) parts.push([0.20, durationScore(durationSec, candDur)]);

    const wSum = parts.reduce((s, p) => s + p[0], 0);
    let score = parts.reduce((s, p) => s + p[0] * p[1], 0) / wSum;

    if (isExactMatch) score = Math.min(1, score + 0.03);
    if (artistKnown && artistSim < ARTIST_TRUST_MIN) score = Math.min(score, ARTIST_MISMATCH_CAP);
    if (!hasDur && !isExactMatch) score = Math.max(0, score - 0.02);

    return score;
}

   
                                       
                                                                              
                                                                               
                                                                         
                                                              
                                                                           
                                 
                           
                                                                          
                                 
                                                                       
                                                                         
                                                                         
                                                      
  
                                                                             
                                              
   
function syncedQuality(rec) {
    const raw = rec && rec.syncedLyrics;
    if (!raw || !String(raw).trim()) return 0;
    const rows = String(raw).split(/\r?\n/);
    const times = [];
    const texts = [];
    for (const row of rows) {
        const line = row.trim();
        if (!line) continue;
        const m = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{2,3}))?\]\s*(.*)$/.exec(line);
        if (!m) continue;
        const frac = m[3] ? (m[3].length === 3 ? Number(m[3]) / 1000 : Number(m[3]) / 100) : 0;
        times.push(Number(m[1]) * 60 + Number(m[2]) + frac);
        texts.push(m[4].trim());
    }
    if (texts.length < 4) return 0.2;

    let empty = 0;
    let merged = 0;
    let totalLen = 0;
    for (const text of texts) {
        if (!text) { empty++; continue; }
        totalLen += text.length;
        // 2+ koma / titik dua panjang = beberapa frasa digabung dalam 1 baris.
        const commas = (text.match(/,/g) || []).length;
        if (commas >= 2 || text.length > 70) merged++;
    }
    const filled = Math.max(1, texts.length - empty);
    const emptyRatio = empty / texts.length;
    const mergedRatio = merged / filled;
    const avgLen = totalLen / filled;

    let q = 1;
    if (emptyRatio > 0.10) q -= Math.min(0.35, (emptyRatio - 0.10) * 2.5);
    if (mergedRatio > 0.10) q -= Math.min(0.45, (mergedRatio - 0.10) * 1.6);
    if (avgLen > 28) q -= Math.min(0.35, (avgLen - 28) / 40);

    // Laju baris: rekaman yang menggabungkan frasa punya jarak antar baris
    // jauh lebih panjang (mis. 8 dtk/baris vs 3-5 dtk/baris).
    const dur = parseFloat(rec.duration) || 0;
    const span = times.length > 1 ? times[times.length - 1] - times[0] : 0;
    if (dur > 60 && span > 0) {
        const perLine = span / filled;
        if (perLine > 7.5) q -= Math.min(0.3, (perLine - 7.5) / 12);
    }

    return Math.max(0, Math.min(1, q));
}

// Bobot kualitas pada skor akhir pemilihan rekaman.
const QUALITY_WEIGHT = 0.18;

// Pilih kandidat terbaik: skor tertinggi; baris ber-timestamp (syncedLyrics)
// diberi bonus tetap karena jauh lebih akurat per detik daripada lirik plain
// yang membuat lirik diam di layar.
const SYNCED_BONUS = 0.10;

function pickBest(candidates, cTitle, cArtist, durationSec) {
    let best = null;
    for (const rec of candidates) {
        const isSynced = lrclib.hasSynced(rec);
        const quality = isSynced ? syncedQuality(rec) : 0;
        const score = scoreCandidate(rec, cTitle, cArtist, durationSec, false)
            + (isSynced ? SYNCED_BONUS : 0)
            + (isSynced ? QUALITY_WEIGHT * quality : 0);
        if (!best) { best = { score, rec, isSynced }; continue; }
        if (score > best.score + SYNCED_TIE_WINDOW) { best = { score, rec, isSynced }; continue; }
        if (Math.abs(score - best.score) <= SYNCED_TIE_WINDOW && isSynced && !best.isSynced) {
            best = { score, rec, isSynced };
        }
    }
    return best;
}

async function fetchMeta(videoId, title, artist) {
    let outTitle = title;
    let outArtist = artist;
    let album = '';

    if (!outTitle || !outArtist) {
        try {
            const url = new URL('https://www.youtube.com/oembed');
            url.searchParams.set('url', 'https://www.youtube.com/watch?v=' + videoId);
            url.searchParams.set('format', 'json');
            const oembed = await fetchJson(url.toString(), 3000);
            if (oembed && oembed.title) {
                if (!outTitle) outTitle = oembed.title;
                if (!outArtist) outArtist = oembed.author_name || '';
            }
        } catch (e) {}
    }

    if (!outTitle || !outArtist) {
        try {
            const ytData = await postJson(
                'https://music.youtube.com/youtubei/v1/next' + (API_KEY ? '?key=' + encodeURIComponent(API_KEY) : ''),
                { context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20240101.00.00', hl: 'en', gl: 'ID' } }, videoId },
                4000
            );
            const c = ytData?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.contents?.[0]?.playlistPanelVideoRenderer || {};
            if (!outTitle) outTitle = getRunsText(c.title?.runs || []);
            if (!outArtist) outArtist = getRunsText(c.shortBylineText?.runs || c.longBylineText?.runs || []);
            if (!album) album = getRunsText(c.longBylineText?.runs || []);
        } catch (e) {}
    }

    return { title: outTitle || '', artist: outArtist || '', album };
}

function fetchJson(url, timeout) {
    return new Promise((resolve, reject) => {
        const https = require('https');
        const req = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json' }, timeout }, (res) => {
            let d = '';
            res.on('data', c => d += c);
            res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { resolve(null); } });
        });
        req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
        req.on('error', reject);
    });
}

function postJson(url, payload, timeout) {
    return new Promise((resolve, reject) => {
        const https = require('https');
        const u = new URL(url);
        const body = JSON.stringify(payload);
        const req = https.request({
            hostname: u.hostname,
            path: u.pathname + u.search,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(body),
                'User-Agent': 'Mozilla/5.0 Chrome/120.0.0.0',
                'Origin': 'https://music.youtube.com'
            },
            timeout
        }, (res) => {
            let d = '';
            res.on('data', c => d += c);
            res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { resolve(null); } });
        });
        req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
        req.on('error', reject);
        req.write(body);
        req.end();
    });
}

async function getLyrics1(videoId, queryTitle = '', queryArtist = '', queryDuration = 0) {
    const d = parseFloat(queryDuration);
    const durationSec = isFinite(d) && d > 0 ? d : 0;

    const meta = await fetchMeta(videoId, (queryTitle || '').trim(), (queryArtist || '').trim());
    let title = meta.title;
    let artist = meta.artist;
    const album = meta.album;

    let cTitle = cleanT(title);
    let cArtist = cleanA(artist);

    // Judul format "Artist - Song Name" -> pisahkan.
    if (cTitle.includes(' - ')) {
        const parts = cTitle.split(' - ');
        const pArtist = parts[0].trim();
        const pSong = parts.slice(1).join(' - ').trim();
        if (!cArtist || cArtist.toLowerCase() === 'unknown' || cTitle.toLowerCase().includes(cArtist.toLowerCase())) {
            cArtist = pArtist;
        }
        cTitle = pSong;
    }

    let best = null;

    if (cTitle) {
        // 1. Exact match /api/get — LRCLIB sendiri yang mencocokkan
        //    track_name + artist_name (+ duration). Tetap diverifikasi skor.
        //    Nama artis dicoba dalam beberapa varian karena YouTube Music dan
        //    LRCLIB sering menulis nama yang berbeda ("Muhammad Tulus" vs
        //    "Tulus"), dan /api/get hanya cocok bila namanya persis sama.
        for (const artistName of artistVariants(cArtist)) {
            const exact = await lrclib.getLyrics({ trackName: cTitle, artistName, duration: durationSec }).catch(() => null);
            if (!exact || (REQUIRE_SYNCED && !lrclib.hasSynced(exact))) continue;
            const exactSynced = lrclib.hasSynced(exact);
            const exactQ = exactSynced ? syncedQuality(exact) : 0;
            const sc = scoreCandidate(exact, cTitle, cArtist, durationSec, true)
                + (exactSynced ? SYNCED_BONUS + QUALITY_WEIGHT * exactQ : 0);
            if (sc >= CONFIDENCE_MIN && (!best || sc > best.score)) best = { score: sc, rec: exact };
            // Berhenti hanya kalau rekaman yang didapat memang rapi. Rekaman
            // "frasa digabung" (kualitas rendah) tidak boleh menghentikan
            // pencarian versi yang lebih akurat.
            if (best && lrclib.hasSynced(best.rec) && syncedQuality(best.rec) >= 0.5) break;
        }

        // 2. Kalau hasil exact belum ber-timestamp, cari versi synced lebih
        //    dulu. Dulu lirik plain dari /api/get langsung dipakai sehingga
        //    lagu yang punya versi synced (mis. Slank — I Miss U But I Hate U)
        //    tetap tampil diam.
        const haveSynced = !!(best && lrclib.hasSynced(best.rec) && syncedQuality(best.rec) >= 0.5);
        if (!haveSynced) {
            const seen = new Set();
            const candidates = [];

            const push = (list) => {
                for (const rec of list) {
                    if (REQUIRE_SYNCED && !lrclib.hasSynced(rec)) continue;
                    const key = normText(rec.trackName) + '|' + normText(rec.artistName) + '|' + (rec.duration || 0);
                    if (seen.has(key)) continue;
                    seen.add(key);
                    candidates.push(rec);
                }
            };

            const deadline = Date.now() + SEARCH_BUDGET_MS;
            const overBudget = () => Date.now() > deadline;

            const variants = artistVariants(cArtist);
            for (const artistName of variants) {
                if (overBudget()) break;
                push(await lrclib.searchCandidates({ trackName: cTitle, artistName }));
                if (overBudget()) break;
                push(await lrclib.searchCandidates({ q: [cTitle, artistName].filter(Boolean).join(' ') }));
            }
            if (!overBudget()) push(await lrclib.searchCandidates({ q: [cTitle, cArtist].filter(Boolean).join(' ') }));
            if (!overBudget()) push(await lrclib.searchCandidates({ q: cTitle }));
            if (title && cleanT(title) !== cTitle && !overBudget()) push(await lrclib.searchCandidates({ q: cleanT(title) }));

            const picked = pickBest(candidates, cTitle, cArtist, durationSec);
            if (picked && picked.score >= CONFIDENCE_MIN) {
                const pickedQ = picked.isSynced ? syncedQuality(picked.rec) : 0;
                const bestQ = (best && lrclib.hasSynced(best.rec)) ? syncedQuality(best.rec) : -1;
                // Menang karena skor lebih tinggi, ATAU karena rekamannya jauh
                // lebih rapi (satu frasa per baris) daripada yang sudah ada.
                if (!best || picked.score > best.score + 0.05 || pickedQ > bestQ + 0.15) best = picked;
            }
        }
    }

    let lyricsData = { type: 'none', lines: [] };
    let estimated = false;

    if (best) {
        if (lrclib.hasSynced(best.rec)) {
            lyricsData = { type: 'synced', lines: parseSyncedLyrics(best.rec.syncedLyrics) };
        } else if (best.rec.plainLyrics && best.rec.plainLyrics.trim()) {
            const plain = parsePlainLyrics(best.rec.plainLyrics);
            const guessed = ESTIMATE_PLAIN ? estimatePlainTiming(plain, durationSec) : [];
            if (guessed.length) {
                // Waktu hasil tebakan tetap "synced" supaya engine karaoke
                // berjalan, tetapi ditandai estimated agar UI memberi info.
                lyricsData = { type: 'synced', lines: guessed, estimated: true };
                estimated = true;
            } else {
                lyricsData = { type: 'plain', lines: plain };
            }
        }
        if (!lyricsData.lines.length) lyricsData = { type: 'none', lines: [] };
    }

    if (lyricsData.lines.length > 0) {
        try {
            const transPromise = translateLines(lyricsData.lines);
            const timeoutPromise = new Promise(resolve => setTimeout(() => resolve(lyricsData.lines), 3500));
            lyricsData.lines = await Promise.race([transPromise, timeoutPromise]);
        } catch (e) {}
    }

    return {
        videoId,
        title: title || cTitle,
        artist: artist || cArtist,
        album,
        // Durasi rekaman LRC yang dipakai. Klien membandingkannya dengan
        // durasi audio asli; selisih besar = versi lagu berbeda -> ambil ulang.
        recordDuration: best && best.rec ? (parseFloat(best.rec.duration) || 0) : 0,
        recordId: best && best.rec ? best.rec.id : null,
        lyrics: lyricsData,
    };
}

const handler = async (req, res) => {
    if (req.method === 'OPTIONS') { res.status(200).end(); return; }
    const videoId = (req.query.id || req.body?.id || '').trim();
    const title = (req.query.title || req.body?.title || '').trim();
    const artist = (req.query.artist || req.body?.artist || '').trim();
    const duration = (req.query.duration || req.body?.duration || '').toString().trim();

    if (!videoId) { res.status(400).json({ status: false, message: 'Parameter id wajib diisi' }); return; }

    try {
        const result = await getLyrics1(videoId, title, artist, duration);
        res.status(200).json({ status: true, source: 'lrclib', result });
    } catch (e) {
        res.status(500).json({ status: false, message: e.message });
    }
};

handler.getLyrics1 = getLyrics1;
// Diekspor untuk pengujian unit (tanpa jaringan).
handler.parseSyncedLyrics = parseSyncedLyrics;
handler.estimatePlainTiming = estimatePlainTiming;
handler.syllableWeight = syllableWeight;
handler.pickBest = pickBest;
handler.syncedQuality = syncedQuality;
handler.scoreCandidate = scoreCandidate;
handler.cleanT = cleanT;
handler.cleanA = cleanA;
handler.artistVariants = artistVariants;
handler.artistSimilarity = artistSimilarity;
module.exports = handler;
