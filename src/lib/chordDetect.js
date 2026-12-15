// Deteksi kunci gitar otomatis dari AUDIO lagu yang sedang diputar.
//
// Cara kerja (semuanya di perangkat, tanpa API kunci gitar & tanpa AI):
//   audio lagu → decodeAudioData → FFT per frame → chroma 12 nada →
//   cocokkan template akor (mayor/minor/7/m7) → ratakan per baris lirik.
//
// Ini perkiraan dari isi audio (bukan partitur resmi), jadi UI menyebutnya
// "otomatis · perkiraan" dan pengguna tetap bisa mengubah manual.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const TEMPLATES = [
  ['', [0, 4, 7]],
  ['m', [0, 3, 7]],
  ['7', [0, 4, 7, 10]],
  ['m7', [0, 3, 7, 10]],
  ['maj7', [0, 4, 7, 11]],
];

                                                                                 
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wRe = Math.cos(angle), wIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let curRe = 1, curIm = 0;
      for (let k = 0; k < len / 2; k += 1) {
        const a = i + k, b = i + k + len / 2;
        const vRe = re[b] * curRe - im[b] * curIm;
        const vIm = re[b] * curIm + im[b] * curRe;
        re[b] = re[a] - vRe; im[b] = im[a] - vIm;
        re[a] += vRe; im[a] += vIm;
        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nextRe;
      }
    }
  }
}

   
                                                      
                                                                            
                                                   
   
export function chromaFromSpectrum(magnitudes, sampleRate, fftSize, { minHz = 55, maxHz = 2000 } = {}) {
  const chroma = new Array(12).fill(0);
  const binHz = sampleRate / fftSize;
  const lowest = Math.max(1, Math.floor(minHz / binHz));
  const highest = Math.min(magnitudes.length - 1, Math.ceil(maxHz / binHz));
  for (let bin = lowest; bin <= highest; bin += 1) {
    const mag = magnitudes[bin];
    if (!(mag > 0)) continue;
    const hz = bin * binHz;
    const midi = 69 + 12 * Math.log2(hz / 440);
    const pc = ((Math.round(midi) % 12) + 12) % 12;
    chroma[pc] += Math.sqrt(mag);
  }
  return normalizeChroma(chroma);
}

export function normalizeChroma(chroma) {
  const max = Math.max(...chroma);
  if (!(max > 0)) return chroma.slice();
  const out = chroma.map((value) => value / max);
  const mean = out.reduce((sum, value) => sum + value, 0) / out.length;
  return out.map((value) => Math.max(0, value - mean * .82));
}

                                                              
export function scoreTemplate(chroma, root, intervals, bass = -1) {
  const inside = intervals.map((interval) => chroma[(root + interval) % 12]);
  const outside = [];
  for (let pc = 0; pc < 12; pc += 1) if (!intervals.includes(((pc - root) % 12 + 12) % 12)) outside.push(chroma[pc]);
  const insideMean = inside.reduce((sum, value) => sum + value, 0) / inside.length;
  const outsideMean = outside.length ? outside.reduce((sum, value) => sum + value, 0) / outside.length : 0;
  let score = insideMean - outsideMean * .62;
  // Akar akor hampir selalu berbunyi paling kuat: dipakai memecah seri
  // (mis. satu nada A bisa cocok dengan D/A, tapi akarnya A).
  score += .16 * chroma[root];
  if (bass === root) score += .13 * chroma[root];
  else if (bass >= 0) score -= .05 * chroma[bass];
  return score;
}

   
                                               
                                                            
   
