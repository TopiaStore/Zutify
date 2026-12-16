'use strict';
   
                         
                               
  
                                                                              
                                                                                 
                                                                      
                                                                          
                                                                       
   
const { extract, head, openRange, isValidVideoId, externalStreamUrl, AudioSourceError } = require('../../lib/yt-audio');
const apple = require('../../lib/apple-music');
const savetube = require('../../lib/savetube');
const { createAppleAudioRelay } = require('../../lib/apple-audio-relay');
const relayAppleAudio = createAppleAudioRelay();

const CHUNK_BYTES = 3 * 1024 * 1024;      // potongan per permintaan ke googlevideo
const MAX_RELAY_BYTES = 40 * 1024 * 1024; // batas total byte per permintaan klien
const TIME_BUDGET_MS = 25000;             // batas waktu relay (batas function Vercel Hobby 60 s)

const ERROR_STATUS = {
  BAD_VIDEO_ID: 400,
  AGE_RESTRICTED: 451,
  PRIVATE_VIDEO: 403,
  LIVE_UNAVAILABLE: 404,
  UNPLAYABLE: 404,
  NO_AUDIO_FORMAT: 404,
  PROVIDER_LIMITED: 503,
  UPSTREAM_TIMEOUT: 504,
  UPSTREAM_ERROR: 502,
  SOURCE_UNAVAILABLE: 502,
  SOURCE_NOT_AUDIO: 502,
  SOURCE_FORBIDDEN: 502,
  VISITOR_UNAVAILABLE: 503
};

function sendError(res, error) {
  if (res.headersSent || res.destroyed) return;
  const code = (error && error.code) || 'UNPLAYABLE';
  res.setHeader('Cache-Control', 'no-store');
  res.statusCode = ERROR_STATUS[code] || 502;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('X-Audio-Error', code);
  res.end('Sumber audio tidak tersedia.');
}

function parseRange(header, total) {
  const match = String(header || '').match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;
  let start;
  let end;
  if (!rawStart) {
    // bytes=-N  → N byte terakhir
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : total - 1;
  }
  if (!Number.isFinite(start) || start < 0) return null;
  if (Number.isFinite(total) && total > 0) {
    if (start >= total) return { unsatisfiable: true, start, end, total };
    end = Math.min(Number.isFinite(end) ? end : total - 1, total - 1);
  }
  return { start, end: Number.isFinite(end) ? end : null, total };
}

async function pipeChunk(stream, res, remaining) {
  let sent = 0;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      stream.removeListener('data', onData);
      stream.removeListener('end', onEnd);
      stream.removeListener('error', onError);
      if (error) reject(error); else resolve(sent);
    };
    const onData = (chunk) => {
      sent += chunk.length;
      if (sent > remaining) {
        const allowed = chunk.length - (sent - remaining);
        if (allowed > 0) res.write(chunk.subarray(0, allowed));
        stream.destroy();
        finish(null);
        return;
      }
      if (!res.write(chunk)) {
        stream.pause();
        res.once('drain', () => stream.resume());
      }
    };
    const onEnd = () => finish(null);
    const onError = (error) => finish(error);
    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('error', onError);
  });
}

