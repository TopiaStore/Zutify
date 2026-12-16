'use strict';
   
                                               
  
                                                                              
                                                                           
                                                                           
                                                              
  
                                                                              
                                                                              
   
const { extract, head, videoIdFromInput, isValidVideoId, hasCookies, hasExternalExtractor, AudioSourceError } = require('../../lib/yt-audio');
const apple = require('../../lib/apple-music');
const savetube = require('../../lib/savetube');
const { AplMateError } = require('../../lib/aplmate');

const LEGACY_SAVETUBE = String(process.env.AUDIO_LEGACY_SAVETUBE || '').toLowerCase() === 'on';
const PROBE_TIMEOUT = 9000;

   
                                                   
  
                                                                            
                                                                           
                                                                      
                                                                            
                                                                              
  
                                                                            
                                                                      
   
const DEADLINE_MS = Math.max(4000, Number(process.env.YT_PLAY_DEADLINE_MS || 18000));

function deadlineError(ms) {
  const error = new AudioSourceError(
    'DEADLINE_EXCEEDED',
    'Sumber audio tidak merespons dalam ' + Math.round(ms / 1000) + ' detik. Coba lagi.'
  );
  error.code = 'DEADLINE_EXCEEDED';
  return error;
}

   
                                                                
                                                                 
                                                           
   
function withDeadline(factory, ms) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(deadlineError(ms));
    }, ms);
    Promise.resolve()
      .then(factory)
      .then((value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      });
  });
}

const ERROR_STATUS = {
  BAD_QUERY: 400,
  BAD_VIDEO_ID: 400,
  AGE_RESTRICTED: 451,
  PRIVATE_VIDEO: 403,
  LIVE_UNAVAILABLE: 404,
  UNPLAYABLE: 404,
  NO_AUDIO_FORMAT: 404,
  PROVIDER_LIMITED: 429,
  UPSTREAM_TIMEOUT: 504,
  VISITOR_UNAVAILABLE: 503,
  UPSTREAM_ERROR: 502,
  SOURCE_UNAVAILABLE: 502,
  SOURCE_NOT_AUDIO: 502,
  SOURCE_FORBIDDEN: 502,
  // Jalur Apple Music (aplmate)
  SAVETUBE_UNAVAILABLE: 502,
  SAVETUBE_TIMEOUT: 504,
  SAVETUBE_NO_URL: 502,
  SAVETUBE_NO_METADATA: 404,
  SAVETUBE_NOT_AUDIO: 502,
  SAVETUBE_HTTP: 502,
  SAVETUBE_BAD_RESPONSE: 502,
  SAVETUBE_BAD_DATA: 502,
  DEADLINE_EXCEEDED: 504,
  APPLE_RATE_LIMITED: 429,
  APPLE_UNAVAILABLE: 502,
  NO_MATCH: 404,
  NO_RESULTS: 404,
  BAD_TRACK_ID: 400
};

// Kode yang layak dicoba ulang oleh klien (bukan kesalahan permanen).
const RETRYABLE = new Set([
  'PROVIDER_LIMITED', 'UPSTREAM_TIMEOUT', 'UPSTREAM_ERROR', 'SOURCE_FORBIDDEN', 'SOURCE_UNAVAILABLE',
  'APPLE_RATE_LIMITED', 'APPLE_UNAVAILABLE',
  'SAVETUBE_UNAVAILABLE', 'SAVETUBE_NO_URL', 'SAVETUBE_NOT_AUDIO', 'SAVETUBE_HTTP', 'SAVETUBE_BAD_RESPONSE', 'SAVETUBE_TIMEOUT',
  'DEADLINE_EXCEEDED'
]);

async function probe(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT);
  try {
    const result = await head(url, { signal: controller.signal });
    return !!result;
  } finally {
    clearTimeout(timer);
  }
}

async function resolve(videoId) {
  let source = await extract(videoId);
  // URL dari extractor terikat IP VPS, jadi HEAD dari sini akan 403 — percayakan.
  if (hasExternalExtractor() || source.viaExternalExtractor) return source;
  try {
    await probe(source.url);
    return source;
  } catch (error) {
    if (!error || !['SOURCE_FORBIDDEN', 'SOURCE_UNAVAILABLE'].includes(error.code)) return source;
    // URL dari cache tidak lagi valid (kedaluwarsa / IP berbeda): ekstrak ulang.
    source = await extract(videoId, { force: true });
    await probe(source.url);
    return source;
  }
}

