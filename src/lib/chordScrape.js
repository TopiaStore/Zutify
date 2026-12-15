// Kunci gitar otomatis dari ChordTela.
//
// Alur: judul lagu → cari halaman chord di ChordTela → buka halamannya →
// ambil blok chord sheet → pasangkan ke baris lirik yang sedang tampil.
// Semua permintaan lewat backend sendiri (/api/chord/page) karena halaman
// ChordTela tidak bisa dibaca langsung dari peramban (CORS + CSP).
//
// Sumber: ChordTela (chordtela.com). Hasil tetap bisa dikoreksi di editor.

const SOURCE_HOSTS = ['chordtela.com', 'chordindonesia.com', 'kordindonesia.com', 'chordfrenzy.com', 'kunci-kunci.com'];

export function isChordSourceUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (!/^https?:$/.test(url.protocol)) return false;
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    return SOURCE_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  } catch { return false; }
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
function decodeEntities(value) {
  return String(value || '').replace(/&(#?[A-Za-z0-9]+);/g, (whole, name) => {
    if (name[0] === '#') {
      const code = Number(name[1] === 'x' || name[1] === 'X' ? `0${name.slice(1)}` : name.slice(1));
      return Number.isFinite(code) && code > 0 && code < 0x10000 ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name] ?? whole;
  });
}

                                                                        
export function plainText(html) {
  return decodeEntities(String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' '))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h1|h2|h3|h4|li|tr|pre)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t\u00a0]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter((line, index, list) => line || (index > 0 && list[index - 1]))
    .join('\n');
}

   
                                                                            
                                                                         
                                                                              
   
export function chordSheetFromHtml(html) {
  const source = String(html || '');
  const withoutNoise = source.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');
  const candidates = [];
  const push = (value) => { const text = String(value || ''); if (text.trim()) candidates.push(text); };

  // 1) Blok yang jelas memuat lirik: <pre>, textarea, dan elemen ber-class chord.
  const blocks = /<(pre|textarea)[^>]*>([\s\S]*?)<\/\1>/gi;
  for (let match = blocks.exec(withoutNoise); match; match = blocks.exec(withoutNoise)) push(plainText(match[2]));
  const divs = /<(?:div|article|section|p)[^>]*class="[^"]*(?:chord|kunci|lyric|lirik|post-body|entry-content|song)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|article|section|p)>/gi;
  for (let match = divs.exec(withoutNoise); match; match = divs.exec(withoutNoise)) push(plainText(match[1]));

  // 2) String JavaScript yang menyimpan chord dengan escape (\n, \r, \u003C).
  const strings = /(["'`])((?:\\.|(?!\1)[\s\S]){60,20000})\1/g;
  for (let match = strings.exec(source); match; match = strings.exec(source)) {
    const raw = match[2];
    if (!/\\n|\\r|<br/.test(raw)) continue;
    let decoded = raw.replace(/\\u003C/gi, '<').replace(/\\u003E/gi, '>');
    try { decoded = JSON.parse(`"${decoded.replace(/\\'/g, "'").replace(/(?<!\\)"/g, '\\"')}"`); } catch {                               }
    decoded = plainText(String(decoded).replace(/\\n/g, '\n').replace(/\\r/g, '\n').replace(/<br\s*\/?>/gi, '\n'));
    if (/[A-G](#|b)?(m|m7|maj7|7|sus[24])?\s+[A-G]/.test(decoded) || /\b(?:intro|reff|chorus|musik)\b/i.test(decoded)) push(decoded);
  }

  // 3) Deskripsi meta sebagai cadangan terakhir.
  const meta = source.match(/<meta[^>]+name="description"[^>]+content="([^"]+)"/i);
  if (meta) push(decodeEntities(meta[1]).replace(/\s*&\s*/g, '\n'));

  const score = (text) => {
    const lines = String(text).split('\n').map((line) => line.trim()).filter(Boolean);
    const chordLines = lines.filter((line) => /^[\s|/,.()-]*[A-G](#|b)?(m|m7|maj7|7|sus[24])?(?:[\s|/,.()-]+[A-G](#|b)?(m|m7|maj7|7|sus[24])?)+[\s|/,.()-]*$/.test(line)).length;
    const lyricLines = lines.filter((line) => /[a-z]{3,}/i.test(line) && !/^(?:intro|reff|chorus|musik|interlude)\b/i.test(line)).length;
    return chordLines * 3 + Math.min(lyricLines, 60);
  };
  return candidates.map((text) => ({ text, score: score(text) })).sort((a, b) => b.score - a.score)[0]?.text || '';
}

                                                                                
export function chordSearchQuery(title, artist) {
  const clean = (value) => String(value || '')
    .replace(/\((?:feat|ft)\.?[^)]*\)/gi, ' ')
    .replace(/\((?:official|video|audio|lyric|lyrics|lirik|hd|hq|4k|mv|visualizer)[^)]*\)/gi, ' ')
    .replace(/\((?:[^)]*)\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(?:official|video|audio|lyric|lyrics|lirik|hd|hq|4k|mv|music video|visualizer)\b/gi, ' ')
    .replace(/[|•·/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const songTitle = clean(title);
  const who = clean(artist).split(/\s+(?:feat|ft)\.?\s+|,\s*|&\s*/i)[0].trim();
  if (!songTitle) return who;
  if (who && !songTitle.toLowerCase().includes(who.toLowerCase().slice(0, 12))) return `${songTitle} ${who}`;
  return songTitle;
}

                                                                       
export function normalizeTitle(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(?:chord|kunci|gitar|dasar|lagu|lirik|by|feat|ft)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

   
                                                              
                                                   
   
export function pickChordPage(html, query) {
  const source = String(html || '');
  const links = [];
  // Ambil semua anchor, lalu saring yang menunjuk halaman chord (bukan indeks
  // /chord/...), termasuk tautan relatif seperti /2026/02/judul.html.
  const re = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]{0,300}?)<\/a>/gi;
  for (let match = re.exec(source); match; match = re.exec(source)) {
    const href = decodeEntities(match[1]).trim();
    let url;
    try { url = new URL(href, 'https://www.chordtela.com'); } catch { continue; }
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host !== 'chordtela.com' && !host.endsWith('.chordtela.com')) continue;
    if (url.pathname.startsWith('/chord/') || url.pathname.startsWith('/kumpulan-chord/')) continue;
    if (!/\/\d{4}\/\d{2}\//.test(url.pathname)) continue;
    const title = plainText(match[2]).replace(/\s+/g, ' ').trim();
    links.push({ url: `https://www.chordtela.com${url.pathname}`, title });
  }
  if (!links.length) return null;
  const wanted = [...new Set(normalizeTitle(query).split(' ').filter((word) => word.length > 2))];
  let best = null;
  for (const link of links) {
    const slug = normalizeTitle(decodeURIComponent(link.url.split('/').pop() || '').replace(/\.html$/, ''));
    const words = new Set(slug.split(' ').filter(Boolean));
    let hits = 0;
    for (const word of wanted) if (words.has(word)) hits += 1;
    const score = hits / Math.max(1, wanted.length);
    if (!best || score > best.score) best = { ...link, score };
  }
  return best && best.score >= .5 ? { url: best.url, title: best.title } : null;
}

async function fetchPage(url, { signal } = {}) {
  const response = await fetch(`/api/chord/page?url=${encodeURIComponent(url)}`, { credentials: 'same-origin', signal });
  if (!response.ok) throw new Error('ChordTela belum bisa dibuka. Coba lagi sebentar.');
  return response.text();
}

   
                                                    
                                                                   
                                                                   
   
export async function loadChordSheet({ title = '', artist = '', url = '', signal } = {}) {
  if (url && isChordSourceUrl(url)) {
    const text = chordSheetFromHtml(await fetchPage(url, { signal }));
    if (!text.trim()) throw new Error('Halaman itu tidak memuat chord yang bisa dibaca.');
    return { text, url, title: '' };
  }
  const query = chordSearchQuery(title, artist);
  if (!query) throw new Error('Judul lagu belum diketahui, jadi ChordTela belum bisa dicari.');
  const searchUrl = `https://www.chordtela.com/search?q=${encodeURIComponent(query)}`;
  const page = pickChordPage(await fetchPage(searchUrl, { signal }), query);
  if (!page) throw new Error('Chord lagu ini tidak ditemukan di ChordTela.');
  const text = chordSheetFromHtml(await fetchPage(page.url, { signal }));
  if (!text.trim()) throw new Error('Halaman chord terbuka, tetapi chord-nya tidak terbaca.');
  return { text, url: page.url, title: page.title };
}
