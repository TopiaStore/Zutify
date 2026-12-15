import { appStorage, accountKey } from './accountStorage.js';
import { compactTrack } from './collections.js';
import { artworkUrl } from './cover.js';
// History must use the same cacheable artwork URL as the active player.
const activityTrack = track => { const song = compactTrack(track);return song ? { ...song, artwork: artworkUrl(song.artwork) } : null; };
export const ACTIVITY_KEY = 'rikimusicfy-listening-v1';
export const dayKey = value => { const d = new Date(value);return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const emptyActivity = (now = Date.now()) => ({ version: 1, since: now, tracks: {}, days: {}, totals: {}, recent: [] });
const safeMap = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const nonnegative = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
const safeMetric = v => ({ seconds: nonnegative(v?.seconds), plays: Math.floor(nonnegative(v?.plays)), started: Math.floor(nonnegative(v?.started)), lastAt: nonnegative(v?.lastAt) });
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
export function sanitizeActivity(value) {
  if (!value || value.version !== 1) return emptyActivity();
  const data = emptyActivity(Number(value.since) || Date.now());
  for (const [id, track] of Object.entries(safeMap(value.tracks))) { const song = activityTrack(track);if (song && !FORBIDDEN.has(id)) data.tracks[id] = song; }
  for (const [id, metric] of Object.entries(safeMap(value.totals))) if (data.tracks[id] && !FORBIDDEN.has(id)) data.totals[id] = safeMetric(metric);
  for (const [date, metrics] of Object.entries(safeMap(value.days))) if (/^\d{4}-\d{2}-\d{2}$/.test(date)) data.days[date] = Object.fromEntries(Object.entries(safeMap(metrics)).filter(([id]) => data.tracks[id] && !FORBIDDEN.has(id)).map(([id, m]) => [id, safeMetric(m)]));
  data.recent = (Array.isArray(value.recent) ? value.recent : []).filter(r => data.tracks[r?.id] && Number.isFinite(r.at)).slice(0, 100);
  return data;
}
export function recordActivity(previous, { track, seconds = 0, start = false, counted = false, at = Date.now() }) {
  const song = activityTrack(track);if (!song || FORBIDDEN.has(song.id) || !Number.isFinite(at)) return previous;
  const add = Math.max(0, Math.min(30, Number(seconds) || 0));
  if (!add && !start && !counted) return previous;
  const key = dayKey(at), day = previous.days[key] || {};
  const update = metric => { const m = safeMetric(metric);return { seconds: m.seconds + add, plays: m.plays + (counted ? 1 : 0), started: m.started + (start ? 1 : 0), lastAt: at }; };
  return { ...previous, tracks: { ...previous.tracks, [song.id]: song }, totals: { ...previous.totals, [song.id]: update(previous.totals[song.id]) }, days: { ...previous.days, [key]: { ...day, [song.id]: update(day[song.id]) } }, recent: start ? [{ id: song.id, at }, ...previous.recent.filter(r => r.id !== song.id)].slice(0, 100) : previous.recent };
}
export function summarizeActivity(data, period = '30d', now = Date.now()) {
  const since = new Date(now);since.setHours(0, 0, 0, 0);since.setDate(since.getDate() - 29);
  const from = dayKey(since), to = dayKey(now), year = /^\d{4}$/.test(String(period)) ? String(period) : null;
  let metrics = data.totals;
  if (period !== 'all') {
    metrics = {};
    for (const [day, source] of Object.entries(data.days)) if (year ? day.startsWith(year + '-') : day >= from && day <= to) for (const [id, raw] of Object.entries(source)) {
      const m = safeMetric(raw), prior = metrics[id] || safeMetric();metrics[id] = { seconds: prior.seconds + m.seconds, plays: prior.plays + m.plays, started: prior.started + m.started, lastAt: Math.max(prior.lastAt, m.lastAt) };
    }
  }
  const topSongs = Object.entries(metrics).filter(([id, m]) => data.tracks[id] && m.seconds > 0).map(([id, m]) => ({ ...data.tracks[id], ...safeMetric(m) })).sort((a, b) => b.plays - a.plays || b.seconds - a.seconds || b.lastAt - a.lastAt);
  const group = field => {
    const totals = new Map();for (const t of topSongs) { const name = String(t[field] || '').trim();if (!name || /^(unknown|tidak diketahui)/i.test(name)) continue;const p = totals.get(name) || { name, seconds: 0, plays: 0, artwork: t.artwork };p.seconds += t.seconds;p.plays += t.plays;totals.set(name, p); }
    return [...totals.values()].sort((a, b) => b.seconds - a.seconds || b.plays - a.plays);
  };
  return { topSongs, topArtists: group('artist'), topGenres: group('genre'), totalSeconds: topSongs.reduce((n, t) => n + t.seconds, 0), totalPlays: topSongs.reduce((n, t) => n + t.plays, 0), uniqueTracks: topSongs.length, recent: data.recent.filter(r => period === 'all' || (year ? dayKey(r.at).startsWith(year + '-') : dayKey(r.at) >= from && dayKey(r.at) <= to)).map(r => ({ ...data.tracks[r.id], at: r.at })), since: data.since };
}
let current = null, error = '', flushTimer = 0, dirty = false;
const EVENT = 'rikimusicfy:activity';
export function getActivity() { if (!current) { try { current = sanitizeActivity(JSON.parse(appStorage.getItem(ACTIVITY_KEY))); } catch { current = emptyActivity(); } }return current; }
export const getActivityError = () => error;
export function flushActivity() {
  // Merely mounting Home/Profile or starting cloud sync is not listening or
  // an explicit reset. Never persist the initial empty snapshot as a new epoch.
  if (!current || !dirty) return;clearTimeout(flushTimer);flushTimer = 0;
  try { appStorage.setItem(ACTIVITY_KEY, JSON.stringify(current));error = '';dirty = false; } catch { error = 'Riwayat dan statistik belum tersimpan; penyimpanan perangkat penuh atau diblokir.'; }
  window.dispatchEvent(new Event(EVENT));
}
export function addActivity(event) {
  const previous = getActivity(), next = recordActivity(previous, event);
  if (next === previous) return;
  current = next;dirty = true;
  // The first confirmed media progress must survive an immediate reload.
  // Batch later duration updates, but never defer a newly heard history entry.
  if (event.start || event.counted) { flushActivity();return; }
  if (!flushTimer) flushTimer = window.setTimeout(flushActivity, 5000);
}
export function clearActivity() {
  // Persist a tombstone epoch: null/absence cannot distinguish a new phone
  // from an explicit account-wide reset when another phone is still offline.
  const cleared = emptyActivity(Math.max(Date.now(), getActivity().since + 1));
  try { appStorage.setItem(ACTIVITY_KEY, JSON.stringify(cleared)); } catch { throw new Error('Statistik belum dapat dihapus dari penyimpanan.'); }
  current = cleared;dirty = false;clearTimeout(flushTimer);flushTimer = 0;error = '';window.dispatchEvent(new Event(EVENT));
}
export function onActivity(listener) {
  const storage = e => { if (e.key === accountKey(ACTIVITY_KEY)) { current = null;listener(); } };
  const remote = () => { current = null;dirty = false;clearTimeout(flushTimer);flushTimer = 0;listener(); };
  window.addEventListener(EVENT, listener);window.addEventListener('storage', storage);window.addEventListener('rikimusicfy:cloud-applied', remote);return () => { window.removeEventListener(EVENT, listener);window.removeEventListener('storage', storage);window.removeEventListener('rikimusicfy:cloud-applied', remote); };
}