function respond(req, res, source) {
  // A guest can request a source; only a short-lived, server-signed URL may
  // stream it. Never expose the upstream's direct download URL to the client.
  let proxy = source.proxy || ('/api/audio?v=' + encodeURIComponent(source.videoId));
  let target = '';
  if (proxy.startsWith('/api/audio?')) {
    const url = new URL(proxy, 'https://soft-sound.invalid');
    target = url.searchParams.has('apple') ? `apple:${url.searchParams.get('apple')}` : `video:${url.searchParams.get('v') || ''}`;
  } else if (proxy.startsWith('/api/proxy-audio?')) {
    const url = new URL(proxy, 'https://soft-sound.invalid');
    target = `url:${url.searchParams.get('url') || url.searchParams.get('u') || ''}`;
  }
  if (!target || target === 'video:' || target === 'apple:' || target === 'url:') {
    return res.status(502).json({ status: false, code: 'INVALID_AUDIO_SOURCE', error: 'Sumber audio tidak valid.' });
  }
  const { issueForRequest } = require('../../lib/playback-ticket');
  const { ticket, exp } = issueForRequest(req, res, target);
  proxy += `${proxy.includes('?') ? '&' : '?'}ticket=${ticket}&exp=${exp}`;
  const expiresIn = Math.max(0, Math.round((source.expiresAt - Date.now()) / 1000));
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Audio-Source', source.source || 'youtube');
  return res.status(200).json({
    status: true,
    creator: 'Rikiz',
    result: {
      source: source.source || 'youtube',
      videoId: source.videoId || null,
      duration: source.durationLabel,
      expiresIn,
      download: { audio: null, proxy },
      stream: { proxy, direct: null },
      format: { itag: source.itag, mime: source.mime, bitrate: source.bitrate || null },
      apple: source.apple || null
    }
  });
}

                                                                      
async function savetubeSource(videoId) {
  const resolved = await savetube.resolve(videoId);
  return {
    source: 'savetube',
    videoId,
    url: resolved.url,
    proxy: '/api/audio?v=' + encodeURIComponent(videoId),
    mime: 'audio/mpeg',
    itag: 0,
    bitrate: 128,
    expiresAt: Date.now() + 6 * 60 * 60 * 1000,
    durationLabel: resolved.durationLabel || null,
    savetube: { title: resolved.title, duration: resolved.durationLabel || null, cached: !!resolved.cached }
  };
}

                                                                                 
async function appleSource(want, { videoId = null } = {}) {
  const audio = await apple.audioForSong(want);
  return {
    source: 'apple',
    videoId,
    url: audio.url,
    proxy: audio.proxy,
    mime: 'audio/mpeg',
    itag: 0,
    bitrate: '320kbps',
    expiresAt: audio.expiresAt,
    durationLabel: audio.track && audio.track.trackTimeMillis
      ? Math.floor(audio.track.trackTimeMillis / 1000)
      : null,
    apple: {
      trackId: audio.trackId,
      title: audio.track.trackName,
      artist: audio.track.artistName,
      album: audio.track.collectionName || null,
      matchScore: Number(audio.score ? audio.score.toFixed(2) : 1)
    }
  };
}

async function legacySavetube(videoId) {
  const axios = require('axios');
  const crypto = require('crypto');
  const api = axios.create({
    headers: {
      'content-type': 'application/json',
      'origin': 'https://yt.savetube.me',
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36'
    },
    timeout: 20000
  });
  for (const cdn of ['cdn405.savetube.vip', 'cdn403.savetube.vip', 'cdn401.savetube.vip']) {
    try {
      const info = await api.post(`https://${cdn}/v2/info`, { url: 'https://www.youtube.com/watch?v=' + videoId });
      const encrypted = Buffer.from(info.data.data, 'base64');
      const decipher = crypto.createDecipheriv(
        'aes-128-cbc',
        Buffer.from('C5D58EF67A7584E4A29F6C35BBC4EB12', 'hex'),
        encrypted.slice(0, 16)
      );
      const decrypted = JSON.parse(Buffer.concat([decipher.update(encrypted.slice(16)), decipher.final()]).toString());
      const download = await api.post(`https://${cdn}/download`, {
        id: videoId, downloadType: 'audio', quality: '128', key: decrypted.key
      });
      const audioUrl = download.data && download.data.data && download.data.data.downloadUrl;
      if (!audioUrl) continue;
      await probe(audioUrl);
      return { videoId, url: audioUrl, mime: 'audio/mpeg', itag: 0, expiresAt: Date.now() + 3600000, durationLabel: null };
    } catch (error) {
      console.error('[YT] legacy savetube gagal:', cdn, error.message);
    }
  }
  return null;
}