export function classifyChroma(chroma, { bass = -1, flat = false } = {}) {
  const names = flat ? FLAT : NOTE_NAMES;
  let best = { chord: '', score: -Infinity, root: 0 };
  for (let root = 0; root < 12; root += 1) {
    for (const [quality, intervals] of TEMPLATES) {
      // "7"/"maj7" hanya dipakai bila benar-benar lebih kuat, supaya hasil
      // tetap mudah dimainkan pemula.
      const penalty = quality === '7' || quality === 'maj7' || quality === 'm7' ? .07 : 0;
      const score = scoreTemplate(chroma, root, intervals, bass) - penalty;
      if (score > best.score) best = { chord: names[root] + quality, score, root };
    }
  }
  return best;
}

                                                                    
export function frameChromas(samples, sampleRate, { fftSize = 4096, hopSeconds = .18, onProgress } = {}) {
  const hop = Math.max(256, Math.round(hopSeconds * sampleRate));
  const window = new Float64Array(fftSize);
  for (let index = 0; index < fftSize; index += 1) window[index] = .5 - .5 * Math.cos((2 * Math.PI * index) / (fftSize - 1));
  const re = new Float64Array(fftSize), im = new Float64Array(fftSize);
  const frames = [];
  const total = Math.max(1, Math.floor((samples.length - fftSize) / hop));
  for (let frame = 0; frame * hop + fftSize <= samples.length; frame += 1) {
    const start = frame * hop;
    // Energi total dipakai untuk melewati bagian hening.
    let energy = 0;
    for (let index = 0; index < fftSize; index += 1) {
      const value = samples[start + index];
      energy += value * value;
      re[index] = value * window[index];
      im[index] = 0;
    }
    const time = start / sampleRate;
    if (energy < 1e-6) { frames.push({ time, chroma: new Array(12).fill(0), rms: 0 }); continue; }
    fft(re, im);
    const magnitudes = new Float64Array(fftSize / 2);
    for (let bin = 0; bin < fftSize / 2; bin += 1) magnitudes[bin] = Math.hypot(re[bin], im[bin]);
    const bassChroma = chromaFromSpectrum(magnitudes, sampleRate, fftSize, { minHz: 40, maxHz: 155 });
    let bass = -1, bassPeak = 0;
    for (let pc = 0; pc < 12; pc += 1) if (bassChroma[pc] > bassPeak) { bassPeak = bassChroma[pc]; bass = pc; }
    frames.push({ time, chroma: chromaFromSpectrum(magnitudes, sampleRate, fftSize), bass: bassPeak > .15 ? bass : -1, rms: Math.sqrt(energy / fftSize) });
    if (onProgress && frame % 40 === 0) onProgress(Math.min(.99, frame / total));
  }
  return frames;
}

   
                                                                       
                                                     
   
export function segmentChords(frames, { minSegment = .45, flat = false } = {}) {
  const segments = [];
  let current = null;
  for (const frame of frames) {
    if (!frame || frame.rms <= 0) {
      // Bagian hening menutup segmen berjalan.
      if (current && segmentEnd(current) - current.start >= minSegment) segments.push(finish(current));
      current = null;
      continue;
    }
    const best = classifyChroma(frame.chroma, { bass: Number.isInteger(frame.bass) ? frame.bass : -1, flat });
    if (!current) { current = { start: frame.time, end: frame.time, scores: new Map() }; }
    current.end = frame.time;
    current.scores.set(best.chord, (current.scores.get(best.chord) || 0) + Math.max(.05, best.score));
    if (current.end - current.start >= 1.2) {
      const merged = finish(current);
      const previous = segments.at(-1);
      if (previous && previous.chord === merged.chord) previous.end = merged.end;
      else segments.push(merged);
      current = { start: merged.end, end: merged.end, scores: new Map() };
    }
  }
  if (current && current.end > current.start) {
    const merged = finish(current);
    const previous = segments.at(-1);
    if (previous && previous.chord === merged.chord) previous.end = merged.end;
    else segments.push(merged);
  }
  // Segmen terlalu pendek digabung ke tetangganya (akor tidak berkedip).
  const stable = [];
  for (const segment of segments) {
    const previous = stable.at(-1);
    if (previous && (segment.end - segment.start < minSegment || previous.chord === segment.chord)) { previous.end = segment.end; continue; }
    stable.push({ ...segment });
  }
  return stable;
}

const segmentEnd = (segment) => segment.end;
function finish(segment) {
  let chord = '', best = -Infinity;
  for (const [name, score] of segment.scores) if (score > best) { best = score; chord = name; }
  return { start: segment.start, end: segment.end, chord };
}
   
                                                      
                                                                         
                                                                 
   
