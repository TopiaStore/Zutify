import { MAX_PLAYLIST_COVER_CHARS, normalizePlaylistCover } from '../../shared/accountModel.mjs';
import { appStorage, accountKey } from './accountStorage.js';

const KEY = 'rikimusicfy-collections-v1';
const EVENT = 'rikimusicfy:collections';

export function compactTrack(track) {
  if (!track || ['__proto__', 'constructor', 'prototype'].includes(track.id) || typeof track !== 'object' || !String(track.id || '').trim() || !String(track.title || '').trim()) return null;
  const value = {
    id: String(track.id).slice(0, 180),
    title: String(track.title).slice(0, 250),
    artist: String(track.artist || 'Artis').slice(0, 200),
    album: String(track.album || '').slice(0, 250),
    genre: String(track.genre || '').slice(0, 100),
    artwork: String(track.artwork || track.thumbnail || '/assets/music-cover.svg').slice(0, 1500),
    duration: typeof track.duration === 'number' && Number.isFinite(track.duration)
      ? Math.max(0, track.duration)
      : typeof track.duration === 'string'
        ? track.duration.slice(0, 30)
        : 0,
    videoId: String(track.videoId || '').slice(0, 30),
    isRemote: Boolean(track.isRemote || String(track.id).startsWith('live:'))
  };
  // Remote signed audio URLs expire and must never be copied into collections.
  if (!value.isRemote && typeof track.audio === 'string' && track.audio.startsWith('/assets/')) value.audio = track.audio;
  return value;
}

export function sanitizeCollections(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter(p => p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.songs))
    .slice(0, 200)
    .map(p => {
      const cover = normalizePlaylistCover(p.cover);
      const item = {
        id: p.id.slice(0, 150),
        name: p.name.trim().slice(0, 80) || 'Playlist',
        songs: [...new Map(p.songs.map(compactTrack).filter(Boolean).map(t => [t.id, t])).values()].slice(0, 2000),
        createdAt: Number(p.createdAt) || Date.now(),
        source: p.source === 'spotify' ? 'spotify' : 'local',
        sourceId: String(p.sourceId || '').slice(0, 50)
      };
      if (cover) item.cover = cover;
      return item;
    });
}

export function readCollections() {
  try { return sanitizeCollections(JSON.parse(appStorage.getItem(KEY))); } catch { return []; }
}

function write(value) {
  const next = sanitizeCollections(value);
  try { appStorage.setItem(KEY, JSON.stringify(next)); }
  catch { throw new Error('Playlist belum tersimpan: penyimpanan perangkat penuh atau diblokir.'); }
  window.dispatchEvent(new Event(EVENT));
  return next;
}

export function createCollection(name, songs = [], source = {}) {
  const label = String(name || '').trim().slice(0, 80);
  if (!label) throw new Error('Isi nama playlist.');
  const old = readCollections();
  if (source.type === 'spotify' && old.some(p => p.source === 'spotify' && p.sourceId === source.id)) {
    throw new Error('Playlist Spotify ini sudah diimpor.');
  }
  if (old.length >= 200) throw new Error('Batas 200 playlist pada perangkat ini tercapai.');
  const item = {
    id: `playlist:${globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2)}`,
    name: label,
    songs: songs.map(compactTrack).filter(Boolean),
    createdAt: Date.now(),
    source: source.type || 'local',
    sourceId: source.id || ''
  };
  return write([item, ...old]).find(p => p.id === item.id);
}

export function appendCollection(id, track) {
  const old = readCollections(), item = old.find(p => p.id === id), song = compactTrack(track);
  if (!item || !song) throw new Error('Playlist atau lagu tidak ditemukan.');
  if (item.songs.some(t => t.id === song.id)) return false;
  if (item.songs.length >= 2000) throw new Error('Playlist sudah berisi 2.000 lagu.');
  write(old.map(p => p.id === id ? { ...p, songs: [...p.songs, song] } : p));
  return true;
}

