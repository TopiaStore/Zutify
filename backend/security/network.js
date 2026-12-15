'use strict';
const ipaddr = require('ipaddr.js');

function normalizeIp(value) {
  if (typeof value !== 'string' || value.length > 100 || value.includes(',') || value.includes('%')) return 'unknown';
  try { return ipaddr.process(value.trim()).toString(); } catch { return 'unknown'; }
}
function clientIp(req, env = process.env) {
  // Only the real Vercel runtime may trust its edge-overwritten forwarding
  // headers. On every other host, ignore ALL caller-supplied forwarding fields.
  // A malformed preferred platform header does not fall through to another one.
  if (env.VERCEL === '1') {
    return normalizeIp(req.headers['x-vercel-forwarded-for'] ?? req.headers['x-forwarded-for'] ?? '');
  }
  return normalizeIp(req.socket?.remoteAddress || '');
}
function networkKey(ip) {
  try {
    const address = ipaddr.process(ip);
    // Rotating the interface ID within one IPv6 LAN must not reset the bucket.
    if (address.kind() === 'ipv6') return address.parts.slice(0, 4).map(n => n.toString(16)).join(':') + '::/64';
    return address.toString();
  } catch { return 'unknown'; }
}
function sameOrigin(req, env = process.env) {
  if (String(req.headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') return false;
  const host = String(req.headers.host || '').toLowerCase();
  if (!host || host.length > 260 || /[\s,/@\\#?]/.test(host)) return false;
  try { if (new URL('https://' + host).host !== host) return false; } catch { return false; }
  for (const name of ['origin', 'referer']) {
    const value = req.headers[name];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > 4096) return false;
    try {
      const url = new URL(value);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.host.toLowerCase() !== host ||
          (env.VERCEL === '1' && url.protocol !== 'https:') || (name === 'origin' && url.origin !== value)) return false;
    } catch { return false; }
  }
  // Origin is browser isolation, NOT authentication or a reliable bot signal.
  // Server-to-server clients may omit/forge it; rate, cookie and auth checks stay.
  return true;
}
module.exports = { normalizeIp, clientIp, networkKey, sameOrigin };
