'use strict';
const { createVideoSourceResolver } = require('../../lib/video-source');
const resolver = createVideoSourceResolver();
function createHandler(resolve = resolver) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') { res.setHeader('Allow', 'GET');return res.status(405).json({ status: false, code: 'METHOD_NOT_ALLOWED' }); }
    const query = req.query || {};
    if (typeof query.v !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(query.v || '') || Object.keys(query).some(k => !['v', 'force'].includes(k)) || (query.force !== undefined && query.force !== '1')) return res.status(400).json({ status: false, code: 'BAD_VIDEO_ID', message: 'ID video tidak valid.' });
    try { return res.json({ status: true, result: await resolve(query.v, { force: query.force === '1' }) }); }
    catch { return res.json({ status: true, result: { available: false, retryable: true, source: 'YouTube', videoId: query.v } }); }
  };
}
module.exports = createHandler();
module.exports.createHandler = createHandler;
