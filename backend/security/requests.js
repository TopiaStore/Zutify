'use strict';
const S = require('../auth/security');
const policy = require('./policy');
const { sameOrigin } = require('./network');
const { routeName } = require('./abuse');
const onHeaders = require('on-headers');
function privateResponse(res) {
  S.noStore(res);
  onHeaders(res, function privateBeforeSend() {
    this.setHeader('Cache-Control', 'private, no-store');this.setHeader('CDN-Cache-Control', 'no-store');this.setHeader('Vercel-CDN-Cache-Control', 'no-store');this.removeHeader('ETag');
  });
}
function deny(res, status, code, message) {
  res.setHeader('Cache-Control', 'private, no-store');res.setHeader('CDN-Cache-Control', 'no-store');res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  return res.status(status).json({ status: false, code, message });
}
function ingress(limiter) {
  return (req, res, next) => {
    const api = req.path === '/api' || req.path.startsWith('/api/');
    if (!api && !req.path.startsWith('/play/')) return next();
    policy.setHeaders(res, { local: process.env.VERCEL !== '1', api });
    if (api) { res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');res.vary('Origin'); }
    // Known declared crawlers only. A forged browser UA can evade this layer;
    // behavior limits/authentication still apply. Social previews are not blocked.
    if (policy.blockedBot(req.headers['user-agent'])) return deny(res, 403, 'AUTOMATION_DENIED', 'Pengambilan otomatis ini tidak diizinkan.');
    const slot = limiter.acquire(req);
    if (!slot.ok) { res.setHeader('Retry-After', String(slot.retryAfter));return deny(res, slot.status, slot.code, 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.'); }
    res.once('finish', slot.release);res.once('close', slot.release);
    return next();
  };
}
function boundary(req, res, next) {
  if (!sameOrigin(req)) return deny(res, 403, 'CROSS_ORIGIN_DENIED', 'Buka aplikasi langsung dari alamat resminya lalu coba lagi.');
  const route = routeName(req), limit = route === 'proxy-audio' ? 10000 : 2500;
  if (String(req.originalUrl || '').length > limit) return deny(res, 414, 'URL_TOO_LONG', 'Tautan yang dibuka terlalu panjang.');
  const query = req.query || {};
  if (Object.keys(query).length > 24 || Object.entries(query).some(([key, value]) => ['__proto__', 'prototype', 'constructor'].includes(key) || typeof value !== 'string')) return deny(res, 400, 'INVALID_QUERY', 'Pencarian atau tautan tidak lengkap. Silakan coba lagi.');
  if (!['GET', 'HEAD', 'POST', 'OPTIONS'].includes(req.method)) { res.setHeader('Allow', 'GET, HEAD, POST, OPTIONS');return deny(res, 405, 'METHOD_NOT_ALLOWED', 'Permintaan belum dapat diproses. Silakan coba lagi.'); }
  if (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity') return deny(res, 415, 'ENCODING_NOT_ALLOWED', 'Data yang dikirim belum dapat dibaca.');
  const length = Number(req.headers['content-length'] || 0);
  if (['GET', 'HEAD'].includes(req.method) && (length > 0 || req.headers['transfer-encoding'])) return deny(res, 400, 'UNEXPECTED_BODY', 'Permintaan belum dapat diproses.');
  const cap = route === 'account' ? 640 * 1024 : route === 'auth' ? 8192 : 32 * 1024;
  if (length > cap) return deny(res, route === 'auth' ? 400 : 413, route === 'auth' ? 'AUTH_INVALID_INPUT' : 'REQUEST_TOO_LARGE', 'Data yang dikirim terlalu besar.');
  return next();
}
function safeStructure(root, { maxDepth = 12, maxNodes = 6000 } = {}) {
  const stack = [[root, 0]];let count = 0;
  while (stack.length) {
    const [item, depth] = stack.pop();
    if (++count > maxNodes || depth > maxDepth) return false;
    if (!item || typeof item !== 'object') continue;
    for (const [key, value] of Object.entries(item)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) return false;
      stack.push([value, depth + 1]);
    }
  }
  return true;
}
function parsedBoundary(req, res, next) {
  const account = routeName(req) === 'account';
  if (req.body && !safeStructure(req.body, account ? { maxDepth: 16, maxNodes: 60000 } : undefined)) return deny(res, 400, 'INVALID_BODY', 'Data yang dikirim belum terbaca dengan benar.');
  if (routeName(req) === 'translate' && Array.isArray(req.body?.lines)) {
    const lines = req.body.lines;
    if (lines.length > 250 || lines.some(line => typeof line !== 'string' || line.length > 600) || lines.reduce((size, line) => size + line.length, 0) > 12000) return deny(res, 413, 'TRANSLATION_TOO_LARGE', 'Lirik terlalu panjang untuk diterjemahkan sekaligus.');
  }
  return next();
}
function paidFeature(req) {
  const route = routeName(req);
  if (route === 'ai') return { provider: 'GEMINI_API_KEY', key: 'ai', maximum: 10 };
  if (['transcribe', 'lyrics2'].includes(route)) return { provider: 'ASSEMBLYAI_API_KEY', key: 'transcribe', maximum: 2 };
  if (route === 'translate' && !(req.method === 'GET' && req.query?.capabilities === '1')) {
    const engine = String(req.body?.engine || req.body?.provider || req.query?.engine || req.query?.provider || 'google').trim().toLowerCase();
    if (['ai', 'deepl'].includes(engine)) return { provider: engine === 'ai' ? 'GEMINI_API_KEY' : 'DEEPL_API_KEY', key: 'paid-translate', maximum: 20 };
  }
  return null;
}
async function protectPaidFeature(req, res, auth) {
  const feature = paidFeature(req);if (!feature) return false;
  if (!String(process.env[feature.provider] || '').trim()) { deny(res, 503, 'PROVIDER_NOT_CONFIGURED', 'Penyedia untuk fitur ini belum dikonfigurasi.');return true; }
  try {
    // Optional paid providers never become an anonymous spending proxy, even
    // while the owner's global mandatory-login rollout is still staged.
    const active = await auth.authenticate(req);req.auth = active;privateResponse(res);
    const config = auth.config(), store = auth.accountStore();
    await store.rate(S.fingerprint(config.abuseSecret, 'paid-feature-' + feature.key, active.user.uid), feature.maximum, 900000, Date.now());
    return false;
  } catch (error) {
    const safe = error instanceof S.AuthError ? error : S.unavailable();
    if (safe.retryAfter) res.setHeader('Retry-After', String(safe.retryAfter));
    deny(res, safe.status, safe.code, safe.message);return true;
  }
}
function providerErrorBoundary(req, res, next) {
  if (['auth', 'account'].includes(routeName(req))) return next();
  const original = res.json;
  res.json = function sanitizedProviderError(value) {
    if (this.statusCode >= 500) {
      const code = /^[A-Z][A-Z0-9_]{1,60}$/.test(value?.code || '') ? value.code : 'UPSTREAM_UNAVAILABLE';
      value = { status: false, code, message: code === 'PROVIDER_NOT_CONFIGURED' ? 'Penyedia untuk fitur ini belum dikonfigurasi.' : 'Layanan sumber belum dapat merespons. Coba lagi sebentar.', ...(typeof value?.retryable === 'boolean' ? { retryable: value.retryable } : {}) };
      this.setHeader('Cache-Control', 'private, no-store');
    }
    return original.call(this, value);
  };
  return next();
}
module.exports = { deny, privateResponse, ingress, boundary, safeStructure, parsedBoundary, paidFeature, protectPaidFeature, providerErrorBoundary };
