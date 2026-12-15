'use strict';

// The app-level Firebase gate, when enabled, validates login before this ticket.
// This separate short-lived HMAC still binds audio to a source from /api/ytplay.
const crypto = require('node:crypto');
const { cookies, opaque } = require('../auth/security');

// Fallback: bila SERVER_APP_SECRET belum dipasang, pakai secret acak per
// proses server. Tiket tetap ditandatangani & diverifikasi di proses yang
// sama, jadi pemutaran audio jalan tanpa konfigurasi tambahan. Untuk
// deployment multi-instance, tetap disarankan memasang SERVER_APP_SECRET.
let ephemeral = '';

function configured() {
  return true;
}

function secret() {
  const fromEnv = String(process.env.SERVER_APP_SECRET || '').trim();
  if (fromEnv.length >= 32) return fromEnv;
  const fromAudio = String(process.env.AUDIO_TICKET_SECRET || '').trim();
  if (fromAudio.length >= 32) return fromAudio;
  if (!ephemeral) ephemeral = crypto.randomBytes(32).toString('hex');
  return ephemeral;
}

function sign(target, ttl = 600, audience = '') {
  if (!target || typeof target !== 'string' || target.length > 8000) throw new Error('Invalid audio target');
  const exp = Math.floor(Date.now() / 1000) + Math.min(Math.max(ttl, 30), 900);
  const ticket = crypto.createHmac('sha256', secret()).update(`${audience ? 'browser-v1\n' + audience + '\n' : ''}${target}\n${exp}`).digest('hex');
  return { ticket, exp };
}

function verify(target, ticket, exp, audience = '') {
  const expiration = Number(exp);
  const now = Math.floor(Date.now() / 1000);
  if (!configured() || !target || typeof target !== 'string' || target.length > 8000 ||
      !Number.isInteger(expiration) || expiration < now || expiration > now + 900 ||
      !/^[a-f0-9]{64}$/i.test(String(ticket))) return false;
  const expected = crypto.createHmac('sha256', secret()).update(`${audience ? 'browser-v1\n' + audience + '\n' : ''}${target}\n${expiration}`).digest();
  try { return crypto.timingSafeEqual(Buffer.from(ticket, 'hex'), expected); }
  catch (_) { return false; }
}

function cookieName(secure) { return secure ? '__Host-rm_media' : 'rm_media'; }
function secureRequest(req) { return process.env.VERCEL === '1' || req.socket?.encrypted === true; }
function audience(req) {
  const value = cookies(req)[cookieName(secureRequest(req))];
  return /^[A-Za-z0-9_-]{43}$/.test(value || '') ? value : '';
}
function issueForRequest(req, res, target, ttl = 600) {
  // A copied URL alone no longer grants playback from another browser. No IP
  // binding: moving between Wi-Fi/mobile must not stop a legitimate listener.
  const secure = secureRequest(req);
  const csrf = cookies(req)[secure ? '__Host-rm_csrf' : 'rm_csrf'];
  // Concurrent first-song/download requests already share bootstrap's nonce.
  // Derive (do not expose/reuse) a stable opaque initial value so last-response
  // cookie ordering cannot invalidate the other response's freshly signed URL.
  const initial = /^[A-Za-z0-9_-]{43}$/.test(csrf || '') ? crypto.createHmac('sha256', secret()).update('media-bootstrap-v1\n' + csrf).digest('base64url') : opaque();
  const value = audience(req) || initial;
  res.cookie(cookieName(secure), value, { path: '/', httpOnly: true, secure, sameSite: 'strict', maxAge: 86400000 });
  res.vary('Cookie');res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('CDN-Cache-Control', 'no-store');res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  return sign(target, ttl, value);
}
function verifyForRequest(req, target, ticket, exp) {
  const value = audience(req);
  return !!value && verify(target, ticket, exp, value);
}
function clearPlaybackCookie(res, secure) {
  res.clearCookie(cookieName(secure), { path: '/', httpOnly: true, secure, sameSite: 'strict' });
}
module.exports = { configured, sign, verify, issueForRequest, verifyForRequest, clearPlaybackCookie, cookieName };
