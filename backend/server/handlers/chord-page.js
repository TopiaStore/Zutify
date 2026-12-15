'use strict';
// GET /api/chord/page?url=<halaman ChordTela>
// Mengambil halaman kunci gitar dari situs yang diizinkan (allowlist ketat) dan
// mengembalikan HTML apa adanya. Ekstraksi teks chord dan pemetaan ke baris
// lirik terjadi di peramban, jadi tidak ada konten pihak ketiga yang dieksekusi
// maupun disimpan di server.
//
// Keamanan: hanya HTTPS, tanpa port/kredensial/fragmen, host harus ada di
// allowlist, IP privat/loopback tidak bisa dipakai (DNS dipin), redirect ke
// host lain divalidasi ulang, ukuran dibatasi 2 MB, dan waktu 12 detik.
const https = require('node:https');
const dns = require('node:dns');
const ipaddr = require('ipaddr.js');

const ALLOWED = [
  'chordtela.com',
  'chordindonesia.com',
  'kordindonesia.com',
  'chordfrenzy.com',
  'kunci-kunci.com',
  'google.com',
  'google.co.id',
];
const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 12000;
const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Mobile Safari/537.36';

function publicAddress(address) {
  try { return ipaddr.process(String(address).replace(/^\[|\]$/g, '')).range() === 'unicast'; } catch { return false; }
}
function parseTarget(value) {
  const url = new URL(String(value || ''));
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('BAD_URL');
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const allowed = ALLOWED.some((entry) => host === entry || host.endsWith(`.${entry}`));
  // Hanya halaman pencarian Google (dipakai untuk mencari halaman chord).
  if (!allowed) throw new Error('BAD_HOST');
  if (ipaddr.isValid(host) && !publicAddress(host)) throw new Error('BAD_HOST');
  return url;
}
// DNS dipin: hanya alamat publik yang boleh dipakai, dan hasil yang sudah
// diperiksa itulah yang dipakai koneksi TLS (bukan lookup kedua).
function secureLookup(hostname, options, callback) {
  dns.lookup(hostname, { all: true, verbatim: true }, (error, addresses) => {
    if (error) return callback(error);
    const safe = (addresses || []).filter((item) => publicAddress(item.address));
    if (!safe.length) return callback(new Error('BAD_HOST'));
    // Node meminta bentuk array saat autoSelectFamily/all aktif.
    if (options && (options.all === true || options.autoSelectFamily === true)) return callback(null, safe);
    const family = typeof options === 'number' ? options : options && options.family;
    const selected = family ? safe.filter((item) => item.family === family) : safe;
    if (!selected.length) return callback(new Error('BAD_HOST'));
    return callback(null, selected[0].address, selected[0].family);
  });
}

function requestText(url, redirects = 3) {
  return new Promise((resolve, reject) => {
    // Paksa HTTPS: Node hanya mengizinkan protokol lewat modul yang dipakai.
    const req = https.request(url, {
      method: 'GET',
      lookup: secureLookup,
      timeout: TIMEOUT_MS,
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
        'Accept-Encoding': 'identity',
      },
    }, (response) => {
      const status = response.statusCode || 502;
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        response.resume();
        if (redirects <= 0) return reject(new Error('BAD_REDIRECT'));
        let next;
        try { next = parseTarget(new URL(response.headers.location, url).href); }
        catch { return reject(new Error('BAD_REDIRECT')); }
        return resolve(requestText(next, redirects - 1));
      }
      if (status < 200 || status >= 300) { response.resume(); return reject(new Error(`UPSTREAM_${status}`)); }
      const chunks = [];
      let total = 0;
      response.on('data', (chunk) => {
        total += chunk.length;
        if (total > MAX_BYTES) { response.destroy(new Error('TOO_LARGE')); return; }
        chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        const type = String(response.headers['content-type'] || '').toLowerCase();
        if (type && !/text\/html|application\/xhtml|text\/plain/.test(type)) return reject(new Error('BAD_TYPE'));
        resolve(Buffer.concat(chunks).toString('utf8'));
      });
    });
    req.on('timeout', () => req.destroy(new Error('TIMEOUT')));
    req.on('error', reject);
    req.end();
  });
}

module.exports = async function chordPage(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!['GET', 'HEAD'].includes(req.method)) { res.setHeader('Allow', 'GET, HEAD'); return res.status(405).end(); }
  let target;
  try { target = parseTarget(req.query && req.query.url); }
  catch (error) { return res.status(400).type('text/plain').end(error.message === 'BAD_HOST' ? 'BAD_HOST' : 'BAD_URL'); }
  if (req.method === 'HEAD') return res.status(200).end();
  try {
    const html = await requestText(target);
    res.type('text/html').end(html);
  } catch (error) {
    if (!res.headersSent && !res.destroyed) res.status(502).type('text/plain').end(String(error?.message || 'UPSTREAM_FAILED'));
  }
};

module.exports.parseTarget = parseTarget;
module.exports.ALLOWED = ALLOWED;
