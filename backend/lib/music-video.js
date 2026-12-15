'use strict';
// Strict metadata discovery only. The separate video-source resolver verifies
// real MP4 delivery; audio-only ATV tracks never become a visual candidate.
const { searchYouTubeMusic } = require('./ytm-search');
const ID = /^[A-Za-z0-9_-]{11}$/;
const VERSIONS = ['live', 'acoustic', 'akustik', 'remix', 'cover', 'karaoke', 'instrumental', 'sped', 'slowed', 'nightcore', 'reggae'];

function normalize(text) {
  return String(text || '').normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}
function primaryArtist(text) {
  return normalize(String(text || '').split(/\s+(?:feat\.?|ft\.?|featuring|&)\s+|,/i)[0]).replace(/\b(?:official|vevo|topic)\b/g, '').replace(/vevo$/, '').trim().replace(/\s+/g, ' ');
}
function artistMatches(actual, expected) {
  const a = primaryArtist(actual).replace(/\s/g, '');
  const b = primaryArtist(expected).replace(/\s/g, '');
  return Boolean(a && b && a === b);
}
function titleKey(text, artist) {
  let value = normalize(text)
    .replace(/\b(?:official\s+)?(?:music\s+video|lyric\s+video|lyrics\s+video|official\s+audio)\b/g, ' ')
    .replace(/\b(?:(?:19|20)\d{2}\s+)?remaster(?:ed)?(?:\s+(?:19|20)\d{2})?\b/g, ' ')
    .replace(/\b(?:official|video|lyric|lyrics|lirik|mv|hd|hq|4k)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const name = primaryArtist(artist);
  if (name && value.startsWith(name + ' ')) value = value.slice(name.length + 1);
  if (name && value.endsWith(' ' + name)) value = value.slice(0, -name.length - 1);
  return value.trim();
}
function titleMatches(actual, expected, artist) {
  const a = titleKey(actual, artist), b = titleKey(expected, artist);
  if (!a || !b) return false;
  // Never turn a studio song into an unrelated live/cover/remix arrangement.
  if (VERSIONS.some((word) => new RegExp(`\\b${word}\\b`).test(a) !== new RegExp(`\\b${word}\\b`).test(b))) return false;
  if (a === b) return true;
  const aa = new Set(a.split(' ')), bb = new Set(b.split(' '));
  const common = [...bb].filter((word) => aa.has(word)).length;
  return common / bb.size >= .9 && common / Math.max(aa.size, bb.size) >= .85;
}
function seconds(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (/^\d+(?::\d{2}){1,2}$/.test(String(value))) return String(value).split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  return Number(value) || 0;
}
function audioOnlyTitle(title) {
  // YT Music sometimes labels an "Official Audio" upload as OMV. Neither that
  // tag nor a playable MP4 makes its static cover a real music-video candidate.
  return /\b(?:official audio|audio only|audio oficial|audio resmi|art track)\b/.test(normalize(title)) || /[[(]\s*audio\s*[)\]]/i.test(String(title || ''));
}
function rankCandidates(items, request) {
  return (Array.isArray(items) ? items : []).filter((item) => {
    if (!ID.test(item.videoId || '') || item.resultType !== 'video' || audioOnlyTitle(item.title)) return false;
    if (!['MUSIC_VIDEO_TYPE_OMV', 'MUSIC_VIDEO_TYPE_UGC'].includes(item.musicVideoType)) return false;
    if (!(item.artists || []).some((artist) => artistMatches(artist.name, request.artist))) return false;
    if (!titleMatches(item.title, request.title, request.artist)) return false;
    const duration = seconds(item.duration), wanted = seconds(request.duration);
    return !duration || !wanted || Math.abs(duration - wanted) <= Math.max(65, wanted * .3);
  }).map((item, index) => ({ ...item, score: (item.musicVideoType === 'MUSIC_VIDEO_TYPE_OMV' ? 100 : 60) - index })).sort((a, b) => b.score - a.score);
}

function createMusicVideoResolver({ search = searchYouTubeMusic, fetcher = global.fetch, now = Date.now } = {}) {
  const cache = new Map(), pending = new Map();
  return async function resolveMusicVideo(request) {
    const key = [normalize(request.title), primaryArtist(request.artist), seconds(request.duration)].join('|');
    const hit = cache.get(key);
    if (hit && hit.until > now()) return hit.value;
    if (pending.has(key)) return pending.get(key);
    const lookup = (async () => {
      let value;
      try {
        const found = await search(`${request.title} ${request.artist}`.trim(), 'videos', 12);
        const candidates = rankCandidates(found?.results, request).slice(0, 3);
        // Probe bounded candidates in parallel. oEmbed refuses private/deleted
        // or non-embeddable media; a later regional/player error is handled UI-side.
        const verified = await Promise.all(candidates.map(async (item) => {
          try {
            const url = 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + item.videoId);
            const response = await fetcher(url, { signal: AbortSignal.timeout(6500), redirect: 'error', headers: { Accept: 'application/json' } });
            if (!response.ok) return null;
            const data = await response.json();
            if (data.provider_name !== 'YouTube' || !String(data.html || '').includes('/embed/' + item.videoId)) return null;
            if (audioOnlyTitle(data.title) || !titleMatches(data.title, request.title, request.artist)) return null;
            if (item.musicVideoType === 'MUSIC_VIDEO_TYPE_UGC' && !artistMatches(data.author_name, request.artist)) return null;
            // Prefer the official music video over an official lyric video if
            // both exist. A song's audio-only (ATV) entry never reaches this point.
            const bonus = /official music video/i.test(data.title) ? 20 : /lyric|visualizer/i.test(data.title) ? -5 : 0;
            return { score: item.score + bonus, videoId: item.videoId, title: data.title || item.title, artist: (item.artists || []).map((a) => a.name).join(', '), author: data.author_name || '', duration: seconds(item.duration), source: 'YouTube Music', embeddable: true, url: 'https://music.youtube.com/watch?v=' + item.videoId };
          } catch { return null; }
        }));
        const selected = verified.filter(Boolean).sort((a, b) => b.score - a.score)[0];
        if (selected) { const { score, ...video } = selected; value = { available: true, checked: true, source: 'YouTube Music', video }; }
        else value = { available: false, checked: true, source: 'YouTube Music', video: null };
      } catch {
        // Unknown is not advertised as available and does not poison the cache
        // for an hour when the metadata provider is temporarily unavailable.
        value = { available: false, checked: false, retryable: true, source: 'YouTube Music', video: null };
      }
      cache.set(key, { value, until: now() + (value.available ? 3600000 : value.checked ? 180000 : 15000) });
      if (cache.size > 80) cache.delete(cache.keys().next().value);
      return value;
    })();
    pending.set(key, lookup);
    try { return await lookup; } finally { pending.delete(key); }
  };
}

module.exports = { createMusicVideoResolver, rankCandidates, titleMatches, artistMatches, normalize, seconds };
