'use strict';
// Keep the browser on the signed same-origin endpoint. The provider's MP3 CDN
// does not send CORS headers, so redirecting a crossorigin <audio> there fails.
const { pipeline } = require('node:stream/promises');
const { openAudio, validateUrl } = require('./audio-proxy');
const apple = require('./apple-music');

function validateAppleSource(value) {
  const url = validateUrl(value);
  if (url.hostname !== 'cdndl.aplmate.com' || url.pathname !== '/mp3' || url.hash) {
    const error = new Error('Invalid Apple audio source'); error.code = 'BAD_AUDIO_URL'; throw error;
  }
  return url.href;
}

function createAppleAudioRelay({ resolve = apple.audioForTrackId, open = openAudio, budgetMs = 28000 } = {}) {
  return async function relay(req, res, trackId) {
    const controller = new AbortController();
    const disconnected = () => controller.abort();
    const timer = setTimeout(() => controller.abort(), budgetMs);
    res.once('close', disconnected);
    try {
      // Resolution may outlive this client. Bound the response as well as the
      // transfer; the rejected race always has a handler (no orphan rejection).
      const aborted = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('AUDIO_TIMEOUT')), { once: true }));
      const source = await Promise.race([Promise.resolve().then(() => resolve(trackId)), aborted]);
      if (controller.signal.aborted) throw new Error('AUDIO_TIMEOUT');
      const url = validateAppleSource(source.url);
      // The existing proxy pins checked public DNS, rejects private addresses
      // on redirects, caps bytes, applies backpressure and forwards no cookies.
      const host = String(req.headers.host || '').split(':')[0];
      const result = await open(url, { method: req.method, range: req.headers.range || '', signal: controller.signal, blockedHosts: [host] });
      res.statusCode = result.status;
      for (const [name, value] of Object.entries(result.headers)) res.setHeader(name, value);
      // The approved /mp3 endpoint serves MP3 as octet-stream. Declare its real
      // media type so strict mobile decoders need not guess a download MIME.
      if (result.status !== 416 && /^(?:application|binary)\/octet-stream$/i.test(result.headers['content-type'] || '')) res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Audio-Source', 'apple');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (!result.stream) { res.end(); return; }
      await pipeline(result.stream, res);
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      const timeout = controller.signal.aborted || /TIMEOUT/i.test(error?.code || error?.message || '');
      const code = timeout ? 'UPSTREAM_TIMEOUT' : error?.code === 'APPLE_RATE_LIMITED' ? 'APPLE_RATE_LIMITED' : 'SOURCE_UNAVAILABLE';
      res.statusCode = timeout ? 504 : code === 'APPLE_RATE_LIMITED' ? 429 : 502;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Audio-Error', code);
      res.end('Sumber audio belum dapat dibaca. Coba lagi sebentar.');
    } finally {
      clearTimeout(timer); res.removeListener('close', disconnected);
    }
  };
}

module.exports = { createAppleAudioRelay, validateAppleSource };
