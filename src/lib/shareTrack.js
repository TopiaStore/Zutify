export const PUBLIC_APP_ORIGIN = 'https://zutify-pi.vercel.app';
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const TRACK_ID = /^(?!__proto__$|constructor$|prototype$)[A-Za-z0-9][A-Za-z0-9:_-]{0,79}$/;
const IMAGE_HOST = /^(?:(?:yt3|lh[3-6])\.googleusercontent\.com|yt3\.ggpht\.com|i\.ytimg\.com)$/;
const clean = (value, limit = 180) => String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit);

export function publicCover(value, origin = PUBLIC_APP_ORIGIN) {
  try {
    const url = new URL(String(value || ''), origin);
    if (url.username || url.password || url.hash) return new URL('/assets/music-cover.svg', origin).href;
    const own = url.origin === new URL(origin).origin;
    if (own && (url.pathname.startsWith('/assets/') || url.pathname === '/api/artwork')) return url.href;
    if (url.protocol === 'https:' && !url.port && IMAGE_HOST.test(url.hostname)) return url.href;
  } catch {                                                                  }
  return new URL('/assets/music-cover.svg', origin).href;
}

export function songLink(track, origin = globalThis.location?.origin || PUBLIC_APP_ORIGIN) {
  const videoId = String(track?.videoId || '').trim();
  const id = VIDEO_ID.test(videoId) ? `live:${videoId}` : String(track?.id || '').trim();
  if (!TRACK_ID.test(id)) throw new Error('Lagu ini belum mempunyai tautan publik yang valid.');
  const url = new URL(`/play/${encodeURIComponent(id)}`, origin);
  url.search = new URLSearchParams({
    share: 'true', title: clean(track.title) || 'Lagu', artist: clean(track.artist, 160) || 'Artis',
    cover: publicCover(track.artwork || track.thumbnail, url.origin),
  }).toString();
  return url.href;
}

export function readSharedTrack(value = globalThis.location?.href || PUBLIC_APP_ORIGIN) {
  try {
    const url = new URL(value, PUBLIC_APP_ORIGIN);
    const match = url.pathname.match(/^\/play\/([^/]+)\/?$/);
    const id = match ? decodeURIComponent(match[1]) : url.searchParams.get('track');
    if (!TRACK_ID.test(id || '')) return null;
    const videoId = id.startsWith('live:') ? id.slice(5) : '';
    if (id.startsWith('live:') && !VIDEO_ID.test(videoId)) return null;
    return {
      id, ...(videoId ? { videoId, isRemote: true } : {}),
      title: clean(url.searchParams.get('title')) || 'Lagu yang dibagikan',
      artist: clean(url.searchParams.get('artist'), 160) || 'Artis',
      artwork: publicCover(url.searchParams.get('cover'), url.origin),
      album: '', genre: '', duration: '',
    };
  } catch { return null; }
}

export async function shareTrack(track) {
  const url = songLink(track);
  const text = `Dengarkan ${clean(track.title) || 'Lagu'} - ${clean(track.artist, 160) || 'Artis'} di Zutify!`;
  if (typeof navigator.share === 'function') {
    await navigator.share({ title: `${clean(track.title)} - ${clean(track.artist, 160)}`, text, url });
    return '';
  }
  if (!navigator.clipboard?.writeText) throw new Error('Berbagi belum didukung. Buka di browser aman untuk menyalin tautan.');
  await navigator.clipboard.writeText(`${text}\n${url}`);
  return 'Teks dan tautan lagu disalin.';
}
