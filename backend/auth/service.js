'use strict';
const express = require('express');
const onHeaders = require('on-headers');
const S = require('./security');
const { clearPlaybackCookie } = require('../lib/playback-ticket');
const D = require('../security/device');

const invalidSession = error => /^auth\/(?:argument-error|invalid-argument|invalid-session-cookie|session-cookie-expired|session-cookie-revoked|user-disabled|user-not-found|id-token-expired|invalid-id-token)$/.test(error?.code || '');
function googlePhoto(value) {
  if (typeof value !== 'string' || value.length > 2048) return '';
  try { const u=new URL(value);return u.protocol==='https:' && /^lh[3-6]\.googleusercontent\.com$/.test(u.hostname) && !u.username && !u.password && !u.port && !u.hash ? u.href : ''; } catch { return ''; }
}
const profile = token => ({ uid: token.uid || token.sub, email: String(token.email || ''),
  displayName: String(token.name || token.email?.split('@')[0] || 'Pendengar').slice(0, 80),
  emailVerified: token.email_verified === true, photoURL: googlePhoto(token.picture),
  provider: token.firebase?.sign_in_provider === 'google.com' ? 'google.com' : 'password',
});
function createAuthService({ config, identity, store, verifyCaptcha, now = Date.now }) {
  const settings = () => typeof config === 'function' ? config() : config;
  const services = current => ({ identity: typeof identity === 'function' ? identity(current) : identity,
    store: typeof store === 'function' ? store(current) : store });
  const ready = current => { if (!current.ready) throw new S.AuthError(503, 'AUTH_NOT_CONFIGURED', 'Fitur akun sedang disiapkan sebentar. Koleksi lamamu tetap aman.'); };
  const fail = (res, error) => {
    S.noStore(res);const safe = error instanceof S.AuthError ? error : S.unavailable();
    if (safe.retryAfter) res.setHeader('Retry-After', String(safe.retryAfter));
    if (safe.status === 405) res.setHeader('Allow', 'POST');
    return res.status(safe.status).json({ status: false, code: safe.code, message: safe.message, now: now() });
  };
  async function diagnostic(current, flow, stage, error) {
    // Keep only the most recent server failure, never an email/UID/IP, request
    // body, exception message, password, ID token, CAPTCHA token or cookie.
    if (error instanceof S.AuthError && !['AUTH_UNAVAILABLE', 'AUTH_PROVIDER_NOT_READY'].includes(error.code)) return;
    const code = String(error?.code || 'UNKNOWN');
    const safe = /^[a-zA-Z0-9_/-]{1,80}$/.test(code) ? code : 'UNKNOWN';
    try { await services(current).store.recordFailure?.({ flow, stage, code: safe, at: now() }); } catch {                                               }
  }
  async function session(req, current) {
    const value = S.cookies(req)[S.cookieNames(current).session];if (!value || value.length > 4096) return null;
    const { identity, store } = services(current);
    try {
      const token = await identity.verifySessionCookie(value);
      if (!(token.uid || token.sub) || !Number.isFinite(token.exp) || token.exp * 1000 <= now()) return null;
      const key = S.fingerprint(current.abuseSecret, 'session', value);
      const active = await store.sessionActive(key, token.uid || token.sub, now());
      if (!active) return null;
      const device = active && typeof active === 'object' && active.device && D.parseJwk(active.device.jwk) ? { kid: String(active.device.kid || ''), jwk: D.parseJwk(active.device.jwk) } : null;
      return { user: profile(token), expiresAt: token.exp * 1000, device };
    } catch (error) { if (invalidSession(error)) return null;await diagnostic(current, 'bootstrap', 'verify-session', error);throw error; }
  }
  // Pemeriksaan kunci perangkat: sesi harus terikat kunci DAN permintaan
  // membawa bukti tanda tangan yang cocok (kecuali rute yang dikecualikan).
  function deviceCheck(req, current, active, { proof = true } = {}) {
    if (!current.deviceBinding) return null;
    if (!active.device) return new S.AuthError(401, 'AUTH_DEVICE_REQUIRED', 'Silakan masuk sekali lagi agar akunmu tetap tersimpan aman di perangkat ini.');
    if (!proof) return null;
    if (req.deviceVerified === active.device.kid) return null;
    const result = D.verifyProof(req, active.device.jwk, { now: now() });
    if (!result.ok) return new S.AuthError(401, result.code, 'Sesi di perangkat ini perlu disegarkan. Silakan masuk kembali untuk melanjutkan.');
    req.deviceVerified = active.device.kid;
    return null;
  }
  async function authenticate(req, options = {}) {
    const current = settings();ready(current);
    const active = req.auth || await session(req, current);
    if (!active) throw new S.AuthError(401, 'AUTH_REQUIRED', 'Silakan masuk untuk membuka akun dan memutar musik.');
    const problem = deviceCheck(req, current, active, options);
    if (problem) throw problem;
    return active;
  }
  function deviceFromBody(current, body) {
    if (!current.deviceBinding) return null;
    const jwk = D.parseJwk(body?.deviceKey);
    if (!jwk) throw new S.AuthError(400, 'AUTH_DEVICE_REQUIRED', 'Browser ini belum siap menyimpan sesi. Muat ulang halaman atau gunakan browser utama seperti Chrome atau Safari.');
    return { kid: D.thumbprint(jwk), jwk };
  }
  const publicSession = active => active ? { user: active.user, expiresAt: active.expiresAt } : null;
  async function status(req, res) {
    const current = settings();S.noStore(res);const csrf = S.csrfToken(req, res, current);
    let runtimeReady = false;
    if (current.ready) {
      try { const adapter = services(current).identity;if (typeof adapter.prepare === 'function') { await adapter.prepare();runtimeReady = true; } }
      catch (error) { await diagnostic(current, 'bootstrap', 'load-runtime', error);return fail(res, error); }
    }
    const captchaRequired = current.turnstileEnabled !== false;
    const base = { status: true, required: current.required, ready: current.ready, runtimeReady, authenticated: false, now: now(),
      csrfToken: csrf, turnstileSiteKey: captchaRequired ? (current.siteKey || '') : '',
      ...(captchaRequired ? {} : { captchaRequired: false }),
      provider: 'firebase',
      methods: current.googleEnabled ? ['google', 'password'] : ['password'],
      setupRequired: current.required && !current.ready, ...(!current.required ? { mode: 'public' } : {}) };
    if (!current.required && !S.cookies(req)[S.cookieNames(current).session]) return res.json(base);
    if (!current.ready) return res.json(base);
    try {
      const active = await session(req, current);
      if (!active) { res.clearCookie(S.cookieNames(current).session, S.cookieOptions(current));return res.json(base); }
      const problem = deviceCheck(req, current, active);
      if (problem) return res.json({ ...base, deviceBinding: true, code: problem.code });
      return res.json({ ...base, authenticated: true, deviceBinding: current.deviceBinding, ...publicSession(active) });
    } catch (error) { return fail(res, error); }
  }
  async function login(req, res, register = false, google = false) {
    const current = settings(), flow = google ? 'google' : register ? 'register' : 'password';let stage = 'validate';
    S.noStore(res);
    try {
      ready(current);S.validateMutation(req, current);
      if (google && !current.googleEnabled) throw new S.AuthError(503, 'AUTH_PROVIDER_NOT_READY', 'Login Google belum tersedia.');
      const credentials = google ? null : S.credentials(req.body, register);
      const device = deviceFromBody(current, req.body);
      if (google && (typeof req.body?.idToken !== 'string' || req.body.idToken.length < 32 || req.body.idToken.length > 8192)) throw new S.AuthError(400, 'AUTH_TOKEN_REQUIRED', 'Selesaikan masuk melalui Google terlebih dahulu.');
      const { identity, store } = services(current), ip = S.clientIp(req);
      stage = 'rate';await store.rate(S.fingerprint(current.abuseSecret, register ? 'register-ip' : 'login-ip', ip), register ? 5 : 30, 900000, now());
      if (credentials) await store.rate(S.fingerprint(current.abuseSecret, 'email', credentials.email), 10, 900000, now());
      if (current.turnstileEnabled !== false) {
        stage = 'captcha';const token = req.body.turnstileToken;await verifyCaptcha(current, token, ip);
        await store.consumeCaptcha(S.fingerprint(current.abuseSecret, 'turnstile', token), now());
      }
      stage = 'password';const idToken = google ? req.body.idToken : await identity.password(credentials.email, credentials.password, register);
      stage = 'verify-identity';let decoded;
      try { decoded = await identity.verifyIdToken(idToken); }
      catch (error) { if (google && invalidSession(error)) throw new S.AuthError(401, 'AUTH_INVALID_CREDENTIALS', 'Sesi Google tidak valid atau kedaluwarsa. Silakan masuk lagi.');throw error; }
      const provider = google ? 'google.com' : 'password';
      if (!(decoded.uid || decoded.sub) || decoded.firebase?.sign_in_provider !== provider ||
          !decoded.email || (!google && String(decoded.email).toLowerCase() !== credentials.email) ||
          (google && decoded.email_verified !== true) || !Number.isFinite(decoded.auth_time) ||
          now() / 1000 - decoded.auth_time > 300 || decoded.auth_time - now() / 1000 > 30) throw new S.AuthError(401, 'AUTH_INVALID_CREDENTIALS', 'Identitas masuk tidak valid. Silakan masuk lagi.');
      if (google) await store.rate(S.fingerprint(current.abuseSecret, 'email', String(decoded.email).toLowerCase()), 10, 900000, now());
      stage = 'create-session';const cookie = await identity.createSessionCookie(idToken, current.sessionMs), until = now() + current.sessionMs;
      stage = 'register-session';await store.putSession(S.fingerprint(current.abuseSecret, 'session', cookie), decoded.uid || decoded.sub, until, now(), provider, device);
      const old = S.cookies(req)[S.cookieNames(current).session];
      if (old && old !== cookie) await store.removeSession(S.fingerprint(current.abuseSecret, 'session', old));
      clearPlaybackCookie(res, current.secure);
      res.cookie(S.cookieNames(current).session, cookie, S.cookieOptions(current, current.sessionMs));
      res.clearCookie(S.cookieNames(current).csrf, { ...S.cookieOptions(current), sameSite: 'strict' });
      return res.json({ status: true, required: current.required, authenticated: true, user: profile(decoded), expiresAt: until, now: now() });
    } catch (error) { await diagnostic(current, flow, stage, error);return fail(res, error); }
    finally { if (req.body && typeof req.body === 'object') { delete req.body.password;delete req.body.turnstileToken;delete req.body.idToken; } }
  }
  async function setPassword(req, res) {
    const current = settings();let stage = 'validate', updated = false;
    S.noStore(res);
    try {
      ready(current);S.validateMutation(req, current);
      const active = await authenticate(req), { identity, store } = services(current), body = req.body;
      if (Object.keys(body).some(key => !['newPassword', 'currentPassword', 'idToken', 'turnstileToken'].includes(key))) throw new S.AuthError(400, 'AUTH_BAD_UPDATE', 'Perubahan kata sandi tidak valid.');
      // UID and email always come from the verified session, never the form.
      const next = S.credentials({ email: active.user.email, password: body.newPassword }, true);
      const hasToken = typeof body.idToken === 'string' && body.idToken.length >= 32 && body.idToken.length <= 8192;
      const hasPassword = typeof body.currentPassword === 'string' && body.currentPassword.length > 0 && body.currentPassword.length <= 4096;
      if (hasToken === hasPassword || (hasToken && Object.hasOwn(body, 'currentPassword')) || (hasPassword && Object.hasOwn(body, 'idToken'))) throw new S.AuthError(400, 'AUTH_REAUTH_REQUIRED', 'Verifikasi ulang akun yang sama sebelum mengatur kata sandi.');
      if (hasToken && !current.googleEnabled) throw new S.AuthError(503, 'AUTH_PROVIDER_NOT_READY', 'Verifikasi Google belum tersedia.');
      stage = 'rate';await store.rate(S.fingerprint(current.abuseSecret, 'password-change', active.user.uid), 5, 900000, now());
      if (current.turnstileEnabled !== false) {
        stage = 'captcha';await verifyCaptcha(current, body.turnstileToken, S.clientIp(req));
        await store.consumeCaptcha(S.fingerprint(current.abuseSecret, 'turnstile', body.turnstileToken), now());
      }
      stage = 'password-identity';const token = hasToken ? body.idToken : await identity.password(active.user.email, body.currentPassword, false);let proof;
      try { proof = await identity.verifyIdToken(token); }
      catch (error) { if (invalidSession(error)) throw new S.AuthError(401, 'AUTH_REAUTH_FAILED', 'Verifikasi akun tidak valid atau kedaluwarsa. Silakan ulangi.');throw error; }
      const provider = hasToken ? 'google.com' : 'password';
      if ((proof.uid || proof.sub) !== active.user.uid || proof.firebase?.sign_in_provider !== provider ||
          String(proof.email || '').toLowerCase() !== active.user.email.toLowerCase() || (hasToken && proof.email_verified !== true) ||
          !Number.isFinite(proof.auth_time) || now() / 1000 - proof.auth_time > 300 || proof.auth_time - now() / 1000 > 30) throw new S.AuthError(401, 'AUTH_REAUTH_MISMATCH', 'Pilih dan verifikasi akun yang sama dengan akun yang sedang masuk.');
      stage = 'update-password';await identity.setPassword(active.user.uid, next.password);updated = true;
      // Password updates can revoke old credentials. Reauthenticate the NEW
      // password and mint a fresh server session on the SAME Firebase UID.
      // The Google provider, account metadata and offline namespaces stay put.
      stage = 'refresh-password-session';const idToken = await identity.password(active.user.email, next.password, false), decoded = await identity.verifyIdToken(idToken);
      if ((decoded.uid || decoded.sub) !== active.user.uid || decoded.firebase?.sign_in_provider !== 'password' ||
          String(decoded.email || '').toLowerCase() !== active.user.email.toLowerCase() || !Number.isFinite(decoded.auth_time) ||
          now() / 1000 - decoded.auth_time > 300 || decoded.auth_time - now() / 1000 > 30) throw new Error('Password session identity mismatch');
      stage = 'create-session';const cookie = await identity.createSessionCookie(idToken, current.sessionMs), until = now() + current.sessionMs;
      stage = 'register-session';await store.putSession(S.fingerprint(current.abuseSecret, 'session', cookie), active.user.uid, until, now(), 'password', active.device || null);
      const old = S.cookies(req)[S.cookieNames(current).session];
      if (old && old !== cookie) await store.removeSession(S.fingerprint(current.abuseSecret, 'session', old));
      clearPlaybackCookie(res, current.secure);
      res.cookie(S.cookieNames(current).session, cookie, S.cookieOptions(current, current.sessionMs));
      res.clearCookie(S.cookieNames(current).csrf, { ...S.cookieOptions(current), sameSite: 'strict' });
      return res.json({ status: true, authenticated: true, passwordEnabled: true, user: profile(decoded), expiresAt: until, now: now() });
    } catch (error) {
      await diagnostic(current, 'password', stage, error);
      if (updated) {
        res.clearCookie(S.cookieNames(current).session, S.cookieOptions(current));
        return fail(res, new S.AuthError(503, 'AUTH_PASSWORD_UPDATED_LOGIN_REQUIRED', 'Kata sandi sudah disimpan. Masuk kembali dengan email dan kata sandi baru.'));
      }
      return fail(res, error);
    } finally {
      if (req.body && typeof req.body === 'object') for (const key of ['newPassword', 'currentPassword', 'idToken', 'turnstileToken']) delete req.body[key];
    }
  }
  async function logout(req, res) {
    const current = settings();S.noStore(res);
    try {
      S.validateMutation(req, current);const value = S.cookies(req)[S.cookieNames(current).session];
      if (value && current.ready) await services(current).store.removeSession(S.fingerprint(current.abuseSecret, 'session', value));
      res.clearCookie(S.cookieNames(current).session, S.cookieOptions(current));
      clearPlaybackCookie(res, current.secure);
      res.clearCookie(S.cookieNames(current).csrf, { ...S.cookieOptions(current), sameSite: 'strict' });
      return res.json({ status: true, authenticated: false });
    } catch (error) { return fail(res, error); }
  }
  const router = express.Router();router.get('/bootstrap', status);
  router.all('/login', (req, res) => login(req, res, false));router.all('/register', (req, res) => login(req, res, true));
  router.all('/google', (req, res) => login(req, res, false, true));router.all('/password', setPassword);router.all('/logout', logout);
  router.use((req, res) => fail(res, new S.AuthError(404, 'AUTH_NOT_FOUND', 'Menu akun yang diminta tidak ditemukan.')));
  return {
    router, required: () => settings().required, authenticate, config: settings, accountStore: () => services(settings()).store,
    async guard(req, res, options = {}) {
      const current = settings();
      if (!current.required || req.path === '/status' || req.path === '/artwork' || req.path === '/session' || req.path.startsWith('/auth/')) return false;
      try {
        req.auth = await authenticate(req, options);S.noStore(res);
        onHeaders(res, function privateResponse() { this.setHeader('Cache-Control', 'private, no-store');this.setHeader('CDN-Cache-Control', 'no-store');this.setHeader('Vercel-CDN-Cache-Control', 'no-store');this.removeHeader('ETag'); });
        return false;
      } catch (error) { fail(res, error);return true; }
    },
    async compatibilitySession(req, res, publicHandler) {
      if (!settings().required) return publicHandler(req, res);
      if (!['GET', 'POST'].includes(req.method)) return fail(res, new S.AuthError(405, 'METHOD_NOT_ALLOWED', 'Gunakan GET atau POST.'));
      return status(req, res);
    },
  };
}
module.exports = { createAuthService };
