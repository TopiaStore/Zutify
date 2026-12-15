'use strict';
const crypto = require('node:crypto');

class AuthError extends Error {
  constructor(status, code, message, retryAfter = 0) { super(message);this.status = status;this.code = code;this.retryAfter = retryAfter; }
}
const unavailable = () => new AuthError(503, 'AUTH_UNAVAILABLE', 'Layanan masuk belum tersedia. Coba lagi sebentar.');
const fingerprint = (secret, type, value) => crypto.createHmac('sha256', secret).update(`${type}\n${value}`).digest('hex');
const opaque = () => crypto.randomBytes(32).toString('base64url');
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length > 4096) return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
function cookies(req) {
  const result = Object.create(null);
  const source = String(req.headers.cookie || '');
  if (source.length > 16384) return result;
  for (const item of source.split(';')) {
    const index = item.indexOf('=');
    if (index <= 0) continue;
    const key = item.slice(0, index).trim();
    // Ambiguous duplicate cookie names are rejected, not silently overridden.
    if (Object.hasOwn(result, key)) { result[key] = '';continue; }
    try { result[key] = decodeURIComponent(item.slice(index + 1).trim()); } catch { result[key] = ''; }
  }
  return result;
}
function cookieNames(config) {
  return { session: config.secure ? '__Host-rm_session' : 'rm_session', csrf: config.secure ? '__Host-rm_csrf' : 'rm_csrf' };
}
function cookieOptions(config, age) {
  return { path: '/', httpOnly: true, secure: config.secure, sameSite: 'lax', maxAge: age };
}
function noStore(res) { res.setHeader('Cache-Control', 'private, no-store');res.setHeader('Pragma', 'no-cache');res.vary('Cookie'); }
function csrfToken(req, res, config) {
  const name = cookieNames(config).csrf;
  const existing = cookies(req)[name];
  const value = /^[A-Za-z0-9_-]{43}$/.test(existing || '') ? existing : opaque();
  res.cookie(name, value, { ...cookieOptions(config, 24 * 60 * 60 * 1000), sameSite: 'strict' });
  return value;
}
function validateMutation(req, config, { maxBodyBytes = 8192 } = {}) {
  // A server-selected budget, never a caller field. Auth stays at 8 KiB;
  // only the authenticated account route opts into its 640 KiB parser budget.
  if (![8192, 640 * 1024].includes(maxBodyBytes)) throw new Error('Unexpected server body budget');
  if (req.method !== 'POST') throw new AuthError(405, 'METHOD_NOT_ALLOWED', 'Permintaan belum dapat diproses. Silakan muat ulang halaman lalu coba lagi.');
  if (!config.origins.includes(String(req.headers.origin || ''))) throw new AuthError(403, 'AUTH_ORIGIN_DENIED', 'Halaman perlu dibuka dari alamat resmi aplikasi. Muat ulang halaman lalu coba lagi.');
  if (!req.is('application/json')) throw new AuthError(415, 'AUTH_JSON_REQUIRED', 'Data yang dikirim belum terbaca dengan benar. Muat ulang halaman lalu coba lagi.');
  const token = req.headers['x-csrf-token'];
  if (!/^[A-Za-z0-9_-]{43}$/.test(token || '') || !safeEqual(token, cookies(req)[cookieNames(config).csrf] || '')) {
    throw new AuthError(403, 'AUTH_CSRF_FAILED', 'Sesi formulir berubah. Muat ulang lalu coba lagi.');
  }
  if (!req.body || Array.isArray(req.body) || typeof req.body !== 'object' || Buffer.byteLength(JSON.stringify(req.body), 'utf8') > maxBodyBytes) {
    throw new AuthError(400, 'AUTH_INVALID_INPUT', 'Data masuk belum lengkap. Silakan periksa kembali isianmu.');
  }
}
function credentials(body, register = false) {
  const allowed = new Set(['email', 'password', 'turnstileToken', 'deviceKey']);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = body.password;
  if (Object.keys(body).some(key => !allowed.has(key)) || email.length > 254 ||
      !/^[^\s@<>(),;:\[\]\\]+@[^\s@<>(),;:\[\]\\]+\.[^\s@<>(),;:\[\]\\]+$/.test(email) ||
      typeof password !== 'string' || !password.length || password.length > 4096) {
    throw new AuthError(400, 'AUTH_INVALID_INPUT', 'Isi alamat email dan kata sandi akun Zutify yang valid.');
  }
  if (register && (password.length < 8 || password.length > 128)) {
    throw new AuthError(400, 'AUTH_WEAK_PASSWORD', 'Buat kata sandi baru sepanjang 8–128 karakter. Jangan gunakan kata sandi Gmail.');
  }
  return { email, password };
}
// One canonical, platform-scoped IP policy for auth and ordinary API limits.
const { clientIp } = require('../security/network');
async function verifyTurnstile(config, token, ip, { fetchImpl = fetch, now = Date.now } = {}) {
  if (typeof token !== 'string' || !/^[\x21-\x7e]{1,2048}$/.test(token)) throw new AuthError(403, 'TURNSTILE_REQUIRED', 'Selesaikan verifikasi bukan robot terlebih dahulu.');
  let response, data;
  try {
    response = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ secret: config.turnstileSecret, response: token, ...(ip !== 'unknown' ? { remoteip: ip } : {}) }),
    });
    if (!response.ok) throw new Error('upstream');
    data = await response.json();
  } catch { throw new AuthError(503, 'TURNSTILE_UNAVAILABLE', 'Verifikasi bukan robot belum tersedia. Coba lagi sebentar.'); }
  const at = Date.parse(data.challenge_ts);
  if (data.success !== true || data.action !== 'login' || !config.hostnames.includes(data.hostname) ||
      !Number.isFinite(at) || now() - at > 300000 || at - now() > 30000) {
    throw new AuthError(403, 'TURNSTILE_FAILED', 'Verifikasi bukan robot gagal atau kedaluwarsa. Silakan ulangi.');
  }
}

module.exports = { AuthError, unavailable, fingerprint, opaque, safeEqual, cookies, cookieNames, cookieOptions, noStore, csrfToken, validateMutation, credentials, clientIp, verifyTurnstile };
