'use strict';

const API_ENDPOINT = 'https://api.betterlyrics.org/getLyrics';

function parseDurationSeconds(value) {
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric >= 100) return Math.round(numeric);

  const raw = String(value ?? '').trim();
  if (!raw) return 0;

  // Clock forms: M:SS, H:MM:SS, with an optional decimal fraction on seconds.
  const clock = raw.split(':');
  if (clock.length === 2 || clock.length === 3) {
    const secondsPart = clock.pop().replace(',', '.');
    const seconds = Number(secondsPart);
    const minutes = Number(clock.pop());
    const hours = clock.length ? Number(clock.pop()) : 0;
    if ([seconds, minutes, hours].every(Number.isFinite) && seconds >= 0 && seconds < 60 && minutes >= 0 && minutes < 60 && hours >= 0) {
      return Math.round(hours * 3600 + minutes * 60 + seconds);
    }
  }

  // YouTube Music search commonly returns M.SS (for example, 4.02 = 242 sec).
  const minuteDecimal = raw.match(/^(\d{1,3})[.](\d{2})$/);
  if (minuteDecimal && Number(minuteDecimal[2]) < 60) return Number(minuteDecimal[1]) * 60 + Number(minuteDecimal[2]);

  return Number.isFinite(numeric) && numeric > 0 ? Math.round(numeric) : 0;
}

function parseTtmlTime(value) {
  let raw = String(value ?? '').trim().replace(/^npt=/i, '').replace(/s$/i, '').replace(',', '.');
  if (!raw) return null;
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Number(raw);

  const parts = raw.split(':');
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => part === '' || !Number.isFinite(Number(part)))) return null;
  const seconds = Number(parts.pop());
  const minutes = Number(parts.pop());
  const hours = parts.length ? Number(parts.pop()) : 0;
  if (seconds < 0 || seconds >= 60 || minutes < 0 || minutes >= 60 || hours < 0) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

function decodeXmlEntities(value) {
  return String(value ?? '').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
    const name = entity.toLowerCase();
    if (name === 'amp') return '&';
    if (name === 'lt') return '<';
    if (name === 'gt') return '>';
    if (name === 'quot') return '"';
    if (name === 'apos') return "'";
    const code = name.startsWith('#x') ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    try { return Number.isFinite(code) ? String.fromCodePoint(code) : match; }
    catch { return '\uFFFD'; }
  });
}

function parseAttributes(value) {
  const output = {};
  const regex = /([\w:.-]+)\s*=\s*(["'])(.*?)\2/g;
  let match;
  while ((match = regex.exec(String(value ?? '')))) output[match[1].split(':').pop()] = decodeXmlEntities(match[3]);
  return output;
}

// Removing markup without inserting spaces preserves BetterLyrics' deliberate
// distinction between adjacent syllable spans and whitespace between words.
function visibleFragment(value) {
  return decodeXmlEntities(String(value ?? '')
    .replace(/<br\b[^>]*\/?>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, ''));
}

function visibleText(value) {
  return visibleFragment(value).replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseBetterLyricsTtml(ttml) {
  if (typeof ttml !== 'string' || !ttml.trim() || ttml.length > 2_000_000) return [];
  const body = ttml.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i)?.[1] || ttml;
  const paragraphs = [...body.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p\s*>/gi)];
  const lines = [];

  for (const paragraph of paragraphs) {
    const attrs = parseAttributes(paragraph[1]);
    const content = paragraph[2];
    const spans = [...content.matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span\s*>/gi)];
    const segments = [];
    let cursor = 0;

    for (const span of spans) {
      // Whitespace lives between TTML span elements, not inside them. Attach it
      // to the preceding timed segment so karaoke text keeps natural word gaps.
      const separator = visibleFragment(content.slice(cursor, span.index));
      if (segments.length && separator) segments[segments.length - 1].text += separator;

      const segmentAttrs = parseAttributes(span[1]);
      const text = visibleFragment(span[2]);
      if (text.trim()) {
        segments.push({
          time: parseTtmlTime(segmentAttrs.begin),
          end: parseTtmlTime(segmentAttrs.end),
          text,
        });
      }
      cursor = span.index + span[0].length;
    }

    const trailingText = visibleFragment(content.slice(cursor));
    if (segments.length && trailingText) segments[segments.length - 1].text += trailingText;

    const text = visibleText(content);
    if (!text) continue;
    const firstTimedSegment = segments.find((segment) => Number.isFinite(segment.time));
    const lastTimedSegment = [...segments].reverse().find((segment) => Number.isFinite(segment.end));
    const time = parseTtmlTime(attrs.begin) ?? firstTimedSegment?.time ?? null;
    const endTime = parseTtmlTime(attrs.end) ?? lastTimedSegment?.end ?? null;
    const timedSegments = segments.filter((segment) => Number.isFinite(segment.time));
    lines.push({ time, endTime, text, ...(timedSegments.length ? { segments: timedSegments } : {}) });
  }

  return lines.filter((line) => Number.isFinite(line.time)).sort((a, b) => a.time - b.time);
}

async function getBetterLyrics({ title, artist, album = '', duration = '', videoId = '' } = {}, options = {}) {
  if (!String(title || '').trim() || !String(artist || '').trim()) return null;

  const params = new URLSearchParams({
    s: String(title).trim().slice(0, 250),
    a: String(artist).trim().slice(0, 250),
    al: String(album || '').trim().slice(0, 250),
    d: String(parseDurationSeconds(duration)),
  });
  if (/^[A-Za-z0-9_-]{11}$/.test(String(videoId || ''))) params.set('videoId', videoId);

  const requestedTimeout = Number(options.timeoutMs ?? process.env.BETTERLYRICS_TIMEOUT_MS ?? 3200);
  const timeoutMs = Number.isFinite(requestedTimeout) ? Math.max(800, Math.min(10000, requestedTimeout)) : 3200;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { Accept: 'application/json' };
    const apiKey = String(process.env.BETTERLYRICS_API_KEY || '').trim();
    if (apiKey) headers['X-API-Key'] = apiKey;
    const response = await fetch(`${API_ENDPOINT}?${params}`, { headers, signal: controller.signal });
    if (!response.ok) return null;
    const data = await response.json().catch(() => null);
    if (!data || typeof data.ttml !== 'string') return null;

    const lines = parseBetterLyricsTtml(data.ttml);
    if (lines.length < 2) return null;
    const score = Number(data.score);
    if (Number.isFinite(score) && score < 0.45) return null;
    return { lines, score: Number.isFinite(score) ? score : null, durationSeconds: parseDurationSeconds(duration) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { getBetterLyrics, parseBetterLyricsTtml, parseTtmlTime, parseDurationSeconds };
