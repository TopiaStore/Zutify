'use strict';
const express = require('express');
const S = require('../auth/security');
const model = import('../../shared/accountModel.mjs');
function createAccountRouter(auth) {
  const router = express.Router();
  router.all('/state', async (req, res) => {
    S.noStore(res);
    try {
      // Always require a real server session, even in the public setup stage.
      // A browser cannot select a UID through a query, body, header or email.
      const active = await auth.authenticate(req), uid = active.user.uid, store = auth.accountStore(), config = auth.config();
      if (Object.keys(req.query || {}).length) throw new S.AuthError(400, 'ACCOUNT_QUERY_DENIED', 'Permintaan akun tidak valid.');
      const { emptyCloud, normalizeCloud } = await model;
      if (req.method === 'GET') {
        const value = await store.readAccount(uid);
        return res.json({ status: true, ...(value || { revision: 0, state: emptyCloud(), clocks: {}, updatedAt: 0 }) });
      }
      if (req.method !== 'POST') throw new S.AuthError(405, 'ACCOUNT_METHOD_DENIED', 'Permintaan belum dapat diproses. Silakan coba lagi.');
      S.validateMutation(req, config, { maxBodyBytes: 640 * 1024 });
      const { revision, clientId, sequence } = req.body || {};
      if (Object.keys(req.body || {}).some(k => !['revision', 'state', 'clientId', 'sequence'].includes(k)) || !Number.isSafeInteger(revision) || revision < 0 || !Number.isSafeInteger(sequence) || sequence < 1 || typeof clientId !== 'string' || !/^[A-Za-z0-9_-]{16,80}$/.test(clientId)) throw new S.AuthError(400, 'ACCOUNT_BAD_UPDATE', 'Perubahan akun belum terbaca dengan benar. Silakan coba lagi.');
      let state;
      try { state = normalizeCloud(req.body.state); } catch (error) { throw new S.AuthError(400, 'ACCOUNT_DATA_INVALID', 'Data koleksi belum sesuai format. Silakan muat ulang halaman.'); }
      await store.rate(S.fingerprint(config.abuseSecret, 'account-write', uid), 40, 600000, Date.now());
      const result = await store.writeAccount(uid, { revision, state, clientId, sequence }, Date.now());
      return res.status(result.conflict ? 409 : 200).json({ status: !result.conflict, ...(result.conflict ? { code: 'ACCOUNT_CONFLICT' } : {}), ...result, state: result.state || emptyCloud() });
    } catch (error) {
      const safe = error instanceof S.AuthError ? error : new S.AuthError(503, 'ACCOUNT_UNAVAILABLE', 'Sinkronisasi akun sedang tertunda. Data di perangkatmu tetap aman dan akan dicoba lagi otomatis.');
      if (safe.retryAfter) res.setHeader('Retry-After', String(safe.retryAfter));
      if (safe.status === 405) res.setHeader('Allow', 'GET, POST');
      return res.status(safe.status).json({ status: false, code: safe.code, message: safe.message });
    }
  });
  router.use((req, res) => { S.noStore(res);res.status(404).json({ status: false, code: 'ACCOUNT_NOT_FOUND', message: 'Menu akun yang diminta tidak ditemukan.' }); });
  return router;
}
module.exports = { createAccountRouter };
