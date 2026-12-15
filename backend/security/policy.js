'use strict';
// Public, declarative policy only. Never store keys, tokens or raw IPs here.
const BOT_NAMES = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'CCBot', 'Bytespider', 'Amazonbot', 'Diffbot', 'SemrushBot', 'AhrefsBot', 'MJ12bot', 'DotBot', 'BLEXBot', 'DataForSeoBot', 'Scrapy'];
// Case-insensitive without PCRE-only inline flags: the same expression is tested
// locally, exported to Vercel routes, and checked against real deployed requests.
const BOT_PATTERN = '(?:' + BOT_NAMES.map(name => [...name].map(c => /[a-z]/i.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : c).join('')).join('|') + ')';
const bot = new RegExp(BOT_PATTERN);
const SENSITIVE_PATH = '^/(?:\\.(?:git|svn|hg)(?:/.*)?|\\.env(?:[./].*)?|(?:src|backend|shared|tests|node_modules)(?:/.*)?|(?:package(?:-lock)?\\.json|vercel\\.json|vite\\.config\\.(?:js|ts)|wp-login\\.php|xmlrpc\\.php)|(?:wp-admin|phpmyadmin)(?:/.*)?|.*\\.map)$';
const sensitive = new RegExp(SENSITIVE_PATH, 'i');
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com https://apis.google.com https://www.gstatic.com https://www.youtube.com https://s.ytimg.com",
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  // HTTPS personal/licensed video remains an explicitly supported user feature.
  "media-src 'self' blob: https:",
  "connect-src 'self' https://challenges.cloudflare.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://apis.google.com https://zutify-80586.firebaseapp.com https://www.youtube.com https://*.googlevideo.com",
  "frame-src https://challenges.cloudflare.com https://zutify-80586.firebaseapp.com https://accounts.google.com https://www.youtube.com https://www.youtube-nocookie.com",
  "worker-src 'self' blob:", "object-src 'none'", "base-uri 'none'",
  "form-action 'self' https://accounts.google.com https://zutify-80586.firebaseapp.com",
  "frame-ancestors 'none'", 'upgrade-insecure-requests'
].join('; ');
const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // same-origin (without allow-popups) breaks Google's legitimate OAuth popup.
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'Strict-Transport-Security': 'max-age=31536000',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), display-capture=(), browsing-topics=()'
});
const EDGE_RULES = Object.freeze([
  { src: SENSITIVE_PATH, mitigate: { action: 'deny' } },
  // `has` may full-match the header: include surrounding browser/version text.
  { src: '/(.*)', has: [{ type: 'header', key: 'user-agent', value: '.*' + BOT_PATTERN + '.*' }], mitigate: { action: 'deny' } }
]);
function blockedBot(value) { return typeof value === 'string' && bot.test(value); }
function sensitivePath(value) { try { return sensitive.test(decodeURIComponent(value)); } catch { return true; } }
function setHeaders(res, { local = false, api = false } = {}) {
  for (const [key, value] of Object.entries(HEADERS)) {
    // Local previews must remain embeddable in the owner's development viewer.
    if (local && ['X-Frame-Options', 'Strict-Transport-Security'].includes(key)) continue;
    res.setHeader(key, value);
  }
  const policy = api ? API_CSP : CSP;
  res.setHeader('Content-Security-Policy', local ? policy.replace("frame-ancestors 'none'; ", '').replace('; upgrade-insecure-requests', '') : policy);
}
const ROBOTS = '# Cooperative crawl preferences only. Not authorization or a bot firewall.\n' +
  BOT_NAMES.map(name => `User-agent: ${name}\nDisallow: /\n`).join('\n') +
  '\nUser-agent: *\nDisallow: /api/\nDisallow: /login\nDisallow: /src/\nDisallow: /backend/\nDisallow: /shared/\nDisallow: /tests/\nAllow: /play/\n';
module.exports = { BOT_NAMES, BOT_PATTERN, SENSITIVE_PATH, CSP, API_CSP, HEADERS, EDGE_RULES, ROBOTS, blockedBot, sensitivePath, setHeaders };
