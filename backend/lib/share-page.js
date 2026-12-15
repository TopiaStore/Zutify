'use strict';
const { randomBytes } = require('node:crypto');
const ORIGIN = 'https://zutify-pi.vercel.app';
const SELF_HOSTS = new Set(['zutify-pi.vercel.app']);
const TRACK = /^(?!__proto__$|constructor$|prototype$)[A-Za-z0-9][A-Za-z0-9:_-]{0,79}$/;
const HOSTS = new Set([...SELF_HOSTS,'yt3.googleusercontent.com','lh3.googleusercontent.com','lh4.googleusercontent.com','lh5.googleusercontent.com','lh6.googleusercontent.com','yt3.ggpht.com','i.ytimg.com']);
const clean = (v, n = 180) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const escape = v => String(v).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
function coverUrl(value, baseOrigin = ORIGIN) {
  try {
    const url = new URL(String(value || ''), baseOrigin);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || !HOSTS.has(url.hostname)) throw new Error('BAD_COVER');
    if (SELF_HOSTS.has(url.hostname) && !url.pathname.startsWith('/assets/') && url.pathname !== '/api/artwork') throw new Error('BAD_COVER');
    return url.href;
  } catch { return baseOrigin + '/og-image.jpg'; }
}
function shareMetadata(id, query = {}, baseOrigin = ORIGIN) {
  if (!TRACK.test(id || '') || (id.startsWith('live:') && !/^live:[A-Za-z0-9_-]{11}$/.test(id))) throw new Error('BAD_TRACK_ID');
  const title = clean(query.title) || 'Lagu yang dibagikan', artist = clean(query.artist, 160) || 'Artis';
  const cover = coverUrl(query.cover, baseOrigin), description = `Dengarkan ${title} - ${artist} di Zutify!`;
  const params = new URLSearchParams({ share:'true', title, artist, cover });
  const canonical = `${baseOrigin}/play/${encodeURIComponent(id)}?${params}`;
  const target = '/?' + new URLSearchParams({ track:id, share:'true', title, artist, cover });
  return { id, title, artist, cover, description, canonical, target };
}
function sharePage(req, res) {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
  if (!['GET','HEAD'].includes(req.method)) { res.setHeader('Allow','GET, HEAD');return res.status(405).end(); }
  if (String(req.originalUrl || req.url || '').length > 4000 || Object.values(req.query || {}).some(v => typeof v !== 'string')) return res.status(400).send('Tautan lagu tidak valid.');
  const reqHost = String(req.headers?.host || '').toLowerCase();
  const baseOrigin = SELF_HOSTS.has(reqHost) ? `https://${reqHost}` : ORIGIN;
  let data;
  try { data = shareMetadata(req.params?.trackId || req.query?.sharedTrack, req.query, baseOrigin); }
  catch { return res.status(404).send('Tautan lagu tidak ditemukan.'); }
  const nonce = randomBytes(16).toString('base64');
  res.setHeader('Cache-Control','public, max-age=300, s-maxage=300');
  res.setHeader('Content-Security-Policy',`default-src 'none'; img-src 'self' https:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; object-src 'none'; base-uri 'none'; form-action 'none'${process.env.VERCEL === '1' ? "; frame-ancestors 'none'" : ''}`);
  res.setHeader('Content-Type','text/html; charset=utf-8');
  if (req.method === 'HEAD') return res.status(200).end();
  const e=escape, target=JSON.stringify(data.target).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026');
  return res.status(200).send(`<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(data.title)} - ${e(data.artist)} | Zutify</title><meta name="description" content="${e(data.description)}"><link rel="canonical" href="${e(data.canonical)}"><meta property="og:type" content="music.song"><meta property="og:site_name" content="Zutify"><meta property="og:title" content="${e(data.title)} - ${e(data.artist)}"><meta property="og:description" content="${e(data.description)}"><meta property="og:image" content="${e(data.cover)}"><meta property="og:url" content="${e(data.canonical)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${e(data.title)} - ${e(data.artist)}"><meta name="twitter:description" content="${e(data.description)}"><meta name="twitter:image" content="${e(data.cover)}"><style nonce="${nonce}">*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;font:16px/1.6 system-ui,-apple-system,sans-serif;background:radial-gradient(circle at 18% 12%,#e4eeff,transparent 52%),radial-gradient(circle at 86% 88%,#dff1ff,transparent 50%),#f5f8fc;color:#1d2b45}main{width:min(420px,100%);padding:30px;background:#fffffff2;border:1px solid #e1e8f0;border-radius:28px;box-shadow:0 20px 52px #182d5814}img{width:144px;height:144px;object-fit:cover;border-radius:22px;box-shadow:0 10px 26px #182d5818}h1{font-size:25px;line-height:1.28;letter-spacing:-.03em;margin:18px 0 6px}p{color:#526278;margin:0 0 20px;overflow-wrap:anywhere}a{display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(180deg,#3b7bf6,#2f6fed);color:#fff;font-weight:600;padding:12px 22px;border-radius:99px;text-decoration:none;min-height:46px;box-shadow:0 8px 20px #2f6fed38}small{display:block;margin-top:16px;color:#64748b;font-size:13px}</style></head><body><main><img src="${e(data.cover)}" alt="Sampul ${e(data.title)}"><h1>${e(data.title)}</h1><p>${e(data.artist)}</p><a href="${e(data.target)}">Buka lagu di Zutify</a><small>Musik mulai setelah kamu menekan Putar.</small></main><script nonce="${nonce}">window.location.replace(${target});</script></body></html>`);
}
module.exports = { sharePage, shareMetadata, coverUrl };