module.exports = async function ytplayHandler(req, res) {
  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
  if (!['GET', 'POST', 'HEAD'].includes(req.method)) {
    res.status(405).json({ status: false, message: 'Method not allowed' });
    return;
  }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};

  const raw = String(
    (req.query && (req.query.query || req.query.url || req.query.v || req.query.id)) ||
    body.query || body.url || body.v || body.id || ''
  ).trim();

  // Diagnostik konfigurasi sumber audio (tidak membocorkan rahasia).
  if (String((req.query && req.query.diagnose) || '') === '1') {
    const probeId = videoIdFromInput(String((req.query && (req.query.v || req.query.id || req.query.query)) || '')) || '';
    const payload = {
      status: true,
      build: require('../../package.json').version,
      config: {
        cookies: hasCookies(),
        externalExtractor: hasExternalExtractor(),
        legacySavetube: LEGACY_SAVETUBE,
        savetube: savetube.isEnabled(),
        appleMusic: apple.isEnabled(),
        appleFirst: apple.prefersApple(),
        appleCountry: apple.country()
      }
    };
    const probeTitle = String((req.query && (req.query.title || req.query.q)) || '').trim();
    const probeArtist = String((req.query && req.query.artist) || '').trim();

    // Uji jalur yang benar-benar dipakai produksi, berurutan seperti di atas.
    if (savetube.isEnabled() && probeId && !(apple.isEnabled() && apple.prefersApple() && probeTitle)) {
      try {
        const source = await savetubeSource(probeId);
        payload.test = {
          ok: true,
          source: 'savetube',
          title: source.savetube && source.savetube.title,
          duration: source.durationLabel,
          mime: source.mime,
          proxy: source.proxy,
          direct: source.url
        };
      } catch (error) {
        payload.test = {
          ok: false,
          source: 'savetube',
          code: (error && error.code) || 'SAVETUBE_UNAVAILABLE',
          message: error && error.message
        };
      }
      return res.status(200).json(payload);
    }

    if (apple.isEnabled() && apple.prefersApple() && probeTitle) {
      try {
        const source = await appleSource({ title: probeTitle, artist: probeArtist, duration: 0 }, { videoId: probeId || null });
        payload.test = {
          ok: true,
          source: 'apple',
          track: source.apple,
          mime: source.mime,
          proxy: source.proxy
        };
      } catch (error) {
        payload.test = {
          ok: false,
          source: 'apple',
          code: (error && error.code) || 'APPLE_UNAVAILABLE',
          message: error && error.message
        };
      }
      return res.status(200).json(payload);
    }

    if (!probeId) {
      payload.note = 'Tambahkan &v=<videoId 11 karakter>, atau &title=Judul&artist=Artis untuk menguji jalur Apple Music.';
      return res.status(200).json(payload);
    }
    try {
      const source = await resolve(probeId);
      payload.test = { ok: true, source: 'youtube', itag: source.itag, mime: source.mime, proxy: '/api/audio?v=' + probeId };
    } catch (error) {
      payload.test = { ok: false, code: (error && error.code) || 'UNPLAYABLE', message: error && error.message };
    }
    return res.status(200).json(payload);
  }

  if (!raw) {
    res.status(400).json({ status: false, creator: 'Rikiz', code: 'BAD_QUERY', error: 'Parameter query wajib diisi' });
    return;
  }

  const videoId = videoIdFromInput(raw);
  if (!videoId) {
    res.status(400).json({ status: false, creator: 'Rikiz', code: 'BAD_VIDEO_ID', error: 'ID/URL video tidak valid' });
    return;
  }

  // Metadata lagu dari UI dipakai jalur Apple (judul + artis), opsional.
  const meta = {
    title: String((body && (body.title || body.name)) || (req.query && (req.query.title || req.query.name)) || '').trim(),
    artist: String((body && (body.artist || body.channel)) || (req.query && (req.query.artist || req.query.channel)) || '').trim(),
    duration: Number((body && body.duration) || (req.query && req.query.duration) || 0) || 0
  };
  const canApple = apple.isEnabled() && !!meta.title;
  let appleError = null;
  const tryApple = async () => {
    if (!canApple) return null;
    try {
      const source = await appleSource(meta, { videoId });
      console.log('[YT] sumber Apple Music:', meta.title, '→', source.apple.title, '(' + source.apple.matchScore + ')');
      return source;
    } catch (error) {
      appleError = error;
      console.error('[APPLE] gagal:', meta.title, (error && error.code) || '', error && error.message);
      return null;
    }
  };

  let source = null;
  let ytError = null;
  let savetubeError = null;

  // Urutan sumber audio (23 Okt 2026):
  //   1. extractor/VPS  — hanya bila AUDIO_EXTRACTOR_URL diisi
  //   2. savetube       — MP3 128 kbps, jalan dari IP datacenter, URL tetap
  //   3. YouTube (yt-audio) — bila IP server tidak diblokir
  //   4. Apple Music    — MP3 320 kbps, kena rate limit Cloudflare
  // `AUDIO_APPLE_FIRST=on` menaruh Apple paling depan (perilaku lama).
  // Seluruh rantai dijalankan di dalam anggaran waktu DEADLINE_MS.
  // Semua sumber dijalankan PARALEL lalu yang tercepat dipakai.
  //
  // BUG LAMA (loading lama): rantai sumber berurutan, jadi saat Savetube mati
  // (timeout 6 detik x 2 host) pengguna menunggu ±12 detik sebelum jalur
  // YouTube bahkan dicoba, lalu Apple bisa menambah lagi. Sekarang Savetube,
  // ekstraksi YouTube, dan Apple berjalan bersamaan; total tunggu = sumber
  // TERCEPAT, bukan jumlah semua sumber.
  const t0 = Date.now();
  const resolveSource = async () => {
    const jobs = [];
    if (savetube.isEnabled()) {
      jobs.push(savetubeSource(videoId).then((value) => {
        console.log('[YT] sumber savetube:', videoId, value.savetube && value.savetube.title);
        return value;
      }).catch((error) => {
        savetubeError = error;
        console.error('[SAVETUBE] gagal:', videoId, (error && error.code) || '', error && error.message);
        return null;
      }));
    }
    jobs.push(resolve(videoId).catch((error) => {
      ytError = error;
      console.error('[YT] ekstraksi gagal:', videoId, (error && error.code) || '', error && error.message);
      return null;
    }));
    if (canApple) {
      jobs.push(tryApple().then((value) => value).catch(() => null));
    }

    // Utamakan Apple hanya bila diminta lewat env, sisanya: siapa cepat dia dapat.
    const order = (value) => (value && value.source === 'apple' ? (apple.prefersApple() ? 0 : 2) : 1);
    // Ambil sumber pertama yang siap, jangan menunggu yang paling lambat.
    // Sumber utama (savetube/YouTube) langsung dipakai begitu selesai;
    // Apple Music sebagai cadangan hanya menunggu sebentar sisanya.
    const FALLBACK_GRACE_MS = 2500;
    const PREFERRED_GRACE_MS = 1200;
    source = await new Promise((resolveFirst) => {
      let pending = jobs.length;
      let best = null;
      let timer = null;
      let done = false;
      const finish = (value) => { if (done) return; done = true; clearTimeout(timer); resolveFirst(value); };
      if (!pending) return finish(null);
      jobs.forEach((job) => {
        job.then((value) => {
          pending -= 1;
          console.log('[TIMING] ytplay', videoId, value ? value.source : 'gagal', (Date.now() - t0) + 'ms');
          if (value && (!best || order(value) < order(best))) best = value;
          if (value) {
            const rank = order(value);
            if (rank === 0) return finish(value);
            if (rank === 1 && !(apple.prefersApple() && canApple && pending > 0)) return finish(value);
            if (!timer) timer = setTimeout(() => finish(best), rank === 1 ? PREFERRED_GRACE_MS : FALLBACK_GRACE_MS);
          }
          if (pending === 0) finish(best);
        }, () => { pending -= 1; if (pending === 0) finish(best); });
      });
    });
    if (!source && LEGACY_SAVETUBE) source = await legacySavetube(videoId).catch(() => null);
    return source;
  };

  try {
    await withDeadline(resolveSource, DEADLINE_MS);
    console.log('[TIMING] ytplay selesai', videoId, source ? source.source : 'tanpa-sumber', (Date.now() - t0) + 'ms');
  } catch (error) {
    if (error && error.code === 'DEADLINE_EXCEEDED') {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(504).json({
        status: false,
        creator: 'Rikiz',
        code: 'DEADLINE_EXCEEDED',
        retryable: true,
        apple: canApple ? 'timeout' : 'off',
        error: error.message
      });
    }
    console.error('[YT] rantai sumber error tak terduga:', videoId, (error && error.code) || '', error && error.message);
  }

  if (source) return respond(req, res, source);

  const error = appleError || savetubeError || ytError;
  const code = (appleError && appleError.code) ||
    (savetubeError && savetubeError.code) ||
    (ytError && ytError.code) ||
    'UNPLAYABLE';
  res.setHeader('Cache-Control', 'no-store');
  res.status(ERROR_STATUS[code] || 502).json({
    status: false,
    creator: 'Rikiz',
    code,
    retryable: RETRYABLE.has(code),
    apple: canApple ? (appleError ? (appleError.code || 'APPLE_ERROR') : 'skipped') : 'off',
    error: error && error.message ? error.message : 'Sumber audio tidak tersedia untuk lagu ini.'
  });
};

module.exports.AudioSourceError = AudioSourceError;
module.exports.isValidVideoId = isValidVideoId;
