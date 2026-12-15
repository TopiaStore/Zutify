// Word cues supplied by the provider are authoritative. Line-only sources get
// a lightweight, explicitly estimated sweep; this never changes line timestamps.
export function lyricDuration(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : 0;
  const text = String(value ?? '').trim();
  if (!text) return 0;
  // The music search API writes m.ss as a string; numeric values are seconds.
  if (/^\d{1,3}\.\d{2}$/.test(text) && Number(text.split('.')[1]) < 60) {
    const [minutes, seconds] = text.split('.').map(Number);
    return minutes * 60 + seconds;
  }
  if (/^\d+(?:\.\d+)?$/.test(text)) return Math.max(0, Number(text));
  if (!/^\d+(?::\d{1,2}){1,2}(?:\.\d+)?$/.test(text)) return 0;
  return text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

function timestamp(value) {
  if (value == null || value === '') return NaN;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : NaN;
}

// Bobot suku kata untuk estimasi: durasi nyanyi mengikuti jumlah suku kata,
// bukan jumlah huruf. "me-ne-le-pon" = 4 suku kata, bukan 8 huruf.
function syllableWeight(word) {
  const core = String(word || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  if (!core) return 1;
  const groups = core.match(/[aeiou]+/g);
  if (!groups || !groups.length) return Math.max(1, Math.round(core.length / 3) || 1);
  return Math.max(1, groups.length);
}

function normalizeSpaces(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

// Normalisasi segmen dari dua format provider:
// - segments: [{ time, end, text }] (LyricsPlus, TTML, Kugou via util)
// - words: [{ t, text }] (LRCLIB enhanced LRC dari lyrics1.js — dulu diabaikan
//   frontend sehingga karaoke selalu memakai tebakan, sumber utama "tidak sesuai")
function normalizeSegments(line) {
  const rawSegments = Array.isArray(line?.segments) ? line.segments : null;
  const rawWords = Array.isArray(line?.words) ? line.words : null;
  const raw = rawSegments || rawWords;
  if (!raw || !raw.length) return [];
  return raw
    .filter((cue) => cue && String(cue.text || '').length)
    .map((cue) => ({
      text: String(cue.text),
      time: timestamp(cue.time ?? cue.t),
      end: timestamp(cue.end ?? cue.endTime),
    }))
    .filter((cue) => Number.isFinite(cue.time));
}

export function lyricCues(line, nextLine, duration = 0) {
  const text = String(line?.text || '');
  const start = timestamp(line?.time);
  const next = timestamp(nextLine?.time);
  const explicitEnd = timestamp(line?.endTime);
  const raw = normalizeSegments(line);
  // Format segments sudah membawa spasi ("Melo "), format words LRCLIB tidak
  // ("Melo"). Coba gabungan langsung dulu, lalu gabungan dengan spasi.
  const joinedDirect = normalizeSpaces(raw.map((cue) => cue.text).join(''));
  const joinedSpaced = normalizeSpaces(raw.map((cue) => cue.text).join(' '));
  const want = normalizeSpaces(text);
  const hasWords = raw.length > 0 && (joinedDirect === want || joinedSpaced === want)
    && raw.every((cue) => Number.isFinite(cue.time));
  const words = text.match(/\S+\s*/gu) || [];
  // Baris panjang (rapat, 10+ kata) butuh waktu lebih lama. Batas lama 8 dtk
  // membuat kata-kata berlari terlalu cepat pada baris panjang. Naikkan ke
  // 12 dtk, dan hormati jeda ke baris berikutnya bila memang jauh (instrumental).
  const naturalLength = Math.min(12, Math.max(1.6, words.length * .65));
  const end = Number.isFinite(explicitEnd) && explicitEnd > start ? explicitEnd
    : Number.isFinite(next) && next > start ? Math.min(next, start + naturalLength)
      : duration > start ? Math.min(duration, start + naturalLength) : start + naturalLength;

  if (hasWords) {
    // Some word-timed providers omit the spaces between tokens. Restore the
    // exact spacing from the displayed lyric instead of joining words together.
    // Use the next timestamp when an end is missing so adjacent words do not
    // both animate for the arbitrary fallback duration.
    if (raw.length === words.length && raw.every((cue, i) => cue.text.trim() === words[i].trim())) {
      return {
        estimated: false,
        cues: raw.map((cue, i) => {
          const nextStart = raw[i + 1]?.time;
          return { text: words[i], time: cue.time,
            end: Number.isFinite(cue.end) && cue.end > cue.time ? cue.end
              : Number.isFinite(nextStart) && nextStart > cue.time ? nextStart
                : Number.isFinite(explicitEnd) && explicitEnd > cue.time ? explicitEnd : cue.time + .55 };
        }),
      };
    }
    // BetterLyrics kerap mengirim sukukata, bukan kata utuh:
    // text "KAU ADA YANG MILIKI" bisa jadi segments ["KAU ","A","DA ","YA","NG ",...]
    // Kalau langsung dipakai, "YANG" tampil sebagai "YA NG" dan "MILIKI" jadi "MI LI KI"
    // saat terangkat (tiap sukukata lift terpisah). Gabungkan sukukata jadi kata utuh
    // dengan memetakan tiap karakter ke timing sukukatanya.
    const tryMergeToWords = () => {
      const S = raw.map((s) => String(s.text)).join('');
      // S harus merekonstruksi text persis (termasuk spasi). Jika tidak, coba normalisasi spasi.
      const exact = S === text;
      const normalized = normalizeSpaces(S) === want;
      if (!exact && !normalized) return null;
      // Jika exact, kita bisa pakai S langsung untuk pemetaan karakter
      // Jika hanya normalized, spasi ganda sudah diringkas — tetap coba dengan S, fallback ke pendekatan akumulasi
      const useExact = exact;
      // Bangun peta karakter -> timing
      const chars = [];
      const starts = [];
      const ends = [];
      for (let segIndex = 0; segIndex < raw.length; segIndex++) {
        const seg = raw[segIndex];
        const nextStart = raw[segIndex + 1]?.time;
        const fallbackEnd = Number.isFinite(nextStart) && nextStart > seg.time ? nextStart : seg.time + .55;
        const t = String(seg.text);
        for (let i = 0; i < t.length; i++) {
          chars.push(t[i]);
          starts.push(seg.time);
          ends.push(Number.isFinite(seg.end) && seg.end > seg.time ? seg.end : fallbackEnd);
        }
      }
      // Jika S !== text tapi normalized sama, panjang chars mungkin beda dengan text length
      // Gunakan pendekatan akumulasi sederhana sebagai fallback
      if (!useExact || chars.length !== text.length) {
        // Fallback akumulasi: konsumsi raw sampai membentuk tiap kata
        const merged = [];
        let idx = 0;
        let ok = true;
        for (const w of words) {
          let acc = '';
          let sTime = null;
          let eTime = null;
          const target = String(w);
          while (idx < raw.length) {
            const seg = raw[idx];
            if (sTime === null) sTime = seg.time;
            const nextStart = raw[idx + 1]?.time;
            eTime = Number.isFinite(seg.end) && seg.end > seg.time ? seg.end
              : Number.isFinite(nextStart) && nextStart > seg.time ? nextStart : seg.time + 0.55;
            acc += String(seg.text);
            idx++;
            if (acc === target || normalizeSpaces(acc) === normalizeSpaces(target)) break;
            if (acc.length > target.length + 8) break;
          }
          if (acc !== target && normalizeSpaces(acc) !== normalizeSpaces(target)) { ok = false; break; }
          merged.push({ text: target, time: sTime, end: eTime });
        }
        if (ok && idx === raw.length && merged.length === words.length) return merged;
        return null;
      }
      // Exact path: S === text, jadi tiap posisi karakter di text punya timing langsung
      let pos = 0;
      const merged = [];
      for (const w of words) {
        const startIdx = pos;
        const endIdx = pos + w.length - 1;
        const sTime = starts[startIdx];
        let eTime = ends[endIdx];
        // Jika kata diakhiri spasi, akhir kata adalah spasi itu; jika tidak, pakai end segment terakhir
        // Untuk kata terakhir tanpa spasi, eTime sudah benar; untuk kata dengan spasi, eTime adalah akhir spasi
        // Lebih akurat: pakai waktu mulai kata berikutnya sebagai akhir jika ada
        merged.push({ text: w, time: sTime, end: eTime });
        pos += w.length;
      }
      if (merged.length === words.length && pos === chars.length) return merged;
      return null;
    };
    const mergedWords = tryMergeToWords();
    if (mergedWords) {
      return {
        estimated: false,
        cues: mergedWords.map((cue, i) => {
          const nextStart = mergedWords[i + 1]?.time;
          return { text: cue.text, time: cue.time, end: Number.isFinite(cue.end) && cue.end > cue.time ? cue.end : Number.isFinite(nextStart) && nextStart > cue.time ? nextStart : cue.time + 0.55 };
        }),
      };
    }
    return {
      estimated: false,
      cues: raw.map((cue, index) => {
        const time = cue.time;
        const cueEnd = cue.end;
        const nextStart = raw[index + 1]?.time;
        return { text: cue.text, time, end: Number.isFinite(cueEnd) && cueEnd > time ? cueEnd
          : Number.isFinite(nextStart) && nextStart > time ? nextStart
            : Number.isFinite(explicitEnd) && explicitEnd > time ? explicitEnd : time + .55 };
      }),
    };
  }
  if (!Number.isFinite(start) || !words.length) return { estimated: true, cues: [] };
  // Bobot per kata memakai suku kata (lebih akurat untuk Bahasa Indonesia)
  // dengan fallback panjang huruf untuk bahasa lain.
  const weights = words.map((word) => Math.max(1, syllableWeight(word.trim())));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let offset = 0;
  const cues = words.map((word, index) => {
    const time = start + (end - start) * offset / total;
    offset += weights[index];
    return { text: word, time, end: start + (end - start) * offset / total };
  });
  return { estimated: true, cues };
}

export function lyricCueFill(cue, time) {
  if (!cue || !Number.isFinite(time) || !Number.isFinite(cue.time) || !(cue.end > cue.time)) return 0;
  return Math.max(0, Math.min(100, (time - cue.time) / (cue.end - cue.time) * 100));
}
