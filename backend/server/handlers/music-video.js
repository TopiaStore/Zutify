'use strict';
const { createMusicVideoResolver } = require('../../lib/music-video');
const resolveMusicVideo = createMusicVideoResolver();

function createHandler(resolve = resolveMusicVideo) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET') { res.setHeader('Allow', 'GET, OPTIONS'); return res.status(405).json({ status: false, code: 'METHOD_NOT_ALLOWED' }); }
    const query = req.query || {};
    const title = String(query.title || '').trim(), artist = String(query.artist || '').trim();
    const duration = query.duration === undefined || query.duration === '' ? 0 : Number(query.duration);
    if (!title || title.length > 180 || !artist || artist.length > 160 || !Number.isFinite(duration) || duration < 0 || duration > 43200 || Object.keys(query).some((key) => !['title', 'artist', 'duration'].includes(key))) {
      return res.status(400).json({ status: false, code: 'BAD_INPUT', message: 'Judul/artis diperlukan dan parameter video harus valid.' });
    }
    const result = await resolve({ title, artist, duration });
    return res.json({ status: true, result });
  };
}
module.exports = createHandler();
module.exports.createHandler = createHandler;
