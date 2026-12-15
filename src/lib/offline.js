import { accountDatabase } from './accountStorage.js';
import { rememberDownload, forgetDownload } from './downloadManifest.js';
// Offline audio lives in IndexedDB, independently of the PWA app-shell cache.
// All download counters, lists and byte totals use one atomic metadata snapshot.
import { getApi } from './api.js';
import { artworkUrl } from './cover.js';
import { lyricDuration } from './lyricTiming.js';

const DB_NAME = 'rikimusicfy-offline';
const DB_VERSION = 1;
const STORE = 'tracks';
let dbPromise = null;
let readyPromise = null;
const urlCache = new Map();
const metadataCache = new Map();
const idsCache = new Set();
const listeners = new Set();
let snapshot = { ids: [], items: [], count: 0, bytes: 0, ready: false, error: '' };

export function subscribeOffline(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function offlineSnapshot() { return snapshot; }
function emitOffline(status = {}) {
  const items = [...metadataCache.values()].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  snapshot = { ...snapshot, ...status, ids: [...idsCache], items, count: items.length,
    bytes: items.reduce((total, item) => total + (Number(item.size) || 0), 0) };
  listeners.forEach((fn) => { try { fn(); } catch {                                         } });
}
function metadata(record) {
  const { blob, artwork, ...item } = record;
  return { ...item, id: String(item.id) };
}
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('Perangkat ini tidak mendukung penyimpanan offline.')); return; }
    const request = indexedDB.open(accountDatabase(DB_NAME), DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); dbPromise = null; };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error || new Error('Penyimpanan offline tidak bisa dibuka.'));
    request.onblocked = () => reject(new Error('Tutup tab Zutify lain lalu coba lagi.'));
  }).catch((error) => { dbPromise = null; throw error; });
  return dbPromise;
}
function tx(db) { return db.transaction(STORE, 'readonly').objectStore(STORE); }
function wrap(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Penyimpanan offline tidak bisa dibaca.'));
  });
}
// Do not announce a saved/deleted track until the transaction really commits.
function write(db, operation) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(transaction.error || new Error('Perubahan unduhan belum tersimpan. Coba lagi.'));
    operation(transaction.objectStore(STORE));
  });
}
export function isOfflineSupported() { return typeof indexedDB !== 'undefined' && typeof Blob !== 'undefined'; }
export function offlineIds() { return new Set(idsCache); }
export function hasOffline(id) { return idsCache.has(String(id)); }
export function cachedOfflineUrl(id) { return urlCache.get(String(id)) || ''; }

export function initOffline({ retry = false } = {}) {
  if (readyPromise && !(retry && snapshot.error)) return readyPromise;
  if (retry) emitOffline({ ready: false, error: '' });
  readyPromise = (async () => {
    try {
      const db = await openDb();
      const records = await wrap(tx(db).getAll());
      metadataCache.clear(); idsCache.clear();
      records.forEach((record) => {
        if (!record?.id || !record.blob?.size) return;
        const item = metadata(record);
        metadataCache.set(item.id, item); idsCache.add(item.id);
      });
      emitOffline({ ready: true, error: '' });
    } catch {
      emitOffline({ ready: true, error: 'Penyimpanan offline tidak bisa dibaca. Izinkan penyimpanan browser lalu coba lagi.' });
    }
    return offlineIds();
  })();
  return readyPromise;
}
export async function getOfflineUrl(id) {
  const key = String(id);
  if (urlCache.has(key)) return urlCache.get(key);
  try {
    const db = await openDb();
    const record = await wrap(tx(db).get(key));
    if (!record?.blob) return '';
    const url = URL.createObjectURL(record.blob);
    urlCache.set(key, url);
    return url;
  } catch { return ''; }
}
export async function getOfflineArtwork(id) {
  const key = String(id), cacheKey = `${key}:art`;
  if (urlCache.has(cacheKey)) return urlCache.get(cacheKey);
  try {
    const db = await openDb();
    const record = await wrap(tx(db).get(key));
    if (!record?.artwork) return '';
    const url = URL.createObjectURL(record.artwork);
    urlCache.set(cacheKey, url);
    return url;
  } catch { return ''; }
}
export async function offlineLibrary() { await initOffline(); return snapshot.items; }
export async function offlineUsage() { await initOffline(); return { count: snapshot.count, bytes: snapshot.bytes }; }

