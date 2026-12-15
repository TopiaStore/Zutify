'use strict';
// Same-origin album images: the Google image CDN can reject browser/CORS
// requests, which otherwise turns the cover-derived lyric background grey.
const axios = require('axios');
const HOSTS = new Set(['yt3.googleusercontent.com', 'lh3.googleusercontent.com', 'lh4.googleusercontent.com', 'lh5.googleusercontent.com', 'lh6.googleusercontent.com', 'yt3.ggpht.com', 'i.ytimg.com']);
const MAX_BYTES = 3 * 1024 * 1024;
const cache = new Map();
const pending = new Map();

function validateArtworkUrl(value) {
  if (typeof value !== 'string' || !value || value.length > 2000) throw new Error('BAD_ARTWORK_URL');
  const url = new URL(value);
  if (url.protocol !== 'https:' || !HOSTS.has(url.hostname) || url.username || url.password || url.port || url.hash) throw new Error('BAD_ARTWORK_URL');
  return url.href;
}
async function load(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit;
  if (pending.has(url)) return pending.get(url);
  const request = (async () => {
    const response = await axios.get(url, {
      responseType: 'arraybuffer', timeout: 8000, maxRedirects: 0,
      maxContentLength: MAX_BYTES, maxBodyLength: MAX_BYTES,
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'image/avif,image/webp,image/*' },
    });
    const type = String(response.headers['content-type'] || '').split(';')[0].toLowerCase();
    const body = Buffer.from(response.data);
    if (response.status !== 200 || !/^image\/(?:jpeg|png|webp|avif)$/.test(type) || !body.length || body.length > MAX_BYTES) throw new Error('BAD_ARTWORK_RESPONSE');
    const item = { body, type, at: Date.now() };
    // A small bounded cache; the public CDN handles most repeat traffic.
    if (cache.size >= 8) cache.delete(cache.keys().next().value);
    cache.set(url, item);
    return item;
  })();
  pending.set(url, request);
  try { return await request; } finally { pending.delete(url); }
}

async function artwork(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).json({ status: false, message: 'Method not allowed' });
  let url;
  try { url = validateArtworkUrl(req.query.url); }
  catch { return res.status(400).json({ status: false, code: 'BAD_ARTWORK_URL', message: 'URL sampul tidak diperbolehkan.' }); }
  try {
    const image = await load(url);
    res.setHeader('Content-Type', image.type);
    res.setHeader('Content-Length', image.body.length);
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return req.method === 'HEAD' ? res.status(200).end() : res.status(200).send(image.body);
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ status: false, message: 'Sampul belum tersedia.' });
  }
}
artwork.validateArtworkUrl = validateArtworkUrl;
module.exports = artwork;
