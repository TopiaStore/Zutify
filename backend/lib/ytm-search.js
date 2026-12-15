'use strict';
   
                                                                         
                                                                       
                                                                           
  
                                                 
                                                                               
                                                                           
                                                                             
                                                                           
                                                                            
                 
  
             
                                                                         
                                                                            
  
                                                                             
   

const FILTERS = {
  songs: 'EgWKAQIIAWoKEAoQAxAEEAkQBQ==',
  videos: 'EgWKAQIQAWoKEAoQAxAEEAkQBQ==',
  albums: 'EgWKAQIYAWoKEAoQAxAEEAkQBQ==',
  artists: 'EgWKAQIgAWoKEAoQAxAEEAkQBQ==',
  playlists: 'EgeKAQQoAEABagoQChADEAQQCRAF',
  all: null
};

const CLIENT = {
  clientName: 'WEB_REMIX',
  clientVersion: '1.20260213.01.00',
  hl: process.env.YTM_HL || 'en',
  gl: process.env.YTM_GL || 'US',
  platform: 'DESKTOP'
};

const API_KEY = String(process.env.YT_MUSIC_API_KEY || '').trim();
const ENDPOINT = 'https://music.youtube.com/youtubei/v1/search?prettyPrint=false' + (API_KEY ? '&key=' + encodeURIComponent(API_KEY) : '');
const CACHE_TTL = 5 * 60 * 1000;
const cache = new Map();

function cacheKey(query, filter, limit) {
  return filter + '|' + limit + '|' + query.toLowerCase();
}

   
                         
                        
                                                                          
                          
   
async function searchYouTubeMusic(query, filter = 'all', limit = 20) {
  if (!query || typeof query !== 'string' || !query.trim()) {
    throw new Error('Query is required and must be a non-empty string');
  }
  const params = FILTERS[filter] ?? null;
  if (filter !== 'all' && !params) {
    throw new Error('Invalid filter. Allowed: ' + Object.keys(FILTERS).join(', '));
  }

  const key = cacheKey(query.trim(), filter, limit);
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.data;

  const body = {
    context: {
      client: {
        clientName: CLIENT.clientName,
        clientVersion: CLIENT.clientVersion,
        hl: CLIENT.hl,
        gl: CLIENT.gl,
        platform: CLIENT.platform
      }
    },
    query: query.trim()
  };
  if (params) body.params = params;

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    'Origin': 'https://music.youtube.com',
    'Referer': 'https://music.youtube.com/',
    'X-YouTube-Client-Name': '67',
    'X-YouTube-Client-Version': CLIENT.clientVersion
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let response;
  try {
    response = await fetch(ENDPOINT, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal });
  } catch (error) {
    if (error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      throw new Error('Request timeout (15s)');
    }
    throw new Error('Network error: ' + (error && error.message));
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error('HTTP ' + response.status + ': ' + String(text).slice(0, 200));
  }

  const data = await response.json();
  const results = parseSearchResults(data, limit);
  const payload = { query: query.trim(), filter, count: results.length, results };

  cache.set(key, { data: payload, expiresAt: Date.now() + CACHE_TTL });
  if (cache.size > 100) cache.delete(cache.keys().next().value);
  return payload;
}

function parseSearchResults(data, limit) {
  const results = [];
  const contents =
    data?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.sectionListRenderer?.contents || [];

  for (const section of contents) {
    const shelf = section.musicShelfRenderer;
    if (!shelf) continue;
    const category = shelf.title?.runs?.[0]?.text || 'Results';
    for (const item of shelf.contents || []) {
      if (results.length >= limit) break;
      const renderer = item.musicResponsiveListItemRenderer || item.musicTwoRowItemRenderer;
      if (!renderer) continue;
      const parsed = parseItem(renderer, category);
      if (parsed) results.push(parsed);
    }
    if (results.length >= limit) break;
  }
  return results;
}

