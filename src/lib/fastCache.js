// Cache kecil di perangkat untuk mempercepat hal yang berulang:
//
// - Sumber audio /api/ytplay diingat sampai tiketnya hampir kedaluwarsa
//   (server sudah memberi `exp`, jadi tidak pernah memakai URL kedaluwarsa).
//   Ini yang membuat "putar musik lama" tidak lagi menunggu 18 detik lagi
//   untuk lagu yang sama.
// - Hasil lirik diingat per lagu; lirik tidak berubah, jadi cukup sekali.
// - Metadata lagu live (judul/artis/cover) diingat agar antrean dan favorit
//   tidak kehilangan info setelah halaman dimuat ulang.
//
// Semua bersifat best-effort: penyimpanan penuh/blokir hanya melewati cache.
import { appStorage } from './accountStorage.js';

const SOURCE_KEY = 'soft-sound-source-cache:v1';
const LYRICS_KEY = 'soft-sound-lyrics-cache:v1';
const TRACK_KEY = 'soft-sound-track-cache:v1';
const SOURCE_TTL_MS = 5 * 60 * 1000;      // tiket YT berlaku ±10 menit
const LYRICS_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TRACK_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SOURCES = 60;
const MAX_LYRICS = 40;
const MAX_TRACKS = 120;

function read(key, fallback) {
  try {
    const raw = appStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch { return fallback; }
}
function write(key, value) {
  try { appStorage.setItem(key, JSON.stringify(value)); } catch {                                         }
}
function prune(store, limit) {
  const entries = Object.entries(store);
  if (entries.length <= limit) return store;
  entries.sort((a, b) => (Number(b[1]?.at) || 0) - (Number(a[1]?.at) || 0));
  return Object.fromEntries(entries.slice(0, limit));
}
// Tiket audio membawa `exp` (detik). Jangan pernah menyajikan URL yang sebentar
// lagi kedaluwarsa: beri ruang 45 detik untuk menyiapkan pemutaran.
function ticketUsable(proxy) {
  try {
    const exp = new URL(proxy, 'https://app.invalid').searchParams.get('exp');
    if (exp === null) return true;
    const seconds = Number(exp);
    return Number.isFinite(seconds) && seconds * 1000 - Date.now() > 45000;
  } catch { return false; }
}

                                                                                  
export function cachedAudioSource(trackId) {
  const id = String(trackId || '');
  if (!id) return '';
  const store = read(SOURCE_KEY, {});
  const hit = store[id];
  if (!hit || !hit.proxy || Date.now() - (Number(hit.at) || 0) > SOURCE_TTL_MS || !ticketUsable(hit.proxy)) return '';
  return hit.proxy;
}

                                                                      
export function rememberAudioSource(trackId, proxy) {
  const id = String(trackId || '');
  if (!id || typeof proxy !== 'string' || !proxy.startsWith('/api/audio?')) return;
  if (!ticketUsable(proxy)) return;
  const store = read(SOURCE_KEY, {});
  store[id] = { proxy, at: Date.now() };
  write(SOURCE_KEY, prune(store, MAX_SOURCES));
}

                                                                                     
export function cachedLyrics(videoId) {
  const id = String(videoId || '');
  if (!id) return null;
  const store = read(LYRICS_KEY, {});
  const hit = store[id];
  if (!hit || !Array.isArray(hit.lines) || !hit.lines.length) return null;
  if (Date.now() - (Number(hit.at) || 0) > LYRICS_TTL_MS) return null;
  return { ...hit.data, loading: false, lines: hit.lines, error: '' };
}

export function rememberLyrics(videoId, data) {
  const id = String(videoId || '');
  if (!id || !data || !Array.isArray(data.lines) || !data.lines.length) return;
  const store = read(LYRICS_KEY, {});
  store[id] = { at: Date.now(), lines: data.lines, data: {
    type: data.type || '', estimated: Boolean(data.estimated), provider: data.provider || '',
  } };
  write(LYRICS_KEY, prune(store, MAX_LYRICS));
}

                                                                           
export function cachedTracks() {
  const store = read(TRACK_KEY, {});
  const out = {};
  for (const [id, entry] of Object.entries(store)) {
    if (!entry?.track || Date.now() - (Number(entry.at) || 0) > TRACK_TTL_MS) continue;
    out[id] = entry.track;
  }
  return out;
}

export function rememberTracks(tracks) {
  const values = Array.isArray(tracks) ? tracks : [tracks];
  if (!values.filter(Boolean).length) return;
  const store = read(TRACK_KEY, {});
  let changed = false;
  for (const track of values) {
    if (!track || typeof track.id !== 'string' || !track.id.startsWith('live:')) continue;
    const { audio, ...safe } = track; // URL audio bertiket tidak pernah dipersist
    if (!safe.videoId || !safe.title) continue;
    store[safe.id] = { at: Date.now(), track: safe };
    changed = true;
  }
  if (changed) write(TRACK_KEY, prune(store, MAX_TRACKS));
}

// --- Prefetch ringan -------------------------------------------------------
// Saat lagu hampir selesai (atau pengguna menekan "berikutnya"), sumber audio
// lagu berikutnya disiapkan lebih awal supaya tidak ada jeda "Menyiapkan
// audio…". Hanya satu permintaan berjalan, dan sumber yang sudah ada dilewati.
let prewarming = null;
export function prewarmAudioSource(track, { getSource } = {}) {
  const id = String(track?.id || '');
  if (!id || prewarming === id) return Promise.resolve('');
  if (prewarmAudioSource.last === id && Date.now() - (prewarmAudioSource.at || 0) < 60000) return Promise.resolve('');
  if (cachedAudioSource(id)) return Promise.resolve('');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve('');
  prewarming = id;
  return Promise.resolve()
    .then(() => (typeof getSource === 'function' ? getSource(track) : null))
    .catch(() => null)
    .then((source) => {
      prewarmAudioSource.last = id;
      prewarmAudioSource.at = Date.now();
      const proxy = source?.result?.stream?.proxy || source?.result?.download?.proxy || '';
      if (proxy) rememberAudioSource(id, proxy);
      return proxy;
    })
    .finally(() => { if (prewarming === id) prewarming = null; });
}
