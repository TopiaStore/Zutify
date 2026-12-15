// Video thumbnails are rectangular fallbacks, not square album artwork.
// Curated tracks use original 800×800 files from data/artwork.js; live search
// keeps its actual Google album cover. Do not replace those with video frames.
const hq = 'https://i.ytimg.com/vi';
export function coverFor(videoId, { size = 'maxres' } = {}) {
  const id = String(videoId || '').trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return '/assets/music-cover.svg';
  return `${hq}/${id}/${size === 'hq' ? 'hq' : 'maxres'}default.jpg`;
}

// Thumbnail "hqdefault" (480×360) masih punya bar hitam atas-bawah; nilainya
// hanya dipakai sebagai cadangan bila maxres tidak tersedia.
export function coverFallback(videoId) {
  const id = String(videoId || '').trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return '/assets/music-cover.svg';
  return `${hq}/${id}/hqdefault.jpg`;
}

// Preserve square album art and its original pixels, but fetch it same-origin
// so a CDN CORS/rate-limit response cannot break palette sampling in canvas.
export function artworkUrl(value) {
  const source = String(value || '/assets/music-cover.svg');
  try {
    const url = new URL(source);
    if (url.protocol === 'https:' && /^(?:yt3|lh[3-6])\.googleusercontent\.com$|^yt3\.ggpht\.com$|^i\.ytimg\.com$/.test(url.hostname)) {
      return `/api/artwork?url=${encodeURIComponent(url.href)}`;
    }
  } catch {                                                     }
  return source;
}