export function assignChordsToLines(segments, lines, duration) {
  const out = {};
  if (!Array.isArray(segments) || !segments.length || !Array.isArray(lines) || !lines.length) return out;
  const timed = lines.some((line) => line && line.time != null && Number.isFinite(Number(line.time)));
  const total = Number(duration) > 0 ? Number(duration) : Math.max(1, segments.at(-1)?.end || 1);
  const usable = lines.map((line, index) => ({ line, index })).filter(({ line }) => String(line?.text || '').trim());
  if (!usable.length) return out;
  const startOf = (index) => {
    const line = lines[index];
    if (timed && line?.time != null && Number.isFinite(Number(line.time))) return Number(line.time);
    if (timed) return -1;
    return (usable.findIndex((entry) => entry.index === index) / usable.length) * total;
  };
  const endOf = (index) => {
    if (timed) {
      for (let next = index + 1; next < lines.length; next += 1) {
        const time = Number(lines[next]?.time);
        if (Number.isFinite(time) && time > startOf(index)) return time;
      }
      return total;
    }
    const place = usable.findIndex((entry) => entry.index === index);
    const next = usable[place + 1];
    return next ? (place + 1) / usable.length * total : total;
  };
  const scoreChords = (from, to) => {
    const weights = new Map();
    for (const segment of segments) {
      const overlap = Math.min(segment.end, to) - Math.max(segment.start, from);
      if (overlap > 0.05) weights.set(segment.chord, (weights.get(segment.chord) || 0) + overlap);
    }
    let chord = '', best = 0;
    for (const [name, weight] of weights) if (weight > best) { best = weight; chord = name; }
    return chord;
  };
  for (const { index } of usable) {
    const from = startOf(index);
    const to = endOf(index);
    if (!(to > from)) continue;
    const chord = scoreChords(from, to);
    if (chord) out[index] = chord;
  }
  // Tampilkan akor hanya saat berubah supaya baris lirik tetap bersih.
  const keys = Object.keys(out).map(Number).sort((a, b) => a - b);
  for (let i = 1; i < keys.length; i += 1) if (out[keys[i]] === out[keys[i - 1]]) delete out[keys[i]];
  return out;
}

const QUALITY = /(maj7|m7|add9|sus4|sus2|dim|aug|7|m)?$/;

