'use strict';
   
                                                                            
                                                                    
  
        
                                                                         
                                                                                    
                                                                                                       
  
                                                                             
  
                                                                             
                                                                               
                                                                               
   

const BASE = 'https://aplmate.com';
const DEFAULT_UA =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const SERVER_MESSAGES = {
  post_required: 'Form harus disubmit.',
  invalid_input: 'Masukkan judul/artis atau link Apple Music yang valid.',
  session_error: 'Gagal memulai sesi download.',
  rate_limit: 'Request terlalu cepat, tunggu 5 detik.',
  details_unavailable: 'Detail lagu gagal dimuat.',
  no_results: 'Lagu tidak ditemukan.',
  link_not_found: 'Link Apple Music tidak ditemukan.',
  no_tracks: 'Tidak ada lagu pada link ini.',
  invalid_track: 'Data track tidak valid, cari ulang.',
  generic_error: 'Terjadi kesalahan di server.'
};

class AplMateError extends Error {
  constructor(message, extra = {}) {
    super(message);
    this.name = 'AplMateError';
    Object.assign(this, extra);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// aplmate dilindungi rate limit Cloudflare (≈ 2 permintaan / 10 detik per IP;
// melewatinya membalas HTTP 429 "error code: 1015"). Karena satu lagu butuh
// 3 permintaan (userverify → action → action/track), semua permintaan dari
// proses ini diserialkan dengan jeda minimum.
const MIN_GAP_MS = Number(process.env.APLMATE_MIN_GAP_MS || 2500);
const RETRY_DELAYS = [4000, 8000, 12000];
let gateChain = Promise.resolve();
let lastRequestAt = 0;

function gate() {
  gateChain = gateChain.then(async () => {
    const wait = lastRequestAt + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
  });
  return gateChain;
}

const decodeEntities = (value = '') =>
  String(value)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

const attr = (tag, name) => {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  return match ? match[1] ?? match[2] : null;
};

const stripTags = (value = '') =>
  decodeEntities(String(value).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function jwtPayload(token) {
  try {
    const part = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(Buffer.from(part, 'base64').toString('utf8'));
  } catch (error) {
    return null;
  }
}

                                                           
function parseTracks(html) {
  const out = [];
  const re = /<form\b[^>]*action=["']\/action\/track["'][^>]*>([\s\S]*?)<\/form>/gi;
  let match;
  while ((match = re.exec(html))) {
    const form = {};
    for (const input of match[1].matchAll(/<input\b[^>]*>/gi)) {
      const name = attr(input[0], 'name');
      if (name) form[name] = decodeEntities(attr(input[0], 'value') ?? '');
    }
    if (!form.data) continue;
    let meta = {};
    try {
      meta = JSON.parse(Buffer.from(form.data, 'base64').toString('utf8'));
    } catch (error) {
      meta = {};
    }
    out.push({ form, meta });
  }
  return out;
}

                                                                          
function parseDownloads(html) {
  const out = { mp3: null, cover: null, filename: null, expiresAt: null };
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = decodeEntities(attr(match[1], 'href') ?? '');
    if (!href || !/^https?:\/\/cdndl\.aplmate\.com\//i.test(href)) continue;
    const label = stripTags(match[2]);
    let claims = null;
    try {
      claims = jwtPayload(new URL(href).searchParams.get('token') || '');
    } catch (error) {
      claims = null;
    }
    if (/cover/i.test(label) || (claims && claims.cover)) {
      out.cover = out.cover || href;
      continue;
    }
    if (!out.mp3) {
      out.mp3 = href;
      if (claims && claims.filename) out.filename = `${claims.filename}.mp3`;
      if (claims && claims.exp) out.expiresAt = claims.exp * 1000;
    }
  }
  return out;
}

class AplMate {
  constructor(options = {}) {
    this.lang = options.lang || 'en';
    this.userAgent = options.userAgent || DEFAULT_UA;
    this.timeout = options.timeout || 30000;
    this.delay = options.delay || 5000;
    this.jar = new Map();
  }

  #cookieHeader() {
    return [...this.jar].map(([key, value]) => `${key}=${value}`).join('; ');
  }

  #storeCookies(response) {
    const list = (response.headers.getSetCookie && response.headers.getSetCookie()) || [];
    for (const cookie of list) {
      const [pair] = String(cookie).split(';');
      const index = pair.indexOf('=');
      if (index > 0) this.jar.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
    }
  }

  async #post(path, body, extraHeaders = {}) {
    const headers = {
      'user-agent': this.userAgent,
      accept: '*/*',
      'accept-language': 'en-US,en;q=0.9',
      origin: BASE,
      referer: BASE + '/',
      ...extraHeaders
    };

    for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
      await gate();
      const cookie = this.#cookieHeader();
      if (cookie) headers.cookie = cookie;
      const response = await fetch(BASE + path, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(this.timeout)
      });
      this.#storeCookies(response);
      const text = await response.text();
      if (response.status !== 429) return { response, text };
      // Dibatasi Cloudflare: tunggu, lalu ulangi.
      if (attempt === RETRY_DELAYS.length) {
        throw new AplMateError('Batas permintaan aplmate tercapai, coba lagi sebentar lagi.', {
          code: 'APPLE_RATE_LIMITED',
          status: 429
        });
      }
      await sleep(RETRY_DELAYS[attempt]);
    }
    throw new AplMateError('Batas permintaan aplmate tercapai.', { code: 'APPLE_RATE_LIMITED', status: 429 });
  }

  #json({ response, text }) {
    try {
      return JSON.parse(text);
    } catch (error) {
      const blocked = response.status === 403 || /just a moment|cloudflare/i.test(text);
      throw new AplMateError(blocked ? 'Diblokir Cloudflare.' : `Respons bukan JSON (HTTP ${response.status}).`, {
        code: blocked ? 'CLOUDFLARE_BLOCKED' : 'BAD_RESPONSE',
        status: response.status
      });
    }
  }

  #fail(payload) {
    const raw = payload.error ?? payload.message ?? payload.msg ?? payload.code ?? '';
    const key = typeof raw === 'string' ? raw : '';
    return new AplMateError(SERVER_MESSAGES[key] || (key ? stripTags(key) : 'Server menolak request.'), {
      code: key || 'SERVER_ERROR'
    });
  }

                                                                        
  async verify(url) {
    try {
      const result = await this.#post('/action/userverify', new URLSearchParams({ url, lang: this.lang }), {
        'x-requested-with': 'XMLHttpRequest'
      });
      return (result.text.match(/JWT\.[A-Za-z0-9_.-]+/) || [])[0] || null;
    } catch (error) {
      if (error && error.code === 'APPLE_RATE_LIMITED') throw error;
      return null;
    }
  }

                                              
  async lookup(url) {
    const token = (await this.verify(url)) || this.turnstile;
    if (!token) throw new AplMateError('Token sesi tidak didapat.', { code: 'NO_SESSION' });

    for (let attempt = 0; attempt < 2; attempt++) {
      const form = new FormData();
      form.append('lang', this.lang);
      form.append('url', url);
      form.append('cf-turnstile-response', token);
      const payload = this.#json(await this.#post('/action', form));
      if (payload.success && typeof payload.html === 'string') return { html: payload.html };
      const error = this.#fail(payload);
      if (attempt === 0 && /rate_limit|too fast/i.test(`${error.code} ${error.message}`)) {
        await sleep(5000);
        continue;
      }
      throw error;
    }
    throw new AplMateError('Gagal mengambil daftar track.', { code: 'NO_RESULT' });
  }

                                                      
  async resolve(form) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const body = new FormData();
      body.append('lang', this.lang);
      for (const key of ['data', 'base', 'token']) body.append(key, form[key] ?? '');
      const payload = this.#json(await this.#post('/action/track', body));
      const html = typeof payload.html === 'string' ? payload.html : typeof payload.data === 'string' ? payload.data : '';
      if (payload.success !== false && html) {
        const download = parseDownloads(html);
        if (download.mp3) return download;
        throw new AplMateError('Link download tidak ditemukan pada respons.', { code: 'NO_LINK' });
      }
      const error = this.#fail(payload);
      if (attempt === 0 && /rate_limit|too fast/i.test(`${error.code} ${error.message}`)) {
        await sleep(5000);
        continue;
      }
      throw error;
    }
    throw new AplMateError('Gagal mengambil link download.', { code: 'NO_LINK' });
  }
}

   
                                                               
                                                                     
                                                                  
   
async function aplmate(url, options = {}) {
  const input = String(url || '').trim();
  if (!/^https?:\/\/(?:embed\.)?music\.apple\.com\//i.test(input)) {
    throw new AplMateError('Input harus berupa link Apple Music.', { code: 'INVALID_LINK' });
  }
  const client = new AplMate(options);
  const { html } = await client.lookup(input);
  const tracks = parseTracks(html);

  if (tracks.length) {
    const index = Math.max(0, Math.min(Number(options.trackIndex || 0), tracks.length - 1));
    const download = await client.resolve(tracks[index].form);
    return {
      ...download,
      title: tracks[index].meta.name || null,
      artist: tracks[index].meta.artist || null,
      album: tracks[index].meta.album || null,
      totalTracks: tracks.length
    };
  }

  const download = parseDownloads(html);
  if (!download.mp3) throw new AplMateError('Tidak ada hasil untuk link tersebut.', { code: 'NO_RESULTS' });
  return download;
}

module.exports = { aplmate, AplMate, AplMateError, parseTracks, parseDownloads };