export function updateCollection(id, patch = {}) {
  const old = readCollections();
  const target = old.find(p => p.id === id);
  if (!target) throw new Error('Playlist tidak ditemukan.');

  const nextName = patch.name !== undefined ? String(patch.name || '').trim().slice(0, 80) : target.name;
  if (!nextName) throw new Error('Nama playlist tidak boleh kosong.');

  const nextCover = patch.cover !== undefined ? normalizePlaylistCover(patch.cover) : (target.cover || '');
  return write(
    old.map(p => {
      if (p.id !== id) return p;
      const updated = { ...p, name: nextName };
      if (nextCover) updated.cover = nextCover;
      else delete updated.cover;
      return updated;
    })
  ).find(p => p.id === id);
}

export function shuffleSongsArray(songs = []) {
  const list = [...songs];
  if (list.length < 2) return list;
  const originalKey = list.map(t => t.id).join('\n');
  for (let attempt = 0; attempt < 4; attempt++) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    if (list.map(t => t.id).join('\n') !== originalKey) break;
  }
  if (list.map(t => t.id).join('\n') === originalKey) {
    list.push(list.shift());
  }
  return list;
}

export function shuffleCollectionTracks(id) {
  const old = readCollections();
  const target = old.find(p => p.id === id);
  if (!target) throw new Error('Playlist tidak ditemukan.');
  if (target.songs.length < 2) return target;
  const shuffled = shuffleSongsArray(target.songs);
  return write(old.map(p => p.id === id ? { ...p, songs: shuffled } : p)).find(p => p.id === id);
}

export function moveCollectionTrack(id, fromIndex, toIndex) {
  const old = readCollections();
  const target = old.find(p => p.id === id);
  if (!target) throw new Error('Playlist tidak ditemukan.');
  if (fromIndex < 0 || fromIndex >= target.songs.length || toIndex < 0 || toIndex >= target.songs.length || fromIndex === toIndex) {
    return target;
  }
  const nextSongs = [...target.songs];
  const [moved] = nextSongs.splice(fromIndex, 1);
  nextSongs.splice(toIndex, 0, moved);
  return write(old.map(p => p.id === id ? { ...p, songs: nextSongs } : p)).find(p => p.id === id);
}

export async function preparePlaylistCover(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Pilih foto JPG, PNG, atau WebP.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Ukuran foto maksimal 8 MB.');
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Foto terlalu lama dibaca. Pilih foto lain.')), 15000);
      image.onload = () => { clearTimeout(timer); resolve(); };
      image.onerror = () => { clearTimeout(timer); reject(new Error('Foto belum dapat dibaca.')); };
      image.src = url;
    });
    const w = image.naturalWidth, h = image.naturalHeight;
    if (!w || !h || w * h > 48000000) throw new Error('Resolusi foto terlalu besar. Pilih foto yang lebih kecil.');

    const side = Math.min(w, h);
    for (const dim of [192, 152]) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = dim;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Editor foto belum tersedia di browser ini.');
      ctx.fillStyle = '#101622';
      ctx.fillRect(0, 0, dim, dim);
      ctx.drawImage(image, (w - side) / 2, (h - side) / 2, side, side, 0, 0, dim, dim);
      for (const quality of [0.8, 0.66, 0.52, 0.4]) {
        const data = canvas.toDataURL('image/jpeg', quality);
        if (data.length <= MAX_PLAYLIST_COVER_CHARS && normalizePlaylistCover(data)) {
          return data;
        }
      }
    }
    throw new Error('Foto belum bisa diperkecil. Pilih foto lain.');
  } finally {
    image.src = '';
    URL.revokeObjectURL(url);
  }
}

export const removeCollection = id => write(readCollections().filter(p => p.id !== id));
export const removeCollectionTrack = (id, trackId) => write(readCollections().map(p => p.id === id ? { ...p, songs: p.songs.filter(t => t.id !== trackId) } : p));

export function onCollections(listener) {
  const storage = event => { if (event.key === accountKey(KEY)) listener(); };
  window.addEventListener(EVENT, listener);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener('storage', storage);
  };
}