module.exports = async function audioHandler(req, res) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).end();
  }

  // Keep Apple audio on this ticket-protected origin. Redirecting to the
  // provider CDN breaks crossorigin audio: that CDN has no CORS response.
  const appleId = String((req.query && req.query.apple) || '').trim();
  if (appleId) {
    if (!apple.isEnabled()) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Audio-Error', 'APPLE_OFF');
      return res.end('Sumber Apple Music dinonaktifkan.');
    }
    return relayAppleAudio(req, res, appleId);
  }

  const videoId = String((req.query && (req.query.v || req.query.id)) || '').trim();
  if (!isValidVideoId(videoId)) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Audio-Error', 'BAD_VIDEO_ID');
    return res.end('Parameter v wajib berupa ID video 11 karakter.');
  }

  // Mode extractor (AUDIO_EXTRACTOR_URL): browser memutar langsung dari VPS
  // agar URL googlevideo yang terikat IP VPS tidak perlu dibaca dari sini.
  const externalStream = externalStreamUrl(videoId);
  if (externalStream) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Audio-Source', 'extractor');
    if (req.method === 'HEAD') {
      res.setHeader('Accept-Ranges', 'bytes');
      return res.status(200).end();
    }
    res.statusCode = 302;
    res.setHeader('Location', externalStream);
    return res.end();
  }

  const controller = new AbortController();
  const startedAt = Date.now();
  const abort = () => controller.abort();
  res.once('close', abort);

  // Savetube lebih dulu: URL-nya tidak memakai token, tidak terikat IP, dan
  // bekerja dari IP datacenter — jadi tidak perlu ekstraksi YouTube sama sekali.
  let savetubeUrl = '', savetubeInfo = null;
  if (savetube.isEnabled()) {
    try {
      const resolved = await savetube.resolve(videoId);
      savetubeUrl = resolved.url;
      savetubeInfo = savetube.getVerifiedInfo(resolved);
    } catch (error) {
      console.error('[AUDIO] savetube gagal:', videoId, (error && error.code) || '', error && error.message);
    }
  }

  async function resolveSource(force) {
    if (savetubeUrl) {
      const info = savetubeInfo || await head(savetubeUrl, { signal: controller.signal });
      return { source: { url: savetubeUrl, viaSavetube: true }, info };
    }
    const source = await extract(videoId, { signal: controller.signal, force });
    let info;
    try {
      info = await head(source.url, { signal: controller.signal });
    } catch (error) {
      if (!error || error.code !== 'SOURCE_FORBIDDEN' || source.viaSavetube) throw error;
      const fresh = await extract(videoId, { signal: controller.signal, force: true });
      info = await head(fresh.url, { signal: controller.signal });
      return { source: fresh, info };
    }
    return { source, info };
  }

  try {
    let { source, info } = await resolveSource(false);
    console.log('[TIMING] audio siap', videoId, (Date.now() - startedAt) + 'ms', savetubeUrl ? 'savetube' : 'youtube');
    let loggedFirstByte = false;

    let range = parseRange(req.headers.range, info.total);
    if (range && range.unsatisfiable) {
      res.statusCode = 416;
      res.setHeader('Content-Range', 'bytes */' + info.total);
      res.setHeader('Accept-Ranges', 'bytes');
      return res.end();
    }

    const total = info.total;
    const start = range ? range.start : 0;
    const requestedEnd = range && Number.isFinite(range.end) ? range.end : (total ? total - 1 : null);

    res.statusCode = range ? 206 : 200;
    res.setHeader('Content-Type', info.type || 'audio/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Audio-Source', source.viaSavetube ? 'savetube' : 'youtube');
    if (total) {
      res.setHeader('Content-Length', String(requestedEnd != null ? requestedEnd - start + 1 : total - start));
      if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + requestedEnd + '/' + total);
    }

    if (req.method === 'HEAD' || total === 0) return res.end();

    let cursor = start;
    let relayed = 0;
    while (cursor <= requestedEnd && relayed < MAX_RELAY_BYTES && Date.now() - startedAt < TIME_BUDGET_MS) {
      const chunkEnd = Math.min(requestedEnd, cursor + CHUNK_BYTES - 1);
      const part = await openRange(source.url, {
        start: cursor,
        end: chunkEnd,
        signal: controller.signal
      }).catch(async (error) => {
        if (error && error.code === 'SOURCE_FORBIDDEN' && !source.viaSavetube) {
          const fresh = await extract(videoId, { signal: controller.signal, force: true });
          source = fresh;
          return openRange(fresh.url, { start: cursor, end: chunkEnd, signal: controller.signal });
        }
        throw error;
      });

      if (!part.stream) break;
      if (!loggedFirstByte) { loggedFirstByte = true; console.log('[TIMING] audio byte-pertama', videoId, (Date.now() - startedAt) + 'ms'); }
      const sent = await pipeChunk(part.stream, res, requestedEnd - cursor + 1);
      relayed += sent;
      if (sent <= 0) break;
      cursor += sent;
      if (res.destroyed || controller.signal.aborted) break;
    }

    if (!res.writableEnded) res.end();
  } catch (error) {
    if (error && error.code === 'ABORTED') return;
    if (res.headersSent) {
      // Sudah mulai mengirim audio: tutup koneksi agar klien meminta ulang Range.
      if (!res.writableEnded) res.end();
      return;
    }
    sendError(res, error);
  }
};

module.exports.sendError = sendError;
module.exports.ERROR_STATUS = ERROR_STATUS;
module.exports.AudioSourceError = AudioSourceError;
