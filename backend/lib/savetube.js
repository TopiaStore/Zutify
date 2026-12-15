'use strict';
   
                                                               
  
                    
                                                                                      
                                                                                       
                                                                                
                                                                  
                                                                               
                                                                                
  
                                            
                                                                        
                                                                           
                                                                              
                                                                         
   
const { createDecipheriv } = require('node:crypto');

const METADATA_KEY = Buffer.from('C5D58EF67A7584E4A29F6C35BBC4EB12', 'hex');
const RANDOM_CDN = 'https://media.savetube.vip/api/random-cdn';
const FALLBACK_HOSTS = ['cdn401.savetube.vip', 'cdn403.savetube.vip', 'cdn405.savetube.vip', 'cdn406.savetube.vip'];
// The provider's current public JSON contract is header-minimal. The old
// yt.savetube.me Origin/Referer + spoofed mobile UA returns status:false even
// for public videos; the same IDs succeed with this request (22 Nov 2026).
// Share this contract with native video so audio/video cannot drift again.
const REQUEST_HEADERS = Object.freeze({ 'content-type': 'application/json' });
const MEDIA_HOST = /^(?:cdn\d+\.savetube\.vip|(?:[a-z0-9-]+\.)*savetube\.me)$/;
function validateMediaUrl(value) {
  const url = new URL(String(value || ''));
  if (url.protocol !== 'https:' || !MEDIA_HOST.test(url.hostname) || url.username || url.password || url.port || url.hash) throw new SavetubeError('Alamat media penyedia tidak valid.', { code: 'SAVETUBE_BAD_DATA' });
  return url.href;
}

const ENABLED = String(process.env.AUDIO_SAVETUBE || '').toLowerCase() !== 'off';
const URL_TTL = Number(process.env.SAVETUBE_URL_TTL_MS || 6 * 60 * 60 * 1000);
const MIN_BYTES = 100 * 1024;
// Savetube sering tidak menjawab sama sekali. Dulu tiap host menunggu 20 detik
// dan 4 host dicoba berurutan (±80 detik) — melebihi batas 60 detik Vercel
// sehingga /api/ytplay menggantung tanpa jawaban. Sekarang: 6 detik per host,
// maksimal 2 host (±12 detik).
const REQUEST_TIMEOUT = Math.max(2000, Number(process.env.SAVETUBE_TIMEOUT_MS || 6000));
const MAX_HOSTS = Math.max(1, Number(process.env.SAVETUBE_MAX_HOSTS || 2));

const pending = new Map();   // coalesce same-song misses, not browser tickets
const urlCache = new Map();   // videoId -> { url, title, durationLabel, at }
const cdnCache = { host: '', at: 0 };

class SavetubeError extends Error {
  constructor(message, extra = {}) {
    super(message);
    this.name = 'SavetubeError';
    Object.assign(this, extra);
  }
}

async function json(url, options = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: { ...REQUEST_HEADERS, ...(options.headers || {}) },
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeout || REQUEST_TIMEOUT)
    });
  } catch (error) {
    // AbortSignal.timeout() melempar error dengan code numerik (mis. 23), yang
    // tidak dikenali pemetaan AUDIO_ERROR_TEXT di klien sehingga pengguna hanya
    // melihat pesan generik. Ubah menjadi kode bernama.
    const aborted = error && (error.name === 'TimeoutError' || error.name === 'AbortError' || /abort|timeout/i.test(error.message || ''));
    throw new SavetubeError(
      aborted ? 'Waktu tunggu habis saat menyiapkan lagu. Silakan coba lagi.' : 'Sumber lagu sedang sibuk sebentar. Silakan coba lagi.',
      { code: aborted ? 'SAVETUBE_TIMEOUT' : 'SAVETUBE_UNAVAILABLE' }
    );
  }
  const text = await response.text();
  if (!response.ok) {
    throw new SavetubeError('Sumber lagu sedang sibuk sebentar. Silakan coba lagi.', { code: 'SAVETUBE_HTTP', status: response.status });
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new SavetubeError('Data lagu belum berhasil dimuat. Silakan coba lagi.', { code: 'SAVETUBE_BAD_RESPONSE' });
  }
}

                                                                   
async function pickCdn() {
  if (cdnCache.host && Date.now() - cdnCache.at < 10 * 60 * 1000) return cdnCache.host;
  try {
    const payload = await json(RANDOM_CDN);
    if (payload && typeof payload.cdn === 'string' && /^cdn\d+\.savetube\.vip$/.test(payload.cdn)) {
      cdnCache.host = payload.cdn;
      cdnCache.at = Date.now();
      return payload.cdn;
    }
  } catch (error) {
    // lanjut ke daftar cadangan
  }
  return FALLBACK_HOSTS[Math.floor(Math.random() * FALLBACK_HOSTS.length)];
}