async function fetchArtwork(url) {
  if (!url || !/^(https?:|\/api\/artwork\?|\/assets\/)/i.test(url)) return null;
  try {
    const response = await fetch(artworkUrl(url), { mode: 'cors', cache: 'force-cache' });
    if (!response.ok || !/^image\//i.test(response.headers.get('content-type') || '')) return null;
    const blob = await response.blob();
    return blob.size > 512 ? blob : null;
  } catch { return null; }
}

                                                                           
export async function saveTrackOffline(track, { onProgress, signal } = {}) {
  if (!isOfflineSupported()) throw new Error('Perangkat ini tidak mendukung penyimpanan offline.');
  const id = String(track?.id || '');
  if (!id) throw new Error('Lagu tidak dikenali.');
  let audioUrl = track.audio;
  if (typeof audioUrl !== 'string' || !audioUrl.startsWith('/api/audio?')) {
    const data = await getApi('ytplay', { v: track.videoId, title: track.title || '', artist: track.artist || '' }, { signal });
    audioUrl = data.result?.stream?.proxy || data.result?.download?.proxy;
  }
  if (typeof audioUrl !== 'string' || !audioUrl) throw new Error('Sumber audio tidak tersedia untuk diunduh.');
  onProgress?.(0.01, 0, 0);
  const response = await fetch(audioUrl, { signal, cache: 'no-store' });
  if (!response.ok) {
    throw new Error(
      response.status === 429
        ? 'Terlalu banyak unduhan sekaligus. Tunggu sebentar lalu coba lagi.'
        : response.status === 401 || response.status === 403
          ? 'Sesi unduhan habis. Ketuk tombol unduh sekali lagi.'
          : 'Lagu belum berhasil diunduh. Periksa koneksi internetmu lalu coba lagi.'
    );
  }
  const total = Number(response.headers.get('content-length')) || 0;
  let received = 0, blob;
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader(), chunks = [];
    for (;;) {
      // eslint-disable-next-line no-await-in-loop
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); received += value.length;
      if (total) onProgress?.(Math.min(0.97, received / total), received, total);
    }
    blob = new Blob(chunks, { type: response.headers.get('content-type') || 'audio/mpeg' });
  } else {
    blob = await response.blob(); received = blob.size;
    onProgress?.(0.95, received, received);
  }
  if (!blob.size || blob.size < 40 * 1024) throw new Error('Berkas audio tidak lengkap. Coba lagi.');
  const artwork = await fetchArtwork(track.artwork);
  const record = {
    id, videoId: track.videoId || '', title: track.title || 'Lagu', artist: track.artist || 'Artis',
    album: track.album || '', genre: track.genre || '', duration: lyricDuration(track.duration),
    artworkUrl: track.artwork || '', size: blob.size, mime: blob.type || 'audio/mpeg', savedAt: Date.now(), blob, artwork,
  };
  await initOffline();
  const db = await openDb();
  await write(db, (store) => store.put(record));
  idsCache.add(id); metadataCache.set(id, metadata(record));
  ['', ':art'].forEach((suffix) => {
    const previous = urlCache.get(`${id}${suffix}`);
    if (previous) { URL.revokeObjectURL(previous); urlCache.delete(`${id}${suffix}`); }
  });
  urlCache.set(id, URL.createObjectURL(blob));
  onProgress?.(1, blob.size, blob.size);
  emitOffline({ ready: true, error: '' });
  // The committed audio stays usable if metadata persistence is unavailable.
  try { rememberDownload(record); } catch {                                              }
  return { id, size: blob.size, savedAt: record.savedAt };
}
export async function removeTrackOffline(id) {
  const key = String(id);
  await initOffline();
  const db = await openDb();
  await write(db, (store) => store.delete(key));
  idsCache.delete(key); metadataCache.delete(key);
  ['', ':art'].forEach((suffix) => {
    const cached = urlCache.get(`${key}${suffix}`);
    if (cached) { URL.revokeObjectURL(cached); urlCache.delete(`${key}${suffix}`); }
  });
  emitOffline({ ready: true, error: '' });
  try { forgetDownload(key); } catch {                                                                  }
  return idsCache.size;
}