function parseItem(renderer, category) {
  const title =
    renderer.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.text ||
    renderer.title?.runs?.[0]?.text ||
    null;
  if (!title) return null;

  let videoId = null;
  let browseId = null;
  let playlistId = null;

  const nav =
    renderer.navigationEndpoint ||
    renderer.overlay?.musicItemThumbnailOverlayRenderer?.content
      ?.musicPlayButtonRenderer?.playNavigationEndpoint ||
    renderer.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint;

  if (nav?.watchEndpoint) videoId = nav.watchEndpoint.videoId || null;
  if (nav?.browseEndpoint) {
    browseId = nav.browseEndpoint.browseId || null;
    if (browseId?.startsWith('VL')) playlistId = browseId.slice(2);
  }
  if (!videoId && renderer.playlistItemData?.videoId) videoId = renderer.playlistItemData.videoId;

  const artists = [];
  const flex1 = renderer.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
  for (const run of flex1) {
    const id = run.navigationEndpoint?.browseEndpoint?.browseId;
    if (id && !id.startsWith('MPRE') && !id.startsWith('VL')) artists.push({ name: run.text, id });
  }

  let album = null;
  for (const run of flex1) {
    const id = run.navigationEndpoint?.browseEndpoint?.browseId;
    if (id?.startsWith('MPRE')) { album = { name: run.text, id }; break; }
  }

  let duration = null;
  const fixed = renderer.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.[0]?.text;
  if (fixed && /^\d+:\d+/.test(fixed)) duration = fixed;
  if (!duration) {
    // Shelf "Songs" kadang menaruh durasi di ujung flexColumns[1] ("Oasis • 4:19").
    const joined = flex1.map((run) => run.text).join(' ');
    const match = joined.match(/(\d{1,2}):(\d{2})\s*$/);
    if (match) duration = match[1] + ':' + match[2];
  }

  const thumbnails =
    renderer.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    renderer.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    [];

  let resultType = 'unknown';
  if (videoId && !browseId) resultType = category.toLowerCase().includes('video') ? 'video' : 'song';
  else if (browseId?.startsWith('MPRE')) resultType = 'album';
  else if (browseId?.startsWith('UC')) resultType = 'artist';
  else if (playlistId || browseId?.startsWith('VL')) resultType = 'playlist';
  else if (category) resultType = category.toLowerCase().replace(/s$/, '');

  return {
    resultType,
    musicVideoType: nav?.watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType || '',
    category,
    title,
    videoId,
    browseId,
    playlistId,
    artists: artists.length ? artists : null,
    album,
    duration,
    thumbnails: thumbnails.map((t) => ({ url: t.url, width: t.width, height: t.height }))
  };
}

// Samakan bentuk data dengan yang dipakai UI Zutify ("3:42" → "3.42").
function durationToSiteValue(value) {
  const match = String(value || '').match(/^(\d+):(\d{2})$/);
  if (!match) return '';
  return match[1] + '.' + match[2];
}

   
                                                                    
                                                                                                                                                        
   
function toSiteSongs(payload, { limit = 20, toHDThumbnail } = {}) {
  const items = (payload && Array.isArray(payload.results)) ? payload.results : [];
  const songs = [];
  const seen = new Set();

  for (const item of items) {
    if (songs.length >= limit) break;
    const videoId = item && item.videoId;
    if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;
    seen.add(videoId);

    const thumbs = Array.isArray(item.thumbnails) ? item.thumbnails : [];
    const rawThumb = thumbs.length ? thumbs[thumbs.length - 1].url : '';
    const thumbnail = typeof toHDThumbnail === 'function' ? toHDThumbnail(rawThumb, videoId) : rawThumb;
    const artistNames = (item.artists || []).map((a) => a && a.name).filter(Boolean);

    songs.push({
      title: item.title || '',
      videoId,
      thumbnail,
      url: 'https://music.youtube.com/watch?v=' + videoId,
      artist: artistNames.join(', '),
      artistId: (item.artists && item.artists[0] && item.artists[0].id) || '',
      album: (item.album && item.album.name) || '',
      albumId: (item.album && item.album.id) || '',
      duration: durationToSiteValue(item.duration)
    });
  }
  return songs;
}

module.exports = { searchYouTubeMusic, toSiteSongs, parseSearchResults, parseItem, FILTERS, CLIENT, API_KEY };
