import {normalizeProfile,mergeProfile} from './profileModel.mjs';
// Account metadata + explicit small profile thumbnail. Shared deterministic
// validation/three-way merge. Offline audio/video bytes, signed media URLs,
// passwords and tokens are never part of this schema. Firestore clients remain deny-all; the server owns UID.
export const MAX_CLOUD_BYTES = 512 * 1024;
const bad = new Set(['__proto__', 'prototype', 'constructor']);
const text = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const list = (v, n, label) => { if (!Array.isArray(v) || v.length > n) throw new Error(`Data ${label} tidak valid atau melebihi batas sinkronisasi.`);return v; };
const number = v => Number.isFinite(v) ? Math.max(0, Math.min(v, Number.MAX_SAFE_INTEGER)) : 0;
const map = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function cloudTrack(v) {
  if (!v || typeof v !== 'object' || !text(v.id, 180) || bad.has(v.id) || !text(v.title, 250)) throw new Error('Metadata lagu tidak valid.');
  const art = text(v.artwork || v.artworkUrl || v.thumbnail, 1500);
  return { id: text(v.id, 180), title: text(v.title, 250), artist: text(v.artist, 200) || 'Artis', album: text(v.album, 250), genre: text(v.genre, 100),
    artwork: /^(?:https:\/\/|\/assets\/|\/api\/artwork\?)/.test(art) ? art : '/assets/music-cover.svg',
    videoId: text(v.videoId, 30), duration: typeof v.duration === 'string' ? text(v.duration, 30) : number(v.duration), isRemote: Boolean(v.isRemote || String(v.id).startsWith('live:')) };
}
// ~12 KB per cover keeps a realistic library (dozens of playlists with custom
// covers) well inside the 512 KB account-sync ceiling.
export const MAX_PLAYLIST_COVER_CHARS = 12 * 1024;
export function normalizePlaylistCover(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  if (/^(?:https:\/\/|\/assets\/|\/api\/artwork\?)/.test(raw)) return raw.slice(0, 1500);
  if (raw.length <= MAX_PLAYLIST_COVER_CHARS && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    const [head, body] = raw.split(',');
    if (body.length % 4) return '';
    let prefix;
    try { prefix = atob(body.slice(0, 64)); } catch { return ''; }
    const valid = head.includes('/jpeg;')
      ? prefix.startsWith('\xff\xd8\xff')
      : head.includes('/png;')
        ? prefix.startsWith('\x89PNG\r\n\x1a\n')
        : prefix.startsWith('RIFF') && prefix.slice(8, 12) === 'WEBP';
    if (valid) return raw;
  }
  return '';
}
function tracks(v, n, label) { return [...new Map(list(v, n, label).map(cloudTrack).map(t => [t.id, t])).values()]; }
function playlist(v) {
  if (!v || typeof v !== 'object' || !text(v.id, 150) || bad.has(v.id) || !text(v.name, 80)) throw new Error('Metadata playlist tidak valid.');
  const cover = normalizePlaylistCover(v.cover);
  const item = { id: text(v.id, 150), name: text(v.name, 80), songs: tracks(v.songs, 2000, 'lagu playlist'), createdAt: number(v.createdAt), source: v.source === 'spotify' ? 'spotify' : 'local', sourceId: text(v.sourceId, 50) };
  if (cover) item.cover = cover;
  return item;
}
const metric = m => ({ seconds: number(m?.seconds), plays: Math.floor(number(m?.plays)), started: Math.floor(number(m?.started)), lastAt: number(m?.lastAt) });
export function cloudActivity(v) {
  if (v == null) return null;
  if (v.version !== 1) throw new Error('Format riwayat tidak valid.');
  const data = { version: 1, since: number(v.since), tracks: {}, days: {}, totals: {}, recent: [] };
  if (Object.keys(map(v.tracks)).length > 5000 || Object.keys(map(v.days)).length > 3660) throw new Error('Riwayat melebihi batas sinkronisasi. Data lokal tidak dihapus.');
  for (const [id, value] of Object.entries(map(v.tracks))) { if (bad.has(id)) throw new Error('Kunci riwayat tidak valid.');const t = cloudTrack(value);if (t.id === id) data.tracks[id] = t; }
  for (const [id, value] of Object.entries(map(v.totals))) if (Object.hasOwn(data.tracks, id)) data.totals[id] = metric(value);
  for (const [day, values] of Object.entries(map(v.days))) if (/^\d{4}-\d{2}-\d{2}$/.test(day)) data.days[day] = Object.fromEntries(Object.entries(map(values)).filter(([id]) => Object.hasOwn(data.tracks, id)).map(([id, m]) => [id, metric(m)]));
  data.recent = list(v.recent || [], 100, 'riwayat terbaru').filter(r => Object.hasOwn(data.tracks, r?.id) && Number.isFinite(r.at)).map(r => ({ id: r.id, at: number(r.at) }));
  return data;
}
export const emptyCloud = () => ({ version: 1, likes: [], playlists: [], downloads: [], saved: [], name: '', profile: null, artistLiked: false, activity: null });
export function normalizeCloud(v) {
  if (!v || v.version !== 1 || typeof v !== 'object') throw new Error('Format data akun tidak valid.');
  const value = { version: 1, likes: tracks(v.likes, 5000, 'disukai'), playlists: [...new Map(list(v.playlists, 200, 'playlist').map(playlist).map(p => [p.id, p])).values()],
    downloads: tracks(v.downloads, 2000, 'daftar unduhan'), saved: [...new Set(list(v.saved, 500, 'kurasi').map(id => { if (typeof id !== 'string' || !id || id.length > 150 || bad.has(id)) throw new Error('Kurasi tidak valid.');return id; }))],
    name: text(v.name, 80), profile: normalizeProfile(v.profile), artistLiked: v.artistLiked === true, activity: cloudActivity(v.activity) };
  if (new TextEncoder().encode(JSON.stringify(value)).length > MAX_CLOUD_BYTES) throw new Error('Data akun melebihi batas sinkronisasi 512 KB metadata. Data lokal tetap aman; kurangi metadata sebelum mencoba lagi.');
  return value;
}
function mergeById(base, local, remote, mergeValue) {
  const b = new Map(base.map(x => [x.id, x])), l = new Map(local.map(x => [x.id, x])), r = new Map(remote.map(x => [x.id, x]));
  for (const id of new Set([...b.keys(), ...l.keys()])) {
    if (same(b.get(id), l.get(id))) continue;
    if (!l.has(id)) r.delete(id);
    else r.set(id, mergeValue && b.has(id) && r.has(id) ? mergeValue(b.get(id), l.get(id), r.get(id)) : l.get(id));
  }
  return [...r.values()];
}
function mergePlaylist(b, l, r) {
  const merged = mergeById(b.songs, l.songs, r.songs);
  const baseOrder = b.songs.map(t => t.id).join('\n');
  const localOrder = l.songs.map(t => t.id).join('\n');
  let songs = merged;
  if (localOrder !== baseOrder) {
    const byId = new Map(merged.map(t => [t.id, t]));
    const ordered = [];
    for (const s of l.songs) {
      if (byId.has(s.id)) {
        ordered.push(byId.get(s.id));
        byId.delete(s.id);
      }
    }
    songs = [...ordered, ...byId.values()];
  }
  const bCover = b.cover || '', lCover = l.cover || '', rCover = r.cover || '';
  const cover = bCover === lCover ? rCover : lCover;
  const out = { ...r, name: b.name === l.name ? r.name : l.name, songs };
  if (cover) out.cover = cover;
  else delete out.cover;
  return out;
}
function addMetric(b, l, r) {
  const base = metric(b), local = metric(l), remote = metric(r);
  return { seconds: remote.seconds + Math.max(0, local.seconds - base.seconds), plays: remote.plays + Math.max(0, local.plays - base.plays), started: remote.started + Math.max(0, local.started - base.started), lastAt: Math.max(local.lastAt, remote.lastAt) };
}
function mergeActivity(b, l, r) {
  if (same(b, l)) return r;
  if (!r) return l;if (!l) return null;
  // A newer reset epoch wins over an older device snapshot, even if that
  // device has unsent activity. Do not resurrect erased listening or count
  // pre-reset seconds. New listening in the reset epoch still merges below.
  if (b && l.since > b.since && l.since > r.since) return l;
  if (b && r.since > b.since && r.since > l.since) return r;
  if (b && l.since > b.since && l.since === r.since) b = null;
  const out = { version: 1, since: Math.min(l.since || Infinity, r.since || Infinity), tracks: { ...r.tracks, ...l.tracks }, days: { ...r.days }, totals: { ...r.totals }, recent: [] };
  for (const [id, value] of Object.entries(l.totals)) out.totals[id] = addMetric(b?.totals?.[id], value, r.totals[id]);
  for (const [day, values] of Object.entries(l.days)) { out.days[day] = { ...(r.days[day] || {}) };for (const [id, value] of Object.entries(values)) out.days[day][id] = addMetric(b?.days?.[day]?.[id], value, r.days[day]?.[id]); }
  const seen = new Set(), resetAt = b && r.since > b.since ? r.since : 0;
  out.recent = [...l.recent, ...r.recent].filter(v => v.at >= resetAt).sort((a, c) => c.at - a.at).filter(v => { if (seen.has(v.id)) return false;seen.add(v.id);return true; }).slice(0, 100);
  return out;
}
export function mergeCloud(base, local, remote) {
  const b = normalizeCloud(base), l = normalizeCloud(local), r = normalizeCloud(remote);
  return normalizeCloud({ version: 1,
    likes: mergeById(b.likes, l.likes, r.likes), playlists: mergeById(b.playlists, l.playlists, r.playlists, mergePlaylist), downloads: mergeById(b.downloads, l.downloads, r.downloads),
    saved: mergeById(b.saved.map(id => ({ id })), l.saved.map(id => ({ id })), r.saved.map(id => ({ id }))).map(v => v.id),
    name: b.name === l.name || (!b.name && !l.name) ? r.name : l.name, profile: mergeProfile(b.profile,l.profile,r.profile), artistLiked: b.artistLiked === l.artistLiked ? r.artistLiked : l.artistLiked,
    activity: mergeActivity(b.activity, l.activity, r.activity),
  });
}
