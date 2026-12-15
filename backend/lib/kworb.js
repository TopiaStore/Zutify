   
                                                        
                                                                            
                                                                          
                
  
                                  
                                                                                     
   
'use strict';
const cheerio = require('cheerio');

const BASE = "https://kworb.net";
const SOURCE = "https://kworb.net/spotify/";
const LISTENERS_LAST_PAGE = 11;
const SPOTIFY_ID_RE = /[A-Za-z0-9]{22}/;
const SONG_YEAR_FILES = {
  all: "songs.html",
  2026: "songs_2026.html",
  2025: "songs_2025.html",
  2024: "songs_2024.html",
  2023: "songs_2023.html",
  2022: "songs_2022.html",
  2021: "songs_2021.html",
  2020: "songs_2020.html",
  2019: "songs_2019.html",
  2018: "songs_2018.html",
  2017: "songs_2017.html",
  2016: "songs_2016.html",
  2015: "songs_2015.html",
  2014: "songs_2014.html",
  2013: "songs_2013.html",
  2012: "songs_2012.html",
  2011: "songs_2011.html",
  2010: "songs_2010.html",
  2005: "songs_2005.html",
  2000: "songs_2000.html",
  1990: "songs_1990.html",
  1980: "songs_1980.html",
  1970: "songs_1970.html",
  1960: "songs_1960.html",
  1950: "songs_1950.html",
};

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

class KworbError extends Error {
  constructor(message, extra = {}) {
    super(message);
    this.name = "KworbError";
    Object.assign(this, extra);
  }
}

const MAX_HTML_BYTES = 8 * 1024 * 1024;
function resolveUrl(path) {
  if (!path) throw new KworbError("URL/path kosong", { code: "BAD_INPUT" });
  let url;
  try { url = new URL(path, BASE); } catch (_) { throw new KworbError("URL tidak valid", { code: "BAD_INPUT" }); }
  if (url.origin !== BASE || !url.pathname.startsWith('/spotify/') || url.username || url.password) {
    throw new KworbError("Hanya sumber Kworb Spotify yang diperbolehkan", { code: "BAD_INPUT" });
  }
  return url.href;
}

async function fetchHtml(path, { timeout = 10000 } = {}) {
  let url = resolveUrl(path);
  timeout = Math.min(20000, Math.max(1000, Number(timeout) || 10000));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    let res;
    for (let hop = 0; hop <= 3; hop++) {
      res = await fetch(url, { signal: ctrl.signal, headers: HEADERS, redirect: 'manual' });
      if (![301,302,303,307,308].includes(res.status)) break;
      const location = res.headers.get('location');
      if (res.body) await res.body.cancel();
      if (!location || hop === 3) throw new KworbError('Redirect sumber tidak valid', { code: 'HTTP_ERROR' });
      try { url = resolveUrl(new URL(location, url).href); }
      catch (_) { throw new KworbError('Redirect sumber tidak diperbolehkan', { code: 'HTTP_ERROR' }); }
    }
    if (!res.ok) {
      if (res.body) await res.body.cancel();
      throw new KworbError(`HTTP ${res.status}`, { status: res.status, url, code: 'HTTP_ERROR' });
    }
    if (Number(res.headers.get('content-length')) > MAX_HTML_BYTES) {
      if (res.body) await res.body.cancel();
      throw new KworbError('Halaman sumber terlalu besar', { code: 'TOO_LARGE' });
    }
    const chunks = [];
    let bytes = 0;
    if (!res.body) throw new KworbError('Sumber tidak mengirim HTML', { code: 'INVALID_HTML' });
    const reader = res.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_HTML_BYTES) {
        await reader.cancel();
        throw new KworbError('Halaman sumber terlalu besar', { code: 'TOO_LARGE' });
      }
      chunks.push(value);
    }
    const html = Buffer.concat(chunks).toString('utf8');
    if (!/<html(?:\s|>)/i.test(html)) throw new KworbError('Response bukan HTML', { url, code: 'INVALID_HTML' });
    return { url, html };
  } catch (err) {
    if (err instanceof KworbError) throw err;
    if (ctrl.signal.aborted || err?.name === 'AbortError') throw new KworbError('Sumber melewati batas waktu', { code: 'TIMEOUT', timeout });
    throw new KworbError('Gagal terhubung ke sumber', { code: 'NETWORK_ERROR', cause: err });
  } finally { clearTimeout(timer); }
}

