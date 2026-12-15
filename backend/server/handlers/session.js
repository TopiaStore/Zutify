'use strict';

// Compatibility route retained from the source API. Soft Sound's migrated
// endpoints retain this public response only when AUTH_REQUIRED is disabled.
// backend/app delegates required-mode session checks to the Firebase service.
module.exports = function sessionHandler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ status: false, code: 'METHOD_NOT_ALLOWED', message: 'Gunakan metode POST.' });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    status: true,
    mode: 'public',
    authenticationRequired: false,
    session: null,
    expiresAt: null
  });
};
