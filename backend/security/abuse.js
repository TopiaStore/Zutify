'use strict';
const { createHmac, randomBytes } = require('node:crypto');
const { clientIp, networkKey } = require('./network');

const CAPS = Object.freeze({ session: 20, ai: 6, transcribe: 2, lyrics2: 2, ytplay: 8, audio: 30, 'proxy-audio': 30, 'spotify-playlist': 5, 'apple-playlist': 5, covers: 5, kworb: 15, infokonser: 15, 'music-video': 15, 'video-source': 15, artwork: 160, auth: 60, account: 90, status: 60, translate: 12, share: 45, unknown: 20 });
function family(route) {
  if (['ai', 'transcribe', 'lyrics2', 'paid-translate'].includes(route)) return 'expensive';
  if (['audio', 'proxy-audio'].includes(route)) return 'stream';
  if (['ytplay', 'music-video', 'video-source', 'spotify-playlist', 'apple-playlist', 'covers'].includes(route)) return 'resolve';
  if (['auth', 'account', 'session'].includes(route)) return 'identity';
  return 'lookup';
}
function routeName(req) {
  const path = (req.baseUrl || '') + req.path;
  if (path.startsWith('/play/') || path === '/api/index' && typeof req.query?.sharedTrack === 'string') return 'share';
  const name = path.split('/')[2] || 'status';
  return Object.hasOwn(CAPS, name) || ['search', 'suggest', 'artist', 'album', 'lyrics', 'lyrics1'].includes(name) ? name : 'unknown';
}
function createAbuseLimiter({ now = Date.now, maxSubjects = 4096, maxConcurrent = 128, perIpConcurrent = 12, aggregateCap = 300, windowMs = 60000 } = {}) {
  const secret = randomBytes(32), subjects = new Map();let concurrent = 0;
  function acquire(req, route = routeName(req)) {
    const at = now(), key = createHmac('sha256', secret).update(networkKey(clientIp(req))).digest('base64url');
    let item = subjects.get(key);
    if (!item) {
      // Do not clear all active limits when attackers fill the bounded map.
      if (subjects.size >= maxSubjects) for (const [id, value] of subjects) if (value.until <= at && !value.active) subjects.delete(id);
      if (subjects.size >= maxSubjects) return { ok: false, status: 503, code: 'SECURITY_BUSY', retryAfter: 60 };
      item = { count: 0, routes: Object.create(null), families: Object.create(null), until: at + windowMs, active: 0, inFlight: Object.create(null) };subjects.set(key, item);
    }
    if (item.until <= at) { item.count = 0;item.routes = Object.create(null);item.families = Object.create(null);item.until = at + windowMs; }
    // Unknown paths all share one fixed key: no attacker-controlled map growth.
    if (!Object.hasOwn(CAPS, route) && !['search', 'suggest', 'artist', 'album', 'lyrics', 'lyrics1', 'paid-translate'].includes(route)) route = 'unknown';
    const group = family(route), routeCap = route === 'paid-translate' ? 6 : CAPS[route] || 45;
    const familyCap = { expensive: 6, stream: 50, resolve: 24, identity: 140, lookup: 220 }[group];
    // Blocked attempts consume the aggregate budget too, not just successes.
    item.count++;item.routes[route] = (item.routes[route] || 0) + 1;item.families[group] = (item.families[group] || 0) + 1;
    if (item.count > aggregateCap || item.routes[route] > routeCap || item.families[group] > familyCap) return { ok: false, status: 429, code: 'RATE_LIMITED', retryAfter: Math.max(1, Math.ceil((item.until - at) / 1000)) };
    const categoryMax = { expensive: 1, stream: 4, resolve: 3, identity: 4, lookup: 8 }[group];
    if (concurrent >= maxConcurrent || item.active >= perIpConcurrent || (item.inFlight[group] || 0) >= categoryMax) return { ok: false, status: 429, code: 'TOO_MANY_IN_FLIGHT', retryAfter: 3 };
    concurrent++;item.active++;item.inFlight[group] = (item.inFlight[group] || 0) + 1;let released = false;
    return { ok: true, release() { if (released) return;released = true;concurrent--;item.active--;item.inFlight[group]--; } };
  }
  return { acquire, stats: () => ({ subjects: subjects.size, concurrent }) };
}
module.exports = { createAbuseLimiter, routeName, family, CAPS };
