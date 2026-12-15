'use strict';

// Soft Sound /api/*: migrated handlers from the user's rikimusicfy repository.
// The staged Firebase gate is enabled only through AUTH_REQUIRED. Provider
// credentials are never bundled; required-but-incomplete configuration closes.
const express = require('express');
const { configured: audioConfigured, verifyForRequest: verifyAudioRequest } = require('./lib/playback-ticket');
const { createAbuseLimiter } = require('./security/abuse');
const R = require('./security/requests');
const D = require('./security/device');
const { sharePage } = require('./lib/share-page');

const routes = [
  ['session', require('./server/handlers/session.js')],
  ['ai', require('./server/handlers/ai.js')],
  ['infokonser', require('./server/handlers/infokonser.js')],
  ['kworb', require('./server/handlers/kworb.js')],
  ['spotify-playlist', require('./server/handlers/spotify-playlist.js')],
  ['apple-playlist', require('./server/handlers/apple-playlist.js')],
  ['search', require('./server/handlers/search.js')],
  ['covers', require('./server/handlers/covers.js')],
  ['artwork', require('./server/handlers/artwork.js')],
  ['music-video', require('./server/handlers/music-video.js')],
  ['video-source', require('./server/handlers/video-source.js')],
  ['lyrics', require('./server/handlers/lyrics.js')],
  ['lyrics1', require('./server/handlers/lyrics1.js')],
  ['lyrics2', require('./server/handlers/lyrics2.js')],
  ['artist', require('./server/handlers/artist.js')],
  ['album', require('./server/handlers/album.js')],
  ['suggest', require('./server/handlers/suggest.js')],
  ['ytplay', require('./server/handlers/ytplay.js')],
  ['audio', require('./server/handlers/audio.js')],
  ['translate', require('./server/handlers/translate.js')],
  ['transcribe', require('./server/handlers/transcribe.js')],
  ['proxy-audio', require('./server/handlers/proxy-audio.js')],
  ['chord/page', require('./server/handlers/chord-page.js')]
];

function createApp({ auth = require('./auth'), limiter = createAbuseLimiter() } = {}) {
const app = express();
app.disable('x-powered-by');
// Vercel's catch-all rewrite adds a `path` query parameter for the wildcard
// match. The serverless adapter may expose it via req.query without including
// it in req.url, so remove only that framework field before strict validation.
// No public API endpoint accepts a `path` query parameter.
app.use((req, res, next) => {
  if (process.env.VERCEL) {
    const query = req.query;
    if (query && typeof query === 'object' && Object.prototype.hasOwnProperty.call(query, 'path')) {
      const sanitized = { ...query };
      delete sanitized.path;
      Object.defineProperty(req, 'query', { configurable: true, enumerable: true, value: sanitized });
    }
  }
  next();
});

// Ingress/rate/concurrency checks run before parsers, crypto or any upstream I/O.
app.use(R.ingress(limiter));
// Public social previews remain reachable cross-site; they have their own
// nonce CSP and the same resource-abuse backstop, but never expose account data.
app.all('/play/:trackId', sharePage);
app.use((req, res, next) => {
  if (req.path === '/api/index' && typeof req.query?.sharedTrack === 'string') return sharePage(req, res);
  return next();
});
app.use('/api', R.boundary);
// Account schema remains512 KiB with a640 KiB bounded transport envelope.
app.use('/api/account', express.json({ limit: '640kb', inflate: false, verify: D.captureBodyHash }));
app.use(express.json({ limit: '32kb', inflate: false, verify: D.captureBodyHash }));
app.use(express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 40, inflate: false }));
app.use('/api', R.parsedBoundary, R.providerErrorBoundary);
const deny = R.deny;

app.use('/api', async (req, res, next) => {
  const route = req.path.split('/')[1] || 'status';
  if (await auth.guard(req, res, { proof: !['audio', 'proxy-audio'].includes(route) })) return;
  if (route === 'ytplay' && req.query?.diagnose === '1') {
    return deny(res, 403, 'DIAGNOSTICS_DISABLED', 'Fitur pemeriksaan ini tidak tersedia.');
  }
  if (['ytplay', 'audio', 'proxy-audio'].includes(route) && !audioConfigured()) {
    return deny(res, 503, 'AUDIO_NOT_CONFIGURED', 'Layanan pemutar online sedang disiapkan. Lagu koleksi bawaan tetap bisa diputar.');
  }
  if (await R.protectPaidFeature(req, res, auth)) return;
  if (route === 'ai' && req.method === 'POST' &&
      (typeof req.body?.prompt === 'string' && req.body.prompt.length > 2000 ||
       JSON.stringify(req.body?.history || []).length > 5000)) {
    return deny(res, 413, 'REQUEST_TOO_LARGE', 'Pesan atau percakapan terlalu panjang. Persingkat sedikit lalu coba lagi.');
  }
  if (route === 'audio' || route === 'proxy-audio') {
    const target = route === 'audio'
      ? (req.query?.apple ? `apple:${req.query.apple}` : `video:${req.query?.v || ''}`)
      : `url:${req.query?.url || req.query?.u || ''}`;
    if (!verifyAudioRequest(req, target, req.query?.ticket, req.query?.exp)) {
      return deny(res, 403, 'AUDIO_TICKET_REQUIRED', 'Sesi pemutaran lagu sudah habis. Ketuk Putar sekali lagi untuk melanjutkan.');
    }
    R.privateResponse(res);
  }
  return next();
});

app.use('/api/auth', auth.router);
app.use('/api/account', require('./account').createAccountRouter(auth));

app.get('/api/status', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    status: true,
    mode: auth.required() ? 'authenticated' : 'public',
    authenticationRequired: auth.required(),
    routes: routes.map(([route]) => `/api/${route}`),
    providers: {
      audio: audioConfigured(),
      audioTicketSecret: String(process.env.SERVER_APP_SECRET || '').trim().length >= 32 ? 'env' : 'ephemeral',
      ai: Boolean(process.env.GEMINI_API_KEY),
      transcription: Boolean(process.env.ASSEMBLYAI_API_KEY),
      spotifyPlaylist: true, // shared free tier; optional private key in server env
      youtubeBrowse: true // keyless browse works; an optional public client key can be configured
    }
  });
});

for (const [route, handler] of routes) app.all(`/api/${route}`, route === 'session' ? (req, res) => auth.compatibilitySession(req, res, handler) : handler);
app.use('/api', (req, res) => deny(res, 404, 'NOT_FOUND', 'Fitur yang diminta tidak ditemukan.'));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const invalid = err.type === 'entity.parse.failed' || err.type === 'entity.too.large';
  return deny(res, invalid ? 400 : 500, invalid ? 'INVALID_BODY' : 'INTERNAL_ERROR', invalid ? 'Data yang dikirim belum lengkap atau terlalu besar.' : 'Terjadi kendala sebentar. Silakan coba lagi.');
});

return app;
}

module.exports = createApp();
module.exports.createApp = createApp;
