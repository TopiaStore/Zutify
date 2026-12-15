'use strict';

// Web configuration is public; the owner supplied it. Analytics is deliberately
// not initialized. Admin credentials, CAPTCHA secrets and abuse HMACs stay here.
const firebase = require('./firebase-public.json');
// The owner-confirmed Sitekey is public and may live in source. Never put the
// Turnstile Secret key or Firebase Admin credentials in this JSON or client code.
const turnstile = require('./turnstile-public.json');

const PRODUCTION_ORIGINS = [
  'https://zutify-pi.vercel.app',
];

function readConfig(env = process.env) {
  const flag = String(env.AUTH_REQUIRED || '').trim().toLowerCase();
  // Staging the integration must not lock the existing public deployment.
  // Once explicitly enabled, incomplete/invalid configuration FAILS CLOSED.
  const required = !['', '0', 'false'].includes(flag);
  const issues = [];
  if (!['', '0', 'false', '1', 'true'].includes(flag)) issues.push('AUTH_REQUIRED');
  let origins = [];
  try {
    const configured = String(env.AUTH_ALLOWED_ORIGINS || PRODUCTION_ORIGINS.join(',')).split(',').map(value => {
      const url = new URL(value.trim());
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
          (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))) throw new Error('origin');
      return url.origin;
    });
    const extra = [...(configured.includes('https://zutify-pi.vercel.app') ? PRODUCTION_ORIGINS : [])];
    const prodHost = String(env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
    if (prodHost && /^[a-z0-9.-]+$/i.test(prodHost)) {
      try { extra.push(new URL(`https://${prodHost}`).origin); } catch {                                      }
    }
    origins = [...new Set([...configured, ...extra])];
  } catch { issues.push('AUTH_ALLOWED_ORIGINS'); }
  if (!origins.length) issues.push('AUTH_ALLOWED_ORIGINS');
  // Optional environment override; an explicitly blank/invalid override is
  // still an error rather than a silent fallback to a different widget.
  // TURNSTILE_ENABLED=false disables client/server CAPTCHA when a new custom
  // domain has not yet been added to the Cloudflare Turnstile widget allowlist.
  const turnstileFlag = String(env.TURNSTILE_ENABLED || '').trim().toLowerCase();
  if (!['', '0', 'false', '1', 'true'].includes(turnstileFlag)) issues.push('TURNSTILE_ENABLED');
  const turnstileEnabled = !['0', 'false'].includes(turnstileFlag);
  const siteKey = turnstileEnabled ? String(env.TURNSTILE_SITE_KEY ?? turnstile.siteKey).trim() : '';
  const turnstileSecret = String(env.TURNSTILE_SECRET_KEY || '').trim();
  if (turnstileEnabled) {
    if (!siteKey || /^[123]x0{8,}/i.test(siteKey)) issues.push('TURNSTILE_SITE_KEY');
    if (turnstileSecret.length < 20 || /^[123]x0{8,}/i.test(turnstileSecret)) issues.push('TURNSTILE_SECRET_KEY');
  }
  const abuseSecret = String(env.AUTH_ABUSE_SECRET || '').trim();
  if (abuseSecret.length < 32) issues.push('AUTH_ABUSE_SECRET');
  let account = null;
  try {
    account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON || 'null');
    if (account?.project_id !== firebase.projectId ||
        !/^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$/.test(account?.client_email || '') ||
        !String(account?.private_key || '').includes('-----BEGIN PRIVATE KEY-----')) throw new Error('account');
  } catch { account = null; }
  if (!account) issues.push('FIREBASE_SERVICE_ACCOUNT_JSON');
  // Emulator/test credentials must never turn on a real production deployment.
  if (env.FIREBASE_AUTH_EMULATOR_HOST || env.FIRESTORE_EMULATOR_HOST) issues.push('EMULATOR_NOT_ALLOWED');
  const secure = origins.every(value => value.startsWith('https:'));
  if (env.VERCEL && !secure) issues.push('HTTPS_REQUIRED');
  return Object.freeze({
    required, ready: issues.length === 0, issues: [...new Set(issues)],
    origins, hostnames: origins.map(value => new URL(value).hostname), secure,
    siteKey, turnstileSecret, turnstileEnabled, abuseSecret, account, firebase,
    // The owner now requests end-user Google sign-in as well as passwords.
    // The existing google.com provider/domain was read back as enabled.
    googleEnabled: true,
    // Firebase session cookies support at most 14 days; reopening a browser
    // within that time keeps the same account without storing the password.
    sessionMs: 14 * 24 * 60 * 60 * 1000,
    // Kunci perangkat (anti-scraping): sesi diikat ke kunci WebCrypto browser
    // dan tiap permintaan API data wajib membawa bukti tanda tangan.
    // Matikan sementara hanya lewat AUTH_DEVICE_BINDING=0.
    deviceBinding: !['0', 'false'].includes(String(env.AUTH_DEVICE_BINDING || '').trim().toLowerCase()),
  });
}

module.exports = { readConfig };
