'use strict';
const { AuthError, unavailable } = require('./security');

// This server adapter uses the Admin SDK only. The separate Google browser
// module uses memory-only Firebase Auth, no Analytics or Gmail/Drive scopes.
// Password REST refresh tokens are discarded, never returned by this adapter.
function createIdentity(config, { fetchImpl = fetch, adminAuth } = {}) {
  let auth = adminAuth;
  const get = () => {
    if (!auth) {
      const { initializeApp, getApps, cert } = require('firebase-admin/app');
      const { getAuth } = require('firebase-admin/auth');
      const name = 'rikimusicfy-private-auth';
      const app = getApps().find(item => item.name === name) || initializeApp({
        projectId: config.firebase.projectId,
        credential: cert({ ...config.account, private_key: config.account.private_key.replace(/\\n/g, '\n') }),
      }, name);
      auth = getAuth(app);
    }
    return auth;
  };
  return {
    // Bootstrap preflights the actual verifier, not just environment strings.
    prepare() { get(); },
    async password(email, password, register) {
      let response, data;
      try {
        response = await fetchImpl(`https://identitytoolkit.googleapis.com/v1/accounts:${register ? 'signUp' : 'signInWithPassword'}?key=${encodeURIComponent(config.firebase.apiKey)}`, {
          method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(12000),
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true }),
        });
        data = await response.json();
      } catch { throw unavailable(); }
      if (!response.ok) {
        const code = String(data?.error?.message || '').split(' : ')[0];
        if (['TOO_MANY_ATTEMPTS_TRY_LATER', 'QUOTA_EXCEEDED'].includes(code)) throw new AuthError(429, 'AUTH_RATE_LIMITED', 'Terlalu banyak percobaan masuk. Coba lagi nanti.', 900);
        if (['OPERATION_NOT_ALLOWED', 'PASSWORD_LOGIN_DISABLED', 'CONFIGURATION_NOT_FOUND', 'API_KEY_INVALID'].includes(code)) throw new AuthError(503, 'AUTH_PROVIDER_NOT_READY', 'Login email belum diaktifkan oleh pemilik aplikasi.');
        if (code === 'WEAK_PASSWORD' || code === 'PASSWORD_DOES_NOT_MEET_REQUIREMENTS') throw new AuthError(400, 'AUTH_WEAK_PASSWORD', 'Kata sandi belum memenuhi kebijakan keamanan akun.');
        if (register) throw new AuthError(400, 'AUTH_REGISTRATION_FAILED', 'Akun belum dapat dibuat. Jika pernah masuk lewat Google, gunakan tombol Google; kata sandi email dapat diatur dari Profil.');
        throw new AuthError(401, 'AUTH_INVALID_CREDENTIALS', 'Email atau kata sandi belum cocok. Jika akun dibuat lewat Google, gunakan tombol Google lalu atur kata sandi di Profil.');
      }
      if (typeof data.idToken !== 'string' || data.idToken.length > 8192) throw unavailable();
      // Intentionally discard refreshToken and all other upstream payload fields.
      return data.idToken;
    },
    setPassword(uid, password) { return get().updateUser(uid, { password }); },
    verifyIdToken(token) { return get().verifyIdToken(token, true); },
    createSessionCookie(token, expiresIn) { return get().createSessionCookie(token, { expiresIn }); },
    verifySessionCookie(token) { return get().verifySessionCookie(token, true); },
  };
}

