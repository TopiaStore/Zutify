'use strict';
// Kunci perangkat (device binding) — bukti kepemilikan ala DPoP.
//
// Browser membuat pasangan kunci ECDSA P-256 yang TIDAK bisa diekspor
// (WebCrypto `extractable: false`, disimpan di IndexedDB). Kunci publiknya
// dikirim saat login dan diikat ke sesi. Setiap permintaan API data wajib
// membawa header `X-RM-Proof`: JWS ES256 berisi metode, path+query, waktu,
// nonce, dan hash isi POST. Menyalin cookie sesi dari browser saja tidak
// cukup lagi: tanpa kunci privat di browser itu, server menolak.
//
// Ini bukan jaminan mutlak (otomasi browser sungguhan tetap bisa), tetapi
// menutup wrapper HTTP biasa (axios/fetch/curl) yang hanya membawa cookie.
const crypto = require('node:crypto');

const B64URL_32 = /^[A-Za-z0-9_-]{43}$/;
const JTI = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_HEADER = 2048;
const SKEW_MS = 120000;
const seen = new Map(); // jti → kedaluwarsa; cache anti-replay per instance (best effort)

function parseJwk(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { kty, crv, x, y } = value;
  if (kty !== 'EC' || crv !== 'P-256' || !B64URL_32.test(String(x || '')) || !B64URL_32.test(String(y || ''))) return null;
  if (Object.hasOwn(value, 'd')) return null;
  const jwk = { kty: 'EC', crv: 'P-256', x, y };
  try { crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch { return null; }
  return jwk;
}
// RFC 7638: anggota wajib EC diurutkan leksikal → crv, kty, x, y.
function thumbprint(jwk) {
  return crypto.createHash('sha256').update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y })).digest('base64url');
}
function bodyHash(buffer) { return crypto.createHash('sha256').update(buffer).digest('base64url'); }

// Bentuk kanonik URL: path + parameter kueri terurut (tanpa `path` sisipan
// rewrite Vercel). Klien menghitung bentuk yang sama dari URL yang di-fetch.
function canonicalTarget(input) {
  let url;
  try { url = new URL(String(input || '/'), 'http://rm.local'); } catch { return ''; }
  const pairs = [...url.searchParams.entries()].filter(([key]) => key !== 'path').sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  const query = pairs.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
  return url.pathname + (query ? `?${query}` : '');
}
function decodeSegment(segment) {
  if (typeof segment !== 'string' || !segment || !/^[A-Za-z0-9_-]+$/.test(segment)) return null;
  try { return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')); } catch { return null; }
}
function remember(jti, until) {
  if (seen.size > 5000) { const cutoff = Date.now(); for (const [key, expiry] of seen) { if (expiry <= cutoff) seen.delete(key); if (seen.size <= 2500) break; } }
  if (seen.size > 5000) seen.clear();
  seen.set(jti, until);
}
   
                                                           
                                            
   
function verifyProof(req, jwk, { now = Date.now(), skewMs = SKEW_MS } = {}) {
  const header = req.headers['x-rm-proof'];
  if (typeof header !== 'string' || !header) return { ok: false, code: 'AUTH_DEVICE_PROOF_REQUIRED' };
  if (header.length > MAX_HEADER) return { ok: false, code: 'AUTH_DEVICE_PROOF_INVALID' };
  const parts = header.split('.');
  if (parts.length !== 3) return { ok: false, code: 'AUTH_DEVICE_PROOF_INVALID' };
  const head = decodeSegment(parts[0]), payload = decodeSegment(parts[1]);
  if (!head || head.alg !== 'ES256' || head.typ !== 'rm-proof+jwt' || !payload || typeof payload !== 'object') return { ok: false, code: 'AUTH_DEVICE_PROOF_INVALID' };
  if (payload.htm !== req.method) return { ok: false, code: 'AUTH_DEVICE_PROOF_INVALID' };
  if (typeof payload.htu !== 'string' || payload.htu !== canonicalTarget(req.originalUrl || req.url)) return { ok: false, code: 'AUTH_DEVICE_PROOF_INVALID' };
  if (!Number.isFinite(payload.iat) || Math.abs(now - payload.iat * 1000) > skewMs) return { ok: false, code: 'AUTH_DEVICE_PROOF_STALE' };
  if (!JTI.test(String(payload.jti || ''))) return { ok: false, code: 'AUTH_DEVICE_PROOF_INVALID' };
  const expectedBody = req.rawBodyHash || (Buffer.isBuffer(req.rawBody) ? bodyHash(req.rawBody) : '');
  if ((payload.bh || '') !== expectedBody) return { ok: false, code: 'AUTH_DEVICE_PROOF_INVALID' };
  let key;
  try { key = crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch { return { ok: false, code: 'AUTH_DEVICE_PROOF_INVALID' }; }
  const signature = Buffer.from(parts[2], 'base64url');
  if (signature.length !== 64) return { ok: false, code: 'AUTH_DEVICE_PROOF_INVALID' };
  let valid = false;
  try { valid = crypto.verify('sha256', Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'), { key, dsaEncoding: 'ieee-p1363' }, signature); } catch { valid = false; }
  if (!valid) return { ok: false, code: 'AUTH_DEVICE_PROOF_INVALID' };
  const replayKey = `${payload.jti}:${thumbprint(jwk)}`;
  if (seen.has(replayKey) && seen.get(replayKey) > now) return { ok: false, code: 'AUTH_DEVICE_PROOF_REPLAYED' };
  remember(replayKey, now + skewMs);
  return { ok: true };
}
function captureBodyHash(req, res, buffer) { if (buffer && buffer.length) req.rawBodyHash = bodyHash(buffer); }
function resetReplayCache() { seen.clear(); }
module.exports = { parseJwk, thumbprint, canonicalTarget, verifyProof, captureBodyHash, bodyHash, resetReplayCache };