function rootOf(segment) {
  const match = String(segment?.chord || '').match(/^([A-G][#b]?)/);
  return match ? NOTE_NAMES.indexOf(match[1]) : -1;
}

                                                               
export function rootWeights(segments) {
  const weights = new Array(12).fill(0);
  for (const segment of segments || []) {
    const match = String(segment.chord || '').match(/^([A-G][#b]?)/);
    if (!match) continue;
    const index = NOTE_NAMES.indexOf(match[1]);
    if (index >= 0) weights[index] += Math.max(.1, (segment.end - segment.start)) * (segment.chord.endsWith('m') ? 1.05 : 1);
  }
  return weights;
}

const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];
const MAJOR_TRIADS = [0, 2, 4, 5, 7, 9, 11];   // derajat diatonis mayor
const MINOR_TRIADS = [0, 3, 5, 7, 8, 10];      // derajat diatonis minor alami

   
                                                                         
                                                                    
   
export function detectKey(segments) {
  const weights = rootWeights(segments);
  if (!segments?.length) return { tonic: 0, minor: false, score: 0 };
  let best = { tonic: 0, minor: false, score: -Infinity };
  for (let tonic = 0; tonic < 12; tonic += 1) {
    for (const minor of [false, true]) {
      const scale = new Set((minor ? MINOR_STEPS : MAJOR_STEPS).map((step) => (tonic + step) % 12));
      const triads = minor ? MINOR_TRIADS : MAJOR_TRIADS;
      let score = 0;
      for (let pc = 0; pc < 12; pc += 1) {
        if (!weights[pc]) continue;
        const relative = ((pc - tonic) % 12 + 12) % 12;
        score += weights[pc] * (scale.has(pc) ? (triads.includes(relative) ? 1 : .7) : .12);
      }
      // Tonik yang benar-benar muncul lebih meyakinkan.
      score += weights[tonic] * .6;
      // Progresi lagu hampir selalu dibuka (dan ditutup) di akor tonik.
      const first = rootOf(segments[0]);
      const last = rootOf(segments.at(-1));
      if (first === tonic) score += weights[tonic] * .5;
      if (last === tonic) score += weights[tonic] * .35;
      // Mayor relatif lebih sering dipakai menulis progresi (mis. Bb–Eb–F–Gm
      // adalah Bb mayor, bukan G minor), jadi minor butuh bukti lebih kuat.
      if (minor) score *= .94;
      if (score > best.score) best = { tonic, minor, score };
    }
  }
  return best;
}

export function dominantRoot(segments) {
  const weights = rootWeights(segments);
  let best = 0;
  for (let pc = 1; pc < 12; pc += 1) if (weights[pc] > weights[best]) best = pc;
  return best;
}

                                                         
// Kunci yang lazim ditulis dengan mol: F, Bb, Eb, Ab, Db, Gb (mayor) dan
// Dm, Gm, Cm, Fm, Bbm, Ebm (minor).
const FLAT_MAJOR = new Set([5, 10, 3, 8, 1, 6]);
const FLAT_MINOR = new Set([2, 7, 0, 5, 10, 3]);
export function preferFlatSpelling(segments) {
  const key = detectKey(segments);
  return (key.minor ? FLAT_MINOR : FLAT_MAJOR).has(key.tonic);
}

export function respellChords(chords, flat) {
  if (!flat) return chords;
  const out = {};
  for (const [line, value] of Object.entries(chords || {})) {
    out[line] = String(value).split(/\s+/).filter(Boolean).map((chord) => {
      const match = chord.match(/^([A-G][#b]?)(.*)$/);
      if (!match) return chord;
      const index = NOTE_NAMES.indexOf(match[1]);
      return index >= 0 ? FLAT[index] + match[2] : chord;
    }).join(' ');
  }
  return out;
}

                                                                      
function downmix(buffer) {
  const channels = Math.max(1, buffer.numberOfChannels || 1);
  const data = buffer.getChannelData ? buffer.getChannelData(0) : buffer;
  if (channels === 1) return data;
  const mixed = new Float32Array(data.length);
  for (let channel = 0; channel < channels; channel += 1) {
    const source = buffer.getChannelData(channel);
    for (let index = 0; index < mixed.length; index += 1) mixed[index] += source[index] / channels;
  }
  return mixed;
}

                                                                           
export function detectChordsFromBuffer(buffer, { lines = [], duration, onProgress } = {}) {
  const samples = downmix(buffer);
  const sampleRate = Number(buffer.sampleRate) || 44100;
  const frames = frameChromas(samples, sampleRate, { onProgress });
  const segments = segmentChords(frames);
  const seconds = Number(duration) > 0 ? Number(duration) : buffer.duration || samples.length / sampleRate;
  const chords = assignChordsToLines(segments, lines, seconds);
  const flat = preferFlatSpelling(segments);
  return { segments, chords: respellChords(chords, flat), flat };
}

const DECODE_RATE = 22050;
let sharedContext = null;
function decodeContext() {
  const Ctor = typeof window !== 'undefined' ? (window.OfflineAudioContext || window.webkitOfflineAudioContext) : null;
  if (!Ctor) throw new Error('Peramban ini belum mendukung analisis audio.');
  if (!sharedContext) sharedContext = new Ctor(1, 1, DECODE_RATE);
  return sharedContext;
}

   
                                                                           
                                                                       
   
export async function detectChordsFromUrl(url, { signal, lines = [], duration, onProgress, flat = false } = {}) {
  if (typeof fetch !== 'function') throw new Error('Peramban ini belum mendukung analisis audio.');
  onProgress?.(.05);
  const response = await fetch(url, { credentials: 'same-origin', signal });
  if (!response.ok) throw new Error('Audio lagu belum bisa dibaca untuk deteksi kunci.');
  const bytes = await response.arrayBuffer();
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  onProgress?.(.35);
  const audioBuffer = await decodeContext().decodeAudioData(bytes);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  onProgress?.(.5);
  return detectChordsFromBuffer(audioBuffer, {
    lines, duration, flat,
    onProgress: (value) => onProgress?.(.5 + value * .5),
  });
}