function load(html) {
  return cheerio.load(html);
}

function pageTitle($) {
  const raw = $(".pagetitle").first().text().replace(/\s+/g, " ").trim();
  return raw || $("title").first().text().trim() || null;
}

function parseNumber(value) {
  if (value == null) return null;
  const s = String(value).replace(/\u00a0/g, " ").replace(/\u2212/g, "-").trim();
  if (!s || s === "--" || s === "—" || s === "-") return null;
  const cleaned = s.replace(/[+]/g, "").replace(/,/g, "").replace(/[^\d.eE-]/g, "");
  if (!cleaned || cleaned === "-" || cleaned === ".") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseSignedDelta(value) {
  const s = String(value ?? "").trim();
  if (!s || s === "--") return null;
  if (s === "=") return 0;
  if (s === "NEW" || s === "RE") return null;
  return parseNumber(s);
}

function parsePeakTimes(value) {
  const m = String(value ?? "").trim().match(/\(x\s*(\d+)\)/i);
  return m ? Number(m[1]) : null;
}

function extractIdFromHref(href, kind) {
  if (!href) return null;
  const specific =
    kind === "artist"
      ? /artist\/([A-Za-z0-9]{22})/
      : kind === "track"
        ? /track\/([A-Za-z0-9]{22})/
        : kind === "album"
          ? /album\/([A-Za-z0-9]{22})/
          : /(?:artist|track|album)\/([A-Za-z0-9]{22})/;
  const m = String(href).match(specific);
  return m ? m[1] : null;
}

function extractSpotifyId(input, kind = 'any') {
  const value = String(input || '').trim();
  if (!['any','artist','track','album'].includes(kind) || !value || value.length > 250) throw new KworbError('ID/URL tidak valid', { code: 'BAD_INPUT' });
  if (/^[A-Za-z0-9]{22}$/.test(value)) return value;
  const uri = value.match(/^spotify:(artist|track|album):([A-Za-z0-9]{22})$/);
  if (uri && (kind === 'any' || uri[1] === kind)) return uri[2];
  let url;
  try { url = new URL(value); } catch (_) { throw new KworbError('Masukkan ID atau URL Spotify/Kworb yang valid', { code: 'BAD_INPUT' }); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new KworbError('URL Spotify/Kworb tidak valid', { code: 'BAD_INPUT' });
  const match = url.hostname === 'open.spotify.com'
    ? url.pathname.match(/^\/(?:intl-[a-z]{2}\/)?(artist|track|album)\/([A-Za-z0-9]{22})\/?$/)
    : url.hostname === 'kworb.net' ? url.pathname.match(/^\/spotify\/(artist|track)\/([A-Za-z0-9]{22})(?:_(?:songs|albums))?\.html$/) : null;
  if (match && (kind === 'any' || match[1] === kind)) return match[2];
  throw new KworbError('Jenis ID/URL tidak sesuai', { code: 'BAD_INPUT' });
}

function spotifyUrl(kind, id) {
  return id ? `https://open.spotify.com/${kind}/${id}` : null;
}

function kworbArtistUrl(id, page = "") {
  return `https://kworb.net/spotify/artist/${id}${page ? `_${page}` : ""}.html`;
}

function kworbTrackUrl(id) {
  return `https://kworb.net/spotify/track/${id}.html`;
}

function parseMovement(raw) {
  const text = String(raw ?? "").trim();
  return {
    raw: text || null,
    change: parseSignedDelta(text),
    isNew: text === "NEW",
    isReentry: text === "RE",
  };
}

function parseArtistTitleCell($, cell) {
  const $cell = $(cell);
  const links = $cell.find("a").toArray();
  const artists = [];
  let title = null;
  let trackId = null;
  let albumId = null;
  let seenTitle = false;

  for (const el of links) {
    const href = $(el).attr("href") || "";
    const name = $(el).text().trim();
    const artistId = extractIdFromHref(href, "artist");
    const tId = extractIdFromHref(href, "track");
    const aId = extractIdFromHref(href, "album");
    if (tId) {
      title = name;
      trackId = tId;
      seenTitle = true;
      continue;
    }
    if (aId && !artistId) {
      title = name;
      albumId = aId;
      seenTitle = true;
      continue;
    }
    if (artistId) {
      artists.push({
        name,
        id: artistId,
        role: seenTitle ? "featured" : "primary",
        kworbUrl: kworbArtistUrl(artistId),
        spotifyUrl: spotifyUrl("artist", artistId),
      });
    }
  }

  if (!title) {
    let text = $cell.text().replace(/\s+/g, " ").trim().replace(/^\*\s*/, "");
    const idx = text.indexOf(" - ");
    if (idx !== -1) {
      const left = text.slice(0, idx).trim();
      title = text.slice(idx + 3).trim();
      if (!artists.length && left) artists.push({ name: left, id: null, role: "primary" });
    } else if (text) {
      title = text;
    }
  }

  const primary = artists.find((a) => a.role === "primary") || artists[0] || null;
  return {
    title: title || null,
    artist: primary ? primary.name : null,
    artistId: primary ? primary.id : null,
    artists,
    featuredArtists: artists.filter((a) => a.role === "featured"),
    trackId,
    albumId,
    isFeature: /^\s*\*/.test($cell.text()),
    trackUrlKworb: trackId ? kworbTrackUrl(trackId) : null,
    trackUrlSpotify: trackId ? spotifyUrl("track", trackId) : null,
    albumUrlSpotify: albumId ? spotifyUrl("album", albumId) : null,
  };
}

function parseChartDateFromTitle(title) {
  const m = String(title || "").match(/(\d{4}\/\d{2}\/\d{2})/);
  return m ? m[1].replace(/\//g, "-") : null;
}

function parseCountryFromTitle(title) {
  const m = String(title || "").match(
    /Spotify (?:Daily|Weekly) Chart(?: Totals)? - (.+?)(?: - \d{4}\/|$|\s*\|)/i
  );
  return m ? m[1].trim() : null;
}

function parseCurrentChart($, { period }) {
  const table =
    period === "weekly"
      ? $("table#spotifyweekly, table.sortable").first()
      : $("table#spotifydaily, table.sortable").first();
  if (!table.length) throw new KworbError("Tabel chart tidak ditemukan", { code: "EMPTY" });

  const entries = [];
  table.find("tbody tr").each((_, tr) => {
    const tds = $(tr).find("td");
    if (tds.length < 7) return;
    const meta = parseArtistTitleCell($, tds[2]);
    const tenure = parseNumber($(tds[3]).text());
    const peak = parseNumber($(tds[4]).text());
    const peakTimes = parsePeakTimes($(tds[5]).text());
    const base = {
      rank: parseNumber($(tds[0]).text()),
      movement: parseMovement($(tds[1]).text()),
      ...meta,
      peakPosition: peak,
      peakTimes,
      streamsPeriod: parseNumber($(tds[6]).text()),
      streamsPeriodChange: parseNumber($(tds[7]).text()),
    };
    if (period === "weekly") {
      entries.push({ ...base, weeksOnChart: tenure, streamsTotal: parseNumber($(tds[8]).text()) });
    } else {
      entries.push({
        ...base,
        daysOnChart: tenure,
        streams7Day: parseNumber($(tds[8]).text()),
        streams7DayChange: parseNumber($(tds[9]).text()),
        streamsTotal: parseNumber($(tds[10]).text()),
      });
    }
  });
  return entries;
}

function parseTotalsChart($, { period }) {
  const table = $("table.sortable, table")
    .filter((_, el) => $(el).find("th").text().includes("Artist and Title"))
    .first();
  if (!table.length) throw new KworbError("Tabel totals tidak ditemukan", { code: "EMPTY" });
  const entries = [];
  table.find("tbody tr").each((_, tr) => {
    const tds = $(tr).find("td");
    if (tds.length < 6) return;
    const tenure = parseNumber($(tds[1]).text());
    entries.push({
      ...parseArtistTitleCell($, tds[0]),
      ...(period === "weekly" ? { weeksOnChart: tenure } : { daysOnChart: tenure }),
      top10: parseNumber($(tds[2]).text()),
      peakPosition: parseNumber($(tds[3]).text()),
      peakTimes: parsePeakTimes($(tds[4]).text()),
      peakStreams: parseNumber($(tds[5]).text()),
      streamsTotal: parseNumber($(tds[6]).text()),
    });
  });
  return entries;
}

function parseArtistsLeaderboard($) {
  const table = $("table")
    .filter((_, el) => {
      const h = $(el).find("th").text();
      return h.includes("Artist") && h.includes("Streams");
    })
    .first();
  if (!table.length) throw new KworbError("Tabel artists tidak ditemukan", { code: "EMPTY" });
  const entries = [];
  table.find("tbody tr").each((i, tr) => {
    const tds = $(tr).find("td");
    if (tds.length < 6) return;
    const meta = parseArtistTitleCell($, tds[0]);
    entries.push({
      rank: i + 1,
      artist: meta.artist || meta.title,
      artistId: meta.artistId,
      kworbUrl: meta.artistId ? kworbArtistUrl(meta.artistId, "songs") : null,
      spotifyUrl: meta.artistId ? spotifyUrl("artist", meta.artistId) : null,
      streamsMillions: parseNumber($(tds[1]).text()),
      dailyMillions: parseNumber($(tds[2]).text()),
      asLeadMillions: parseNumber($(tds[3]).text()),
      soloMillions: parseNumber($(tds[4]).text()),
      asFeatureMillions: parseNumber($(tds[5]).text()),
      note: "Nilai di halaman artists.html dalam juta dan dibulatkan oleh sumber, bukan hitungan exact.",
    });
  });
  return entries;
}

function parseListeners($) {
  const table = $("table")
    .filter((_, el) => {
      const h = $(el).find("th").text();
      return h.includes("Listeners") && h.includes("Artist");
    })
    .first();
  if (!table.length) throw new KworbError("Tabel listeners tidak ditemukan", { code: "EMPTY" });
  const hasPeakRank = table.find("th").toArray().some(th => $(th).text().trim() === "Peak");
  const entries = [];
  table.find("tbody tr").each((_, tr) => {
    const tds = $(tr).find("td");
    if (tds.length < (hasPeakRank ? 6 : 5)) return;
    const meta = parseArtistTitleCell($, tds[1]);
    entries.push({
      rank: parseNumber($(tds[0]).text()),
      artist: meta.artist || meta.title,
      artistId: meta.artistId,
      kworbUrl: meta.artistId ? kworbArtistUrl(meta.artistId, "songs") : null,
      spotifyUrl: meta.artistId ? spotifyUrl("artist", meta.artistId) : null,
      listeners: parseNumber($(tds[2]).text()),
      dailyChange: parseNumber($(tds[3]).text()),
      peakRank: hasPeakRank ? parseNumber($(tds[4]).text()) : null,
      peakListeners: parseNumber($(tds[hasPeakRank ? 5 : 4]).text()),
    });
  });
  return entries;
}

function parseSimpleStreamsTable($, { splitArtistTitle = true, kind = "song" } = {}) {
  const table = $("table")
    .filter((_, el) => {
      const h = $(el).find("th").text();
      return h.includes("Streams") || h.includes("Artist and Title");
    })
    .last();
  if (!table.length) throw new KworbError("Tabel streams tidak ditemukan", { code: "EMPTY" });
  const entries = [];
  table.find("tbody tr").each((i, tr) => {
    const tds = $(tr).find("td");
    if (!tds.length) return;
    const $cell = $(tds[0]);
    const text = $cell.text().replace(/\s+/g, " ").trim();
    const $links = $cell.find("a");
    let artist = null;
    let title = null;
    let artistId = null;
    let trackId = null;
    let albumId = null;
    const $albumLink = $links.filter((_, el) => /open\.spotify\.com\/album\//.test($(el).attr("href") || "")).first();
    const $trackLink = $links.filter((_, el) => /open\.spotify\.com\/track\//.test($(el).attr("href") || "")).first();
    const $artistLink = $links.filter((_, el) => /\/spotify\/artist\//.test($(el).attr("href") || "")).first();
    if ($albumLink.length) {
      title = $albumLink.text().trim();
      albumId = extractIdFromHref($albumLink.attr("href"), "album");
    }
    if ($trackLink.length) {
      title = $trackLink.text().trim();
      trackId = extractIdFromHref($trackLink.attr("href"), "track");
    }
    if ($artistLink.length) {
      artistId = extractIdFromHref($artistLink.attr("href"), "artist");
      if ($albumLink.length || $trackLink.length) artist = $artistLink.text().trim();
      else if (kind === "album") {
        title = title || $artistLink.text().trim();
        const idx = text.indexOf(" - ");
        artist = idx === -1 ? null : text.slice(0, idx).trim();
      } else artist = $artistLink.text().trim();
    }
    if (splitArtistTitle && (!artist || !title) && text.includes(" - ")) {
      const idx = text.indexOf(" - ");
      artist = artist || text.slice(0, idx).trim();
      title = title || text.slice(idx + 3).trim();
    }
    if (!title) title = text || null;
    const row = {
      rank: i + 1,
      artist,
      title,
      artistId,
      trackId,
      albumId,
      kworbArtistUrl: artistId ? kworbArtistUrl(artistId) : null,
      spotifyTrackUrl: trackId ? spotifyUrl("track", trackId) : null,
      spotifyAlbumUrl: albumId ? spotifyUrl("album", albumId) : null,
      streams: parseNumber($(tds[1]).text()),
    };
    if (tds.length >= 3) row.daily = parseNumber($(tds[2]).text());
    entries.push(row);
  });
  return entries;
}

function parseArtistSongs($) {
  let summary = null;
  const songs = [];
  $("table").each((_, table) => {
    const $table = $(table);
    const header = $table.find("th").text();
    const firstCell = $table.find("tbody tr").first().find("td").first().text().trim();
    if (firstCell === "Streams" || header.includes("As lead")) {
      const map = {};
      $table.find("tbody tr").each((__, tr) => {
        const tds = $(tr).find("td");
        if (tds.length < 2) return;
        map[$(tds[0]).text().trim().toLowerCase()] = {
          total: parseNumber($(tds[1]).text()),
          asLead: parseNumber($(tds[2]).text()),
          solo: parseNumber($(tds[3]).text()),
          asFeature: parseNumber($(tds[4]).text()),
        };
      });
      summary = { streams: map.streams || null, daily: map.daily || null, tracks: map.tracks || null };
      return;
    }
    if (!header.includes("Song Title")) return;
    $table.find("tbody tr").each((i, tr) => {
      const tds = $(tr).find("td");
      if (tds.length < 3) return;
      const meta = parseArtistTitleCell($, tds[0]);
      songs.push({
        rank: i + 1,
        title: meta.title,
        trackId: meta.trackId,
        isFeature: meta.isFeature,
        spotifyUrl: meta.trackUrlSpotify,
        streams: parseNumber($(tds[1]).text()),
        daily: parseNumber($(tds[2]).text()),
      });
    });
  });
  return { summary, songs };
}

function parseArtistAlbums($) {
  const table = $("table")
    .filter((_, el) => $(el).find("th").text().includes("Album"))
    .first();
  if (!table.length) throw new KworbError("Tabel albums tidak ditemukan", { code: "EMPTY" });
  const albums = [];
  table.find("tbody tr").each((i, tr) => {
    const tds = $(tr).find("td");
    if (tds.length < 2) return;
    const meta = parseArtistTitleCell($, tds[0]);
    albums.push({
      rank: i + 1,
      title: meta.title,
      albumId: meta.albumId,
      spotifyUrl: meta.albumUrlSpotify,
      streams: parseNumber($(tds[1]).text()),
      daily: tds.length >= 3 ? parseNumber($(tds[2]).text()) : null,
    });
  });
  return albums;
}

function parseArtistPeaks($) {
  const table = $("table.sortable, table")
    .filter((_, el) => $(el).find("th").text().includes("Peak Date"))
    .first();
  if (!table.length) throw new KworbError("Tabel peaks tidak ditemukan", { code: "EMPTY" });
  const headers = table
    .find("thead th")
    .toArray()
    .map((th) => $(th).text().replace(/\s+/g, " ").trim());
  const countryHeaders = headers.slice(3);
  const tracks = [];
  table.find("tbody tr").each((_, tr) => {
    const tds = $(tr).find("td");
    if (tds.length < 4) return;
    const meta = parseArtistTitleCell($, tds[1]);
    const peaks = {};
    countryHeaders.forEach((code, i) => {
      const raw = $(tds[i + 3]).text().trim();
      peaks[code] = raw === "--" || raw === "" ? null : parseNumber(raw);
    });
    tracks.push({
      peakDate: ($(tds[0]).text().trim() || "").replace(/\//g, "-") || null,
      title: meta.title,
      trackId: meta.trackId,
      kworbUrl: meta.trackUrlKworb,
      streams: parseNumber($(tds[2]).text()),
      peaks,
    });
  });
  return { countries: countryHeaders, tracks };
}

function parseHistoryCell($, td) {
  const $td = $(td);
  const raw = $td.text().replace(/\s+/g, " ").trim();
  if (!raw || raw === "--") return { position: null, streams: null, onChart: false };
  const posText = $td.find("span.p").first().text().trim();
  const streamsText = $td.find("span.s").first().text().trim();
  if (posText || streamsText) {
    return { position: parseNumber(posText), streams: parseNumber(streamsText), onChart: true };
  }
  return { position: null, streams: parseNumber(raw), onChart: parseNumber(raw) != null };
}

function parseTrackHistoryTable($, root) {
  const table = root.find("table").first();
  if (!table.length) return { markets: [], total: null, peak: null, rows: [] };
  const markets = table.find("tr").first().find("th").toArray().slice(1).map((th) => $(th).text().trim());
  let total = null;
  let peak = null;
  const rows = [];
  table.find("tr").slice(1).each((_, tr) => {
    const tds = $(tr).find("td");
    if (!tds.length) return;
    const label = $(tds[0]).text().trim();
    const marketsData = {};
    markets.forEach((code, i) => {
      marketsData[code] = parseHistoryCell($, tds[i + 1]);
    });
    if (label === "Total") {
      total = {};
      for (const [code, cell] of Object.entries(marketsData)) total[code] = cell.streams;
      return;
    }
    if (label === "Peak") {
      peak = marketsData;
      return;
    }
    rows.push({ date: label.replace(/\//g, "-"), markets: marketsData });
  });
  return { markets, total, peak, rows };
}

function parseTrackPage($) {
  const block = $(".subcontainer")
    .filter((_, el) => $(el).text().includes("Title:"))
    .first();
  const titleMatch = block.text().match(/Title:\s*(.+)/);
  const title = titleMatch ? titleMatch[1].split("\n")[0].trim() : null;
  const artists = [];
  const seen = new Set();
  block.find("a").each((_, el) => {
    const href = $(el).attr("href") || "";
    const id = extractIdFromHref(href, "artist");
    const name = $(el).text().trim();
    if (!id || !name || seen.has(id)) return;
    if (/^(weekly|daily|positions|streams|both)$/i.test(name)) return;
    seen.add(id);
    artists.push({ name, id, kworbUrl: kworbArtistUrl(id), spotifyUrl: spotifyUrl("artist", id) });
  });
  return {
    title,
    artists,
    weekly: parseTrackHistoryTable($, $("div.weekly").first()),
    daily: parseTrackHistoryTable($, $("div.daily").first()),
  };
}

function parseCountries($) {
  const countries = [];
  $("table")
    .first()
    .find("tr")
    .each((_, tr) => {
      const tds = $(tr).find("td");
      if (tds.length < 2) return;
      const name = $(tds[0]).text().trim();
      const href = $(tds[1]).find("a").first().attr("href") || "";
      const m = href.match(/country\/([a-z]+)_daily\.html/i);
      if (!name || !m) return;
      const code = m[1].toLowerCase();
      countries.push({
        name,
        code,
        urls: {
          daily: `https://kworb.net/spotify/country/${code}_daily.html`,
          dailyTotals: `https://kworb.net/spotify/country/${code}_daily_totals.html`,
          weekly: `https://kworb.net/spotify/country/${code}_weekly.html`,
          weeklyTotals: `https://kworb.net/spotify/country/${code}_weekly_totals.html`,
        },
      });
    });
  return countries;
}

function parseTopListsIndex($) {
  const songs = [];
  const albums = [];
  $("table").each((idx, table) => {
    $(table)
      .find("tr")
      .each((_, tr) => {
        const tds = $(tr).find("td");
        if (tds.length < 3) return;
        const href = $(tds[1]).find("a").attr("href") || "";
        const item = {
          period: $(tds[0]).text().trim(),
          label: $(tds[1]).text().replace(/\s+/g, " ").trim(),
          streams: parseNumber($(tds[2]).text()),
          path: href,
          url: href ? new URL(href, SOURCE).href : null,
        };
        if (idx === 0) songs.push(item);
        else albums.push(item);
      });
  });
  return { songs, albums };
}

function wrap(meta, data) {
  return { ok: true, source: SOURCE, scrapedAt: new Date().toISOString(), ...meta, ...data };
}

function emptyGuard(list, label) {
  if (!list || list.length === 0) throw new KworbError(`${label} kosong`, { code: "EMPTY" });
}

function applyLimit(list, limit) {
  if (limit == null) return list;
  const n = Number(limit);
  if (!Number.isFinite(n) || n <= 0) return list;
  return list.slice(0, n);
}

function normalizeCountry(code) {
  const value = String(code || '').trim().toLowerCase();
  if (!/^(?:[a-z]{2}|global)$/.test(value)) throw new KworbError('Kode negara tidak valid', { code: 'BAD_INPUT' });
  return value;
}

function normalizePeriod(period) {
  const p = String(period || "daily").toLowerCase();
  if (p !== "daily" && p !== "weekly") {
    throw new KworbError("period harus 'daily' atau 'weekly'", { code: "BAD_INPUT" });
  }
  return p;
}

async function getCountries(options = {}) {
  const { url, html } = await fetchHtml("/spotify/", options);
  const $ = load(html);
  const countries = parseCountries($);
  emptyGuard(countries, "Daftar negara");
  return wrap({ url, title: pageTitle($) }, { count: countries.length, countries });
}

async function getChart(opts = {}) {
  const country = normalizeCountry(opts.country);
  const period = normalizePeriod(opts.period);
  const totals = Boolean(opts.totals);
  const path = `/spotify/country/${country}${totals ? `_${period}_totals.html` : `_${period}.html`}`;
  const { url, html } = await fetchHtml(path, opts);
  const $ = load(html);
  const title = pageTitle($);
  const entries = totals ? parseTotalsChart($, { period }) : parseCurrentChart($, { period });
  emptyGuard(entries, "Chart");
  const sliced = applyLimit(entries, opts.limit);
  return wrap(
    {
      url,
      title,
      country,
      countryName: parseCountryFromTitle(title),
      period,
      totals,
      chartDate: totals ? null : parseChartDateFromTitle(title),
    },
    { count: sliced.length, entries: sliced }
  );
}

async function getMostStreamedArtists(opts = {}) {
  const { url, html } = await fetchHtml("/spotify/artists.html", opts);
  const $ = load(html);
  const entries = applyLimit(parseArtistsLeaderboard($), opts.limit);
  emptyGuard(entries, "Artists");
  return wrap({ url, title: pageTitle($) }, { count: entries.length, entries });
}

async function getListeners(opts = {}) {
  if (opts.all) {
    const pages = [];
    let entries = [];
    for (let page = 1; page <= LISTENERS_LAST_PAGE; page++) {
      const part = await getListeners({ ...opts, all: false, page, limit: undefined });
      pages.push(part.url);
      entries = entries.concat(part.entries);
    }
    entries = applyLimit(entries, opts.limit);
    return wrap(
      { url: pages[0], urls: pages, title: "Spotify top artists by monthly listeners", page: "all" },
      { count: entries.length, entries }
    );
  }
  const page = Number(opts.page || 1);
  if (!Number.isInteger(page) || page < 1 || page > LISTENERS_LAST_PAGE) {
    throw new KworbError(`page listeners harus 1–${LISTENERS_LAST_PAGE}`, { code: "BAD_INPUT" });
  }
  const file = page === 1 ? "listeners.html" : `listeners${page}.html`;
  const { url, html } = await fetchHtml(`/spotify/${file}`, opts);
  const $ = load(html);
  const entries = applyLimit(parseListeners($), opts.limit);
  emptyGuard(entries, "Listeners");
  return wrap({ url, title: pageTitle($), page, pageCount: LISTENERS_LAST_PAGE }, { count: entries.length, entries });
}

async function getTopLists(opts = {}) {
  const { url, html } = await fetchHtml("/spotify/toplists.html", opts);
  const $ = load(html);
  return wrap({ url, title: pageTitle($) }, parseTopListsIndex($));
}

async function getTopSongs(opts = {}) {
  const year = opts.year == null || opts.year === "all" ? "all" : String(opts.year);
  const file = SONG_YEAR_FILES[year] || SONG_YEAR_FILES[Number(year)];
  if (!file) {
    throw new KworbError(`year tidak valid. Gunakan: ${Object.keys(SONG_YEAR_FILES).join(", ")}`, {
      code: "BAD_INPUT",
    });
  }
  const { url, html } = await fetchHtml(`/spotify/${file}`, opts);
  const $ = load(html);
  const entries = applyLimit(parseSimpleStreamsTable($, { splitArtistTitle: true }), opts.limit);
  emptyGuard(entries, "Top songs");
  return wrap({ url, title: pageTitle($), year }, { count: entries.length, entries });
}

async function getTopAlbums(opts = {}) {
  const by = opts.by || "all";
  if (by !== "all" && by !== "least_streamed_track") {
    throw new KworbError("by harus 'all' atau 'least_streamed_track'", { code: "BAD_INPUT" });
  }
  const file = by === "least_streamed_track" ? "albums_least_streamed_track.html" : "albums.html";
  const { url, html } = await fetchHtml(`/spotify/${file}`, opts);
  const $ = load(html);
  const entries = applyLimit(parseSimpleStreamsTable($, { splitArtistTitle: true, kind: "album" }), opts.limit);
  emptyGuard(entries, "Top albums");
  return wrap({ url, title: pageTitle($), by }, { count: entries.length, entries });
}

async function getArtist(idOrUrl, opts = {}) {
  const id = extractSpotifyId(idOrUrl, "artist");
  const include = opts.include || ["songs", "albums", "peaks"];
  const result = {
    artistId: id,
    urls: {
      songs: kworbArtistUrl(id, "songs"),
      albums: kworbArtistUrl(id, "albums"),
      peaks: kworbArtistUrl(id),
      spotify: spotifyUrl("artist", id),
    },
    name: null,
  };

  if (include.includes("songs")) {
    const { url, html } = await fetchHtml(`/spotify/artist/${id}_songs.html`, opts);
    const $ = load(html);
    const parsed = parseArtistSongs($);
    const title = pageTitle($);
    result.name = title ? title.replace(/\s*-\s*Spotify Top Songs.*/i, "").trim() : null;
    result.songs = {
      url,
      title,
      summary: parsed.summary,
      count: applyLimit(parsed.songs, opts.limit).length,
      entries: applyLimit(parsed.songs, opts.limit),
    };
  }
  if (include.includes("albums")) {
    const { url, html } = await fetchHtml(`/spotify/artist/${id}_albums.html`, opts);
    const $ = load(html);
    const albums = parseArtistAlbums($);
    const title = pageTitle($);
    if (!result.name) result.name = title ? title.replace(/\s*-\s*Spotify Top Albums.*/i, "").trim() : null;
    result.albums = { url, title, count: albums.length, entries: albums };
  }
  if (include.includes("peaks")) {
    const { url, html } = await fetchHtml(`/spotify/artist/${id}.html`, opts);
    const $ = load(html);
    const peaks = parseArtistPeaks($);
    const title = pageTitle($);
    if (!result.name) result.name = title ? title.replace(/\s*-\s*Spotify Chart History.*/i, "").trim() : null;
    result.peaks = {
      url,
      title,
      note: "Total streams di halaman peaks hanya menghitung waktu di Top 200.",
      countries: peaks.countries,
      count: peaks.tracks.length,
      entries: applyLimit(peaks.tracks, opts.limit),
    };
  }
  return wrap({ url: result.urls.songs }, result);
}

async function getTrack(idOrUrl, opts = {}) {
  const id = extractSpotifyId(idOrUrl, "track");
  const period = opts.period ? String(opts.period).toLowerCase() : "both";
  if (!["daily", "weekly", "both"].includes(period)) {
    throw new KworbError("period harus daily, weekly, atau both", { code: "BAD_INPUT" });
  }
  const { url, html } = await fetchHtml(`/spotify/track/${id}.html`, opts);
  const $ = load(html);
  const parsed = parseTrackPage($);
  if (!parsed.title) throw new KworbError("Statistik lagu belum tersedia", { code: "EMPTY" });
  const history = {};
  if (period === "weekly" || period === "both") history.weekly = parsed.weekly;
  if (period === "daily" || period === "both") history.daily = parsed.daily;
  return wrap(
    { url, title: pageTitle($), trackId: id, spotifyUrl: spotifyUrl("track", id) },
    { trackTitle: parsed.title, artists: parsed.artists, history }
  );
}

const kworb = {
  getCountries,
  getChart,
  getMostStreamedArtists,
  getListeners,
  getTopLists,
  getTopSongs,
  getTopAlbums,
  getArtist,
  getTrack,
  extractSpotifyId,
  supportedYears: Object.freeze(Object.keys(SONG_YEAR_FILES)),
  listenerPageCount: LISTENERS_LAST_PAGE,
  KworbError,
};

module.exports = kworb;
