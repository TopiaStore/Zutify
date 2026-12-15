'use strict';
   
                                                                              
                                                                              
  
                            
                                                                         
                                                               
                                                                             
                                                                               
  
                          
                                                                     
                                                        
                                                         
   
const { aplmate, AplMateError } = require('./aplmate');

const COUNTRY = String(process.env.APPLE_COUNTRY || 'id').trim().toLowerCase() || 'id';
const ENABLED = String(process.env.AUDIO_APPLE || '').toLowerCase() !== 'off';
const FIRST = String(process.env.AUDIO_APPLE_FIRST || '').toLowerCase() === 'on';

const ITUNES = 'https://itunes.apple.com';
const SEARCH_TTL = 6 * 60 * 60 * 1000;
const RESOLVE_MARGIN = 5 * 60 * 1000;

const searchCache = new Map();   // term -> { at, tracks }
const trackCache = new Map();    // trackId -> { at, track }
const audioCache = new Map();    // viewUrl -> { url, expiresAt, filename }

class AppleAudioError extends Error {
  constructor(message, extra = {}) {
    super(message);
    this.name = 'AppleAudioError';
    Object.assign(this, extra);
  }
}

const normalize = (value = '') =>
  String(value)
    .toLowerCase()
    .replace(/\((feat|ft|with|from|remaster(ed)?|deluxe|live|version|edit)[^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const tokens = (value) => normalize(value).split(' ').filter(Boolean);

function overlap(a, b) {
  const setA = new Set(tokens(a));
  const setB = new Set(tokens(b));
  if (!setA.size || !setB.size) return 0;
  let shared = 0;
  for (const token of setA) if (setB.has(token)) shared += 1;
  return shared / Math.min(setA.size, setB.size);
}

function scoreTrack(want, candidate) {
  const wantTitle = normalize(want.title);
  const candTitle = normalize(candidate.trackName);
  let titleScore = overlap(want.title, candidate.trackName);
  if (wantTitle && candTitle) {
    if (wantTitle === candTitle) titleScore = 1;
    else if (candTitle.startsWith(wantTitle) || wantTitle.startsWith(candTitle)) titleScore = Math.max(titleScore, 0.92);
    else if (candTitle.includes(wantTitle) || wantTitle.includes(candTitle)) titleScore = Math.max(titleScore, 0.85);
  }
  const artistScore = want.artist ? overlap(want.artist, candidate.artistName) : 0.5;
  let score = titleScore * 0.66 + artistScore * 0.34;
  // Versi alternatif jangan menang atas versi asli.
  if (/\b(unplugged|live|remix|karaoke|instrumental|acoustic|cover|sped up|slowed|reverb)\b/i.test(candidate.trackName)) score -= 0.18;
  if (want.durationSec && candidate.trackTimeMillis) {
    const diff = Math.abs(candidate.trackTimeMillis / 1000 - want.durationSec);
    if (diff <= 3) score += 0.06;
    else if (diff > 45) score -= 0.12;
  }
  return Math.max(0, Math.min(1, score));
}

function pickDuration(duration) {
  if (!duration) return 0;
  if (typeof duration === 'number') return Number.isFinite(duration) && duration > 0 ? duration : 0;
  const text = String(duration).trim();
  if (/^\d{1,2}:\d{1,2}(:\d{1,2})?$/.test(text)) {
    return text.split(':').map(Number).reduce((total, part) => total * 60 + part, 0);
  }
  // Situs ini juga memakai bentuk "4.19" (menit.detik) dari YouTube Music.
  const dotted = text.match(/^(\d{1,2})\.(\d{2})$/);
  if (dotted) return Number(dotted[1]) * 60 + Number(dotted[2]);
  return 0;
}

async function getJson(url) {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': 'Zutify/3.6 (+apple)' },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new AppleAudioError(`iTunes membalas HTTP ${response.status}`, { code: 'UPSTREAM_ERROR' });
  return response.json();
}

                                                         
async function searchTracks(term, { limit = 12, country = COUNTRY } = {}) {
  const key = `${country}|${limit}|${normalize(term)}`;
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < SEARCH_TTL) return hit.tracks;
  const url = `${ITUNES}/search?term=${encodeURIComponent(term)}&entity=song&limit=${limit}&country=${country}`;
  const data = await getJson(url);
  const tracks = Array.isArray(data.results) ? data.results.filter((track) => track && track.trackViewUrl) : [];
  searchCache.set(key, { at: Date.now(), tracks });
  if (searchCache.size > 300) searchCache.delete(searchCache.keys().next().value);
  return tracks;
}

                                                   
async function lookupTrack(trackId, { country = COUNTRY } = {}) {
  const id = String(trackId || '').trim();
  if (!/^\d{3,}$/.test(id)) throw new AppleAudioError('trackId tidak valid.', { code: 'BAD_TRACK_ID' });
  const hit = trackCache.get(id);
  if (hit && Date.now() - hit.at < SEARCH_TTL) return hit.track;
  const data = await getJson(`${ITUNES}/lookup?id=${id}&country=${country}`);
  const track = Array.isArray(data.results) ? data.results.find((item) => item && item.trackViewUrl) : null;
  if (!track) throw new AppleAudioError('Lagu tidak ditemukan di iTunes.', { code: 'NO_RESULTS' });
  trackCache.set(id, { at: Date.now(), track });
  if (trackCache.size > 500) trackCache.delete(trackCache.keys().next().value);
  return track;
}

                                                                            
async function matchTrack(want, options = {}) {
  const term = [want.title, want.artist].filter(Boolean).join(' ').trim();
  if (!term) throw new AppleAudioError('Judul lagu kosong.', { code: 'BAD_QUERY' });
  const tracks = await searchTracks(term, { limit: 12, ...options });
  if (!tracks.length) throw new AppleAudioError('Lagu tidak ditemukan di Apple Music.', { code: 'NO_RESULTS' });
  const scored = tracks
    .map((track) => ({ track, score: scoreTrack({ title: want.title, artist: want.artist, durationSec: pickDuration(want.duration) }, track) }))
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  const minimum = Number(process.env.APPLE_MATCH_MIN || 0.62);
  if (!best || best.score < minimum) {
    throw new AppleAudioError('Lagu tidak cocok dengan katalog Apple Music.', {
      code: 'NO_MATCH',
      best: best && best.track ? best.track.trackName : null,
      score: best ? Number(best.score.toFixed(2)) : 0
    });
  }
  return { track: best.track, score: best.score };
}

                                                                               
async function resolveViewUrl(viewUrl) {
  const hit = audioCache.get(viewUrl);
  if (hit && hit.expiresAt - RESOLVE_MARGIN > Date.now()) return hit;
  const result = await aplmate(viewUrl);
  const entry = {
    url: result.mp3,
    filename: result.filename || null,
    expiresAt: result.expiresAt || Date.now() + 55 * 60 * 1000
  };
  audioCache.set(viewUrl, entry);
  if (audioCache.size > 200) audioCache.delete(audioCache.keys().next().value);
  return entry;
}

   
                                                          
                                                                     
   
async function audioForSong(want) {
  const { track, score } = await matchTrack(want);
  const trackId = String(track.trackId);
  const audio = await resolveViewUrl(track.trackViewUrl);
  return {
    url: audio.url,
    proxy: '/api/audio?apple=' + encodeURIComponent(trackId),
    trackId,
    track,
    score,
    expiresAt: audio.expiresAt,
    filename: audio.filename
  };
}

                                                                           
async function audioForTrackId(trackId) {
  const track = await lookupTrack(trackId);
  const audio = await resolveViewUrl(track.trackViewUrl);
  return { url: audio.url, trackId: String(track.trackId), track, expiresAt: audio.expiresAt, filename: audio.filename };
}

module.exports = {
  AppleAudioError,
  AplMateError,
  audioForSong,
  audioForTrackId,
  matchTrack,
  resolveViewUrl,
  searchTracks,
  lookupTrack,
  scoreTrack,
  isEnabled: () => ENABLED,
  prefersApple: () => FIRST,
  country: () => COUNTRY
};