function createStore(config, { database } = {}) {
  let db = database;
  function get() {
    if (!db) {
      const { initializeApp, getApps, cert } = require('firebase-admin/app');
      const { getFirestore } = require('firebase-admin/firestore');
      const name = 'rikimusicfy-private-auth';
      const app = getApps().find(item => item.name === name) || initializeApp({ projectId: config.firebase.projectId,
        credential: cert({ ...config.account, private_key: config.account.private_key.replace(/\\n/g, '\n') }) }, name);
      db = getFirestore(app);
    }
    return db;
  }
  const ref = (collection, key) => get().collection(`_rikimusicfy_auth_${collection}`).doc(key);
  return {
    // Firestore transactions, not instance-local maps: limits and CAPTCHA
    // replay protection remain atomic across Vercel processes and regions.
    async rate(key, maximum, windowMs, now) {
      return get().runTransaction(async transaction => {
        const document = ref('rates', key), record = await transaction.get(document), old = record.data();
        const fresh = !record.exists || old.until <= now;
        const value = fresh ? { count: 1, until: now + windowMs } : { count: old.count + 1, until: old.until };
        if (value.count > maximum) throw new AuthError(429, 'AUTH_RATE_LIMITED', 'Terlalu banyak percobaan masuk. Coba lagi nanti.', Math.max(1, Math.ceil((value.until - now) / 1000)));
        transaction.set(document, { ...value, expiresAt: new Date(value.until + 86400000) });
      });
    },
    async consumeCaptcha(key, now) {
      return get().runTransaction(async transaction => {
        const document = ref('turnstile', key), record = await transaction.get(document);
        if (record.exists) throw new AuthError(403, 'TURNSTILE_REUSED', 'Verifikasi sudah digunakan. Silakan ulangi.');
        transaction.set(document, { expiresAt: new Date(now + 86400000) });
      });
    },
    async putSession(key, uid, until, now, provider = 'password', device = null) { await ref('sessions', key).set({ uid, until, provider, createdAt: new Date(now), expiresAt: new Date(until), ...(device ? { device } : {}) }); },
    async recordFailure(value) {
      const allowed = new Set(['load-runtime', 'validate', 'rate', 'captcha', 'password', 'verify-identity', 'create-session', 'register-session', 'verify-session', 'password-identity', 'update-password', 'refresh-password-session']);
      if (!allowed.has(value.stage) || !['google', 'password', 'register', 'bootstrap'].includes(value.flow) || !/^[a-zA-Z0-9_/-]{1,80}$/.test(value.code)) return;
      await ref('diagnostics', 'latest-server-failure').set({ flow: value.flow, stage: value.stage, code: value.code, at: new Date(value.at), expiresAt: new Date(value.at + 86400000) });
    },
    async sessionActive(key, uid, now) {
      // Mark the first *verified cookie round trip*, not merely cookie minting.
      // Readiness cannot mistake a Firebase login / abandoned Set-Cookie for
      // a browser that can actually enter the application.
      return get().runTransaction(async transaction => {
        const document = ref('sessions', key), record = await transaction.get(document), value = record.data();
        const active = record.exists && value.uid === uid && Number.isFinite(value.until) && value.until > now;
        if (active && !value.verifiedAt) transaction.set(document, { ...value, verifiedAt: new Date(now) });
        // Sesi berkunci perangkat mengembalikan objek (truthy) agar layanan
        // bisa memverifikasi bukti; sesi lama tanpa kunci tetap boolean.
        return active && value.device ? { device: value.device } : active;
      });
    },
    async removeSession(key) { await ref('sessions', key).delete(); },
    async readAccount(uid) {
      const key = require('node:crypto').createHash('sha256').update(uid).digest('hex');
      const record = await get().collection('_rikimusicfy_accounts').doc(key).get(), value = record.data();
      if (record.exists && value.uid !== uid) throw new Error('Account ownership mismatch');
      return value ? { revision: value.revision, state: JSON.parse(value.data), clocks: value.clocks || {}, updatedAt: value.updatedAt?.toMillis?.() || 0 } : null;
    },
    async writeAccount(uid, { revision, state, clientId, sequence }, at) {
      const key = require('node:crypto').createHash('sha256').update(uid).digest('hex'), document = get().collection('_rikimusicfy_accounts').doc(key);
      return get().runTransaction(async transaction => {
        const record = await transaction.get(document), old = record.data();
        if (record.exists && old.uid !== uid) throw new Error('Account ownership mismatch');
        const clocks = old?.clocks || {}, current = old ? { revision: old.revision, state: JSON.parse(old.data), clocks, updatedAt: old.updatedAt?.toMillis?.() || 0 } : { revision: 0, state: null, clocks: {}, updatedAt: 0 };
        if ((clocks[clientId]?.sequence || 0) >= sequence) return { ...current, duplicate: true };
        if (revision !== current.revision) return { ...current, conflict: true };
        const nextClocks = Object.fromEntries(Object.entries({ ...clocks, [clientId]: { sequence, at } }).sort((a, b) => b[1].at - a[1].at).slice(0, 128));
        const next = { revision: revision + 1, state, clocks: nextClocks, updatedAt: at };
        transaction.set(document, { uid, revision: next.revision, data: JSON.stringify(state), clocks: nextClocks, updatedAt: new Date(at) });
        return next;
      });
    },
  };
}

module.exports = { createIdentity, createStore };
