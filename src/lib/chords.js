// Kunci gitar (chord) untuk layar lirik.
// Semua nama nada memakai tanda kres (#) agar transposisi tetap konsisten.
// Diagram dihitung dari bentuk "barre" yang bisa dipindah (E-shape/A-shape)
// plus bentuk open string yang paling dikenal gitaris pemula.

export const CHORD_ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const CHORD_QUALITIES = [
  { id: '', label: 'Mayor' },
  { id: 'm', label: 'Minor' },
  { id: '7', label: '7' },
  { id: 'm7', label: 'm7' },
  { id: 'maj7', label: 'maj7' },
  { id: 'sus4', label: 'sus4' },
  { id: 'sus2', label: 'sus2' },
];

const QUALITY_IDS = new Set(CHORD_QUALITIES.map((item) => item.id));
const SEMITONES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// Akor bisa ditulis dengan nada bas miring: C/G, D/F#, E/G#. Nada bas
// memengaruhi bunyi (dan diagram), jadi disimpan terpisah (_bass).
const SLASH = /\/([A-G][#b]?)$/;

export function parseChord(value) {
  const text = String(value ?? '').trim();
  const slash = text.match(SLASH);
  const head = slash ? text.slice(0, slash.index) : text;
  const match = head.match(/^([A-G])([#b]?)(maj7|sus4|sus2|m7|m|7|maj|min|dim|aug|add9)?$/);
  if (!match) return null;
  const spelling = match[1] + (match[2] || '');
  const natural = SEMITONES[match[1]];
  const semitone = match[2] === '#' ? (natural + 1) % 12 : match[2] === 'b' ? (natural + 11) % 12 : natural;
  const raw = match[3] || '';
  // "maj" saja = mayor biasa; "min" = minor. Notasi lain harus dikenal diagram.
  const quality = raw === 'maj' ? '' : raw === 'min' ? 'm' : raw;
  if (!QUALITY_IDS.has(quality)) return null;
  const bassSemitone = slash ? SEMITONES[slash[1][0]] + (slash[1][1] === '#' ? 1 : slash[1][1] === 'b' ? 11 : 0) : 0;
  return { root: CHORD_ROOTS[semitone], spelling, quality, semitone, bass: slash ? slash[1] : '', bassSemitone: slash ? ((bassSemitone % 12) + 12) % 12 : -1 };
}

                                                                       
export function transposeChord(value, semitones) {
  const parsed = parseChord(value);
  if (!parsed) return '';
  const step = Number.isFinite(Number(semitones)) ? Math.round(Number(semitones)) : 0;
  return CHORD_ROOTS[((parsed.semitone + step) % 12 + 12) % 12] + parsed.quality
    + (parsed.bass ? `/${CHORD_ROOTS[((parsed.bassSemitone + step) % 12 + 12) % 12]}` : '');
}

                                                                              
export function chordLabel(value) {
  const parsed = parseChord(value);
  return parsed ? parsed.spelling + parsed.quality + (parsed.bass ? `/${parsed.bass}` : '') : '';
}

export function transposeChordMap(map, semitones) {
  const step = Number.isFinite(Number(semitones)) ? Math.round(Number(semitones)) : 0;
  const out = {};
  for (const [index, value] of Object.entries(map || {})) {
    // Beberapa kunci dalam satu baris ("C G Am F") ditranspos satu per satu;
    // ejaan asli dipertahankan saat transpos 0 (Bb tidak dipaksa jadi A#).
    const chords = String(value || '').split(/\s+/).filter(Boolean)
      .map((chord) => (step ? transposeChord(chord, step) : chordLabel(chord)))
      .filter(Boolean);
    if (chords.length) out[index] = chords.join(' ');
  }
  return out;
}

// Nama mol untuk nada dasar bertanda mol (Bb → IV adalah Eb, bukan D#).
const FLAT_ROOTS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const MAYOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];

   
                                                                           
                                                                                 
   
export function suggestProgression(root = 'C', count = 4) {
  const parsedRoot = parseChord(root);
  const base = parsedRoot ? parsedRoot.semitone : 0;
  const minor = parsedRoot?.quality === 'm';
  const names = parsedRoot?.spelling.includes('b') ? FLAT_ROOTS : CHORD_ROOTS;
  const at = (degree) => {
    const semitone = (base + (minor ? MINOR_STEPS : MAYOR_STEPS)[degree]) % 12;
    return semitone === base && parsedRoot ? parsedRoot.spelling : names[semitone];
  };
  const progression = minor
    ? [[0, 'm'], [5, 'm'], [2, ''], [6, '']].map(([degree, quality]) => at(degree) + quality)
    : [[0, ''], [4, ''], [5, 'm'], [3, '']].map(([degree, quality]) => at(degree) + quality);
  const total = Math.max(1, Number(count) || progression.length);
  return Array.from({ length: total }, (_, index) => progression[index % progression.length]);
}

                                                                         
export function suggestChordMap(root, lineCount) {
  const chords = suggestProgression(root, Math.max(1, Math.ceil(lineCount / 2)));
  const map = {};
  for (let index = 0; index < lineCount; index += 1) map[index] = chords[Math.floor(index / 2) % chords.length];
  return map;
}

// Bentuk open string yang paling dikenal (senar 6 → senar 1, null = tidak dibunyikan).
const OPEN_SHAPES = {
  C: [null, 3, 2, 0, 1, 0],
  'C7': [null, 3, 2, 3, 1, 0],
  D: [null, null, 0, 2, 3, 2],
  Dm: [null, null, 0, 2, 3, 1],
  'D7': [null, null, 0, 2, 1, 2],
  Dm7: [null, null, 0, 2, 1, 1],
  Dmaj7: [null, null, 0, 2, 2, 2],
  Dsus4: [null, null, 0, 2, 3, 3],
  Dsus2: [null, null, 0, 2, 3, 0],
  E: [0, 2, 2, 1, 0, 0],
  Em: [0, 2, 2, 0, 0, 0],
  'E7': [0, 2, 0, 1, 0, 0],
  Em7: [0, 2, 0, 0, 0, 0],
  Emaj7: [0, 2, 1, 1, 0, 0],
  Esus4: [0, 2, 2, 2, 0, 0],
  Esus2: [0, 2, 4, 4, 0, 0],
  F: [1, 3, 3, 2, 1, 1],
  Fm: [1, 3, 3, 1, 1, 1],
  'F7': [1, 3, 1, 2, 1, 1],
  Fm7: [1, 3, 1, 1, 1, 1],
  Fmaj7: [null, null, 3, 2, 1, 0],
  Fsus4: [1, 3, 3, 3, 1, 1],
  G: [3, 2, 0, 0, 0, 3],
  'G7': [3, 2, 0, 0, 0, 1],
  Gmaj7: [3, 2, 0, 0, 0, 2],
  Gsus4: [3, 3, 0, 0, 1, 3],
  A: [null, 0, 2, 2, 2, 0],
  Am: [null, 0, 2, 2, 1, 0],
  'A7': [null, 0, 2, 0, 2, 0],
  Am7: [null, 0, 2, 0, 1, 0],
  Amaj7: [null, 0, 2, 1, 2, 0],
  Asus4: [null, 0, 2, 2, 3, 0],
  Asus2: [null, 0, 2, 2, 0, 0],
  Cmaj7: [null, 3, 2, 0, 0, 0],
  Cm7: [null, 3, 5, 3, 4, 3],
  Gm7: [3, 5, 3, 3, 3, 3],
  B7: [null, 2, 1, 2, 0, 2],
  Bm7: [null, 2, 4, 2, 3, 2],
  Bbmaj7: [null, 1, 3, 2, 3, 1],
  Am6: [null, 0, 2, 2, 1, 2],
};

// Bentuk yang bisa dipindah: nilai relatif terhadap posisi nada dasar.
const E_SHAPES = {
  '': [0, 2, 2, 1, 0, 0],
  m: [0, 2, 2, 0, 0, 0],
  '7': [0, 2, 0, 1, 0, 0],
  m7: [0, 2, 0, 0, 0, 0],
  maj7: [0, 2, 1, 1, 0, 0],
  sus4: [0, 2, 2, 2, 0, 0],
  sus2: [0, 2, 4, 4, 0, 0],
};
const A_SHAPES = {
  '': [null, 0, 2, 2, 2, 0],
  m: [null, 0, 2, 2, 1, 0],
  '7': [null, 0, 2, 0, 2, 0],
  m7: [null, 0, 2, 0, 1, 0],
  maj7: [null, 0, 2, 1, 2, 0],
  sus4: [null, 0, 2, 2, 3, 0],
  sus2: [null, 0, 2, 2, 0, 0],
};

function shapeFrom(template, offset) {
  return template.map((fret) => (fret === null ? null : fret + offset));
}

   
                                                        
                                                          
   
export function chordShape(value) {
  const parsed = parseChord(value);
  if (!parsed) return null;
  const key = parsed.root + parsed.quality;
  const open = OPEN_SHAPES[key];
  if (open) return { frets: open.slice(), baseFret: 1, open: true };
  const eFret = (parsed.semitone - SEMITONES.E + 12) % 12;
  const aFret = (parsed.semitone - SEMITONES.A + 12) % 12;
  // Bentuk E-shape lebih mudah dijangkau di fret rendah; kalau tidak, pakai
  // A-shape dengan posisi barre yang lebih pendek.
  const useE = eFret !== 0 && (eFret <= 4 || aFret > 7);
  const frets = shapeFrom(useE ? E_SHAPES[parsed.quality] : A_SHAPES[parsed.quality], useE ? eFret : aFret);
  const positive = frets.filter((fret) => fret !== null && fret > 0);
  const lowest = positive.length ? Math.min(...positive) : 1;
  const highest = positive.length ? Math.max(...positive) : 1;
  return { frets, baseFret: lowest > 4 ? lowest : 1, highest, open: false };
}

export const CHORD_PRESETS = ['C', 'G', 'D', 'A', 'E', 'F', 'Am', 'Em', 'Dm', 'Bm', 'G7', 'C7'];
