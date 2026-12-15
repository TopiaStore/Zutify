'use strict';
// Real MP4 delivery from the same public YouTube media provider used for audio.
// No iframe is cropped, hidden, or injected. The browser always mutes the visual.
const savetube = require('./savetube');
const ID = /^[A-Za-z0-9_-]{11}$/;
const MEDIA_HOST = /^(?:cdn\d+\.savetube\.vip|(?:[a-z0-9-]+\.)*savetube\.me)$/;

function validateMediaUrl(value) {
  const url = new URL(String(value || ''));
  if (url.protocol !== 'https:' || !MEDIA_HOST.test(url.hostname) || url.username || url.password || url.port || url.hash) throw new Error('BAD_VIDEO_SOURCE');
  return url.href;
}
function createVideoSourceResolver({ fetcher = global.fetch, pickCdn = savetube.pickCdn, decrypt = savetube.decryptMetadata, now = Date.now } = {}) {
  const cache = new Map(), pending = new Map();
  // The obsolete site/UA headers reject valid public videos. Use the same
  // verified current JSON contract as audio, without browser/session headers.
  const headers = savetube.REQUEST_HEADERS;
  async function resolve(videoId, { force = false } = {}) {
    if (typeof videoId !== 'string' || !ID.test(videoId)) throw new Error('BAD_VIDEO_ID');
    const hit = cache.get(videoId);
    if (!force && hit && hit.expiresAt > now() + 30000) return hit;
    if (pending.has(videoId)) return pending.get(videoId);
    const job = (async () => {
      const budget = AbortSignal.timeout(22000);
      const first = await pickCdn();
      const hosts = [...new Set([first, 'cdn405.savetube.vip'])].filter(host => /^cdn\d+\.savetube\.vip$/.test(host));
      for (const host of hosts) {
        if (budget.aborted) break;
        try {
          const post = async (path, body, timeout = 6500) => {
            const response = await fetcher(`https://${host}${path}`, { method: 'POST', redirect: 'error', headers, body: JSON.stringify(body), signal: AbortSignal.any([budget, AbortSignal.timeout(timeout)]) });
            if (!response.ok) throw new Error('VIDEO_PROVIDER_UNAVAILABLE');
            return response.json();
          };
          const info = await post('/v2/info', { url: `https://www.youtube.com/watch?v=${videoId}` });
          if (!info?.data) throw new Error('VIDEO_METADATA_UNAVAILABLE');
          const metadata = decrypt(info.data);
          const formats = Array.isArray(metadata.video_formats) ? metadata.video_formats : [];
          if (!formats.some(format => Number(format.height || format.quality) > 0)) throw new Error('NO_VIDEO_FORMAT');
          const supported = formats.map(f => Number(f.height || f.quality)).filter(q => q > 0 && q <= 480);
          const quality = supported.includes(360) ? 360 : Math.max(0, ...supported);
          if (!quality) throw new Error('NO_VIDEO_FORMAT');
          const payload = await post('/download', { id: videoId, downloadType: 'video', quality: String(quality), key: metadata.key }, 9000);
          const url = validateMediaUrl(payload?.data?.downloadUrl || payload?.data?.url);
          const response = await fetcher(url, { method: 'HEAD', redirect: 'error', signal: AbortSignal.any([budget, AbortSignal.timeout(6500)]) });
          const mime = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
          const bytes = Number(response.headers.get('content-length') || 0);
          if (response.status !== 200 || !/^video\/(mp4|webm)$/.test(mime) || !Number.isFinite(bytes) || bytes < 65536 || bytes > 200 * 1024 * 1024 || !/bytes/i.test(response.headers.get('accept-ranges') || '')) throw new Error('VIDEO_SOURCE_INVALID');
          const result = { available: true, source: 'YouTube', videoId, url, mime, bytes, quality, title: String(metadata.title || '').slice(0, 240), expiresAt: now() + 20 * 60 * 1000 };
          cache.set(videoId, result);if (cache.size > 40) cache.delete(cache.keys().next().value);
          return result;
        } catch {                                                                 }
      }
      return { available: false, source: 'YouTube', videoId, retryable: true };
    })();
    pending.set(videoId, job);
    try { return await job; } finally { pending.delete(videoId); }
  }
  return resolve;
}
module.exports = { createVideoSourceResolver, validateMediaUrl };