function decryptMetadata(data) {
  const encrypted = Buffer.from(String(data), 'base64');
  if (encrypted.length <= 16) throw new SavetubeError('Informasi lagu belum terbaca dengan benar.', { code: 'SAVETUBE_BAD_DATA' });
  const decipher = createDecipheriv('aes-128-cbc', METADATA_KEY, encrypted.subarray(0, 16));
  const decrypted = Buffer.concat([decipher.update(encrypted.subarray(16)), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

                                                          
async function verify(url) {
  const response = await fetch(validateMediaUrl(url), {
    method: 'HEAD',
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT)
  });
  const type = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const size = Number(response.headers.get('content-length') || 0);
  if (response.status !== 200 || !/^(?:audio\/(?:mpeg|mp4|webm|aac|ogg)|application\/octet-stream)$/.test(type) || !Number.isFinite(size) || size < MIN_BYTES || size > 40 * 1024 * 1024) {
    throw new SavetubeError('Suara lagu ini belum siap diputar sekarang. Coba lagi sebentar.', {
      code: 'SAVETUBE_NOT_AUDIO'
    });
  }
  return { size, type, ranges: /bytes/i.test(response.headers.get('accept-ranges') || '') };
}

   
                                                                            
                                      
                                                           
   
async function resolve(videoId, options = {}) {
  if (!ENABLED) throw new SavetubeError('Jalur pemutar ini sedang dimatikan sementara.', { code: 'SAVETUBE_OFF' });
  const id = String(videoId || '').trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) throw new SavetubeError('Lagu yang dipilih tidak dikenali.', { code: 'BAD_VIDEO_ID' });

  const hit = urlCache.get(id);
  if (!options.force && hit && (options.verify === false || hit.verified) && Date.now() - hit.at < URL_TTL) {
    return { ...hit, videoId: id, cached: true, mime: 'audio/mpeg', bitrate: 128 };
  }

  // Rapid taps/parallel source requests for one song share one provider job.
  // A verified miss never reuses a caller's unverified result. Ticket issuing
  // stays per authenticated/browser-bound request in the route handler.
  const jobKey = `${id}|${options.verify !== false}`;
  if (pending.has(jobKey)) return pending.get(jobKey);
  const job = resolveUncached(id, options);
  pending.set(jobKey, job);
  try { return await job; } finally { if (pending.get(jobKey) === job) pending.delete(jobKey); }
}

async function resolveUncached(id, options) {
  const hosts = [...new Set([await pickCdn(), ...FALLBACK_HOSTS])].slice(0, MAX_HOSTS);
  let lastError = null;

  for (const host of hosts) {
    try {
      const info = await json(`https://${host}/v2/info`, {
        method: 'POST',
        body: JSON.stringify({ url: `https://www.youtube.com/watch?v=${id}` })
      });
      if (!info || !info.data) {
        throw new SavetubeError((info && info.message) || 'Metadata tidak ditemukan', { code: 'SAVETUBE_NO_METADATA' });
      }
      const metadata = decryptMetadata(info.data);

      const download = await json(`https://${host}/download`, {
        method: 'POST',
        body: JSON.stringify({ id, downloadType: 'audio', quality: '128', key: metadata.key })
      });
      const data = (download && download.data) || {};
      const rawUrl = data.downloadUrl || data.url;
      if (!rawUrl) throw new SavetubeError((download && download.message) || 'URL media tidak diberikan', { code: 'SAVETUBE_NO_URL' });

      const url = validateMediaUrl(rawUrl);
      const verified = options.verify !== false ? await verify(url) : null;

      const entry = {
        url,
        verified: Boolean(verified),
        bytes: verified?.size || 0,
        contentType: verified?.type || '',
        ranges: Boolean(verified?.ranges),
        title: metadata.title || null,
        durationLabel: metadata.durationLabel || null,
        thumbnail: metadata.thumbnail || null,
        at: Date.now()
      };
      urlCache.set(id, entry);
      if (urlCache.size > 500) urlCache.delete(urlCache.keys().next().value);
      return { ...entry, videoId: id, cached: false, mime: 'audio/mpeg', bitrate: 128, host };
    } catch (error) {
      lastError = error;
    }
  }

  throw new SavetubeError(
    (lastError && lastError.message) || 'Lagu belum berhasil disiapkan sekarang. Silakan coba lagi.',
    { code: (lastError && lastError.code) || 'SAVETUBE_UNAVAILABLE' }
  );
}

// ytplay has just verified this exact media before issuing its browser ticket.
// Reuse that HEAD result for at most 30 seconds instead of paying a second
// upstream round trip before the first audio byte. Older/unverified entries
// still take the normal HEAD path; the streaming GET is always validated too.
function getVerifiedInfo(source, now = Date.now()) {
  const age = now - source?.at;
  if (!source?.verified || !Number.isFinite(age) || age < 0 || age > 30000 || !source.ranges ||
      !Number.isFinite(source.bytes) || source.bytes < MIN_BYTES || source.bytes > 40 * 1024 * 1024 ||
      !/^(?:audio\/(?:mpeg|mp4|webm|aac|ogg)|application\/octet-stream)$/.test(source.contentType || '')) return null;
  return { status: 200, type: source.contentType, total: source.bytes, acceptRanges: true };
}

module.exports = { resolve, verify, pickCdn, decryptMetadata, validateMediaUrl, getVerifiedInfo, REQUEST_HEADERS, SavetubeError, isEnabled: () => ENABLED, _cache: urlCache };
