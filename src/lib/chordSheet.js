// Parser chord sheet untuk editor kunci gitar di layar lirik.
// Dua gaya yang didukung:
//   1. baris kunci di atas baris lirik (chord sheet biasa)
//   2. kunci di dalam kurung siku: "Ku [C]ingin [G]kamu"
import { parseChord } from './chords.js';

// Satu token = satu akor, termasuk nada bas miring (E/G#, D/F#).
const CHORD_ATOM = '[A-G](?:#|b)?(?:maj7|sus4|sus2|m7|m|7)?(?:\\/[A-G](?:#|b)?)?';
const CHORD_TOKEN = new RegExp(CHORD_ATOM, 'g');
// Baris dianggap baris kunci bila SELURUH isinya hanya nama kunci + pemisah.
// (Huruf kecil di "maj7/m7/sus4" tidak boleh membuatnya dianggap lirik.)
// Pemisah yang lazim di chord sheet: spasi, titik, strip, "|", "-", dan
// penanda pengulangan seperti "2x" (diabaikan, bukan bagian nama akor).
const SEP = '[\\s|,;+:\\-.~]*';
const CHORD_LINE = new RegExp(`^${SEP}${CHORD_ATOM}(?:${SEP}${CHORD_ATOM})*${SEP}$`);
// Penanda pengulangan ("C 4x", "Am (2x)") bukan bagian nama akor, tapi juga
// bukan lirik: baris seperti itu hanya mengulang akor, jadi tidak diberi akor.
const REPEAT_LINE = /^\s*[A-G](?:#|b)?(?:maj7|sus4|sus2|m7|m|7)?(?:\s*[/|,-]\s*[A-G](?:#|b)?(?:maj7|sus4|sus2|m7|m|7)?)*\s*\(?\d+\s*x\)?\s*$/i;
const INLINE_CHORD = /\[([A-G](?:#|b)?(?:maj7|sus4|sus2|m7|m|7|maj|min|dim|aug|add\d{1,2}|\d{1,2}|no\d)?(?:\/[A-G](?:#|b)?)?)\]/g;
const cleanChord = (value) => {
  const text = String(value || '').trim().replace(/\s+/g, '');
  const parsed = parseChord(text);
  if (!parsed) return '';
  // Simpan ejaan asli pengguna (Bb tetap Bb); diagram memakai nada yang sama.
  return parsed.spelling + parsed.quality + (parsed.bass ? `/${parsed.bass}` : '');
};

   
                                                                             
                                                           
                                                         
                                                                
   
export function parseChordSheet(raw) {
  const result = [];
  let pending = '';
  let pendingSource = '';
  for (const original of String(raw || '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = original.trimEnd();
    if (!line.trim()) continue;
    const withoutRepeat = line.replace(/\(?\b\d+x\b\)?/gi, ' ').replace(/\s+/g, ' ').trim();
    if (REPEAT_LINE.test(line)) { result.push({ text: line.trim(), chords: '' }); pending = ''; pendingSource = ''; continue; }
    const chordOnly = Boolean(withoutRepeat) && CHORD_LINE.test(withoutRepeat);
    if (chordOnly) {
      // Baris kunci menempel ke baris lirik berikutnya. Kalau tidak ada lirik
      // setelahnya (mis. intro di akhir), teksnya tetap disimpan agar tidak hilang.
      if (pending && pendingSource) result.push({ text: pendingSource, chords: '', expect: pendingSource });
      pending = [...withoutRepeat.matchAll(CHORD_TOKEN)].map((match) => cleanChord(match[0])).filter(Boolean).join(' ');
      pendingSource = pending ? line.trim() : '';
      continue;
    }
    if (/\[[A-G]/.test(line)) {
      const chords = [];
      const text = line.replace(INLINE_CHORD, (_, chord) => { const value = cleanChord(chord); if (value) chords.push(value); return ''; });
      if (chords.length) {
        result.push({ text: text.replace(/\s+/g, ' ').trim(), chords: chords.join(' ') });
        pending = '';
        continue;
      }
    }
    const text = line.trim();
    result.push({ text, chords: pending, expect: text });
    pending = ''; pendingSource = '';
  }
  // Baris kunci tanpa lirik berikutnya (mis. "Intro: C F Fm" di akhir teks).
  if (pending) result.push({ text: pendingSource, chords: pending, expect: pendingSource });
  return { lines: result };
}

