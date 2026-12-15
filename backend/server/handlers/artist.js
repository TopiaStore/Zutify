const https = require('https');
// Kunci publik YouTube Music Web (bukan rahasia) sebagai fallback.
const PUBLIC_YT_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
const API_KEY = String(process.env.YT_MUSIC_API_KEY || '').trim() || PUBLIC_YT_KEY;

function contentsShelf(data) {
    // Kumpulan section dari tab pertama halaman artis.
    const tabs = data?.contents?.singleColumnBrowseResultsRenderer?.tabs || [];
    const out = [];
    for (const tab of tabs) {
        const contents = tab?.tabRenderer?.content?.sectionListRenderer?.contents || [];
        for (const sec of contents) out.push(sec);
    }
    return out;
}

function getRunsText(r) { return Array.isArray(r) ? r.map(x=>x.text||'').join('') : ''; }
function removeKeysRecursive(o, k) { if(!o||typeof o!=='object')return; if(Array.isArray(o)){o.forEach(i=>removeKeysRecursive(i,k));return;} for(const key of Object.keys(o)){if(k.includes(key))delete o[key];else if(typeof o[key]==='object')removeKeysRecursive(o[key],k);} }

function toHDThumbnail(url, videoId) {
    if (!url && videoId) return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    if (!url) return '';
    let hd = String(url);
    if (hd.includes('googleusercontent.com') || hd.includes('ggpht.com') || hd.includes('ytimg.com')) {
        if (/=w\d+-h\d+/i.test(hd)) {
            hd = hd.replace(/=w\d+-h\d+[^?#]*/i, '=w800-h800-l90-rj');
        } else if (/=s\d+/i.test(hd)) {
            hd = hd.replace(/=s\d+[^?#]*/i, '=s800-c-k-c0x00ffffff-no-rj');
        } else if (/=w\d+/i.test(hd)) {
            hd = hd.replace(/=w\d+[^?#]*/i, '=w800-h800-l90-rj');
        }
    }
    if (hd.includes('i.ytimg.com/vi/') || hd.includes('img.youtube.com/vi/')) {
        hd = hd.split('?')[0];
        hd = hd.replace(/(hqdefault|mqdefault|sddefault|default)\.jpg/i, 'hqdefault.jpg');
    }
    return hd;
}
function transformThumbs(thumbs, videoId) {
    if (!Array.isArray(thumbs) || thumbs.length === 0) {
        return videoId ? [{ url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` }] : [];
    }
    return thumbs.map(t => ({ ...t, url: toHDThumbnail(t.url, videoId) }));
}

function makeRequest(o, p) {
    return new Promise((resolve, reject) => {
        const r = https.request(o, res => { let d=''; res.on('data', c=>d+=c); res.on('end', ()=>{ try{resolve(JSON.parse(d));}catch(e){resolve(d);} }); });
        r.on('error', reject); r.on('timeout', ()=>{ r.destroy(); reject(new Error('Timeout')); });
        if(p) r.write(JSON.stringify(p)); r.end();
    });
}

module.exports = async (req, res) => {
    if (req.method === 'OPTIONS') { res.status(200).end(); return; }
    if (req.method !== 'GET') { res.status(405).json({ status: false, message: 'Method not allowed' }); return; }
    const artistId = (req.query.id || '').trim();
    if (!artistId) { res.status(400).json({ status: false, message: 'Parameter id wajib diisi' }); return; }

    try {
        const data = await makeRequest({
            hostname: 'music.youtube.com', path: '/youtubei/v1/browse' + (API_KEY ? '?key=' + encodeURIComponent(API_KEY) : ''), method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 Chrome/120.0.0.0', 'Origin': 'https://music.youtube.com' },
            timeout: 15000
        }, { context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20240101.00.00', hl: 'en', gl: 'ID' } }, browseId: artistId });

        let name='', thumbnails=[], description='', subscriberCount='', monthlyListeners='', songsPlaylistId='', videosPlaylistId='';
        const topSongs=[], topAlbums=[], topSingles=[], topVideos=[], featuredOn=[], playlists=[], similarArtists=[];
        // Subjudul kartu carousel ("Single • 2026", "Tulus • 19M views",
        // "8.12M monthly audience") dipecah supaya UI tidak menampilkan
        // potongan mentah sebagai "artis".
        const splitSubtitle = (runs) => {
            const parts = (runs || []).map(r => String(r.text || '')).join('').split('\u2022').map(x => x.trim()).filter(Boolean);
            const out = { parts };
            for (const part of parts) {
                if (/^(19|20)\d{2}$/.test(part)) out.year = part;
                else if (/^(album|single|ep|playlist)$/i.test(part)) out.kind = part;
                else if (/views?$/i.test(part)) out.views = part;
                else if (/monthly audience|listeners?/i.test(part)) out.listeners = part;
                else if (!out.artist) out.artist = part;
            }
            return out;
        };
        try {
            const h = data?.header?.musicImmersiveHeaderRenderer || data?.header?.musicVisualHeaderRenderer || {};
            name = getRunsText(h.title?.runs||[]);
            description = getRunsText(h.description?.runs||[]);
            subscriberCount = getRunsText(h.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText?.runs||[]);
            monthlyListeners = getRunsText(h.monthlyListenerCount?.runs||[]) || String(h.monthlyListenerCount?.accessibility?.accessibilityData?.label || '');
            // Deskripsi "Tentang" berada di shelf terpisah (musicDescriptionShelfRenderer).
            const desc = (contentsShelf(data).find(x => x?.musicDescriptionShelfRenderer) || {}).musicDescriptionShelfRenderer;
            if (!description) description = getRunsText(desc?.description?.runs||[]);
            if (!subscriberCount) subscriberCount = getRunsText(desc?.subheader?.runs||[]);
            thumbnails = transformThumbs(h.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || []);
            const tabs = data?.contents?.singleColumnBrowseResultsRenderer?.tabs || [];
            for (const tab of tabs) {
                const contents = tab?.tabRenderer?.content?.sectionListRenderer?.contents || [];
                for (const sec of contents) {
                    if (sec.musicShelfRenderer) {
                        const shelfTitle = getRunsText(sec.musicShelfRenderer.title?.runs||[]);
                        const moreId = sec.musicShelfRenderer.bottomEndpoint?.browseEndpoint?.browseId || sec.musicShelfRenderer.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';
                        if (moreId && (!songsPlaylistId || /song/i.test(shelfTitle))) songsPlaylistId = moreId;
                        for (const item of sec.musicShelfRenderer.contents || []) {
                            if (item.musicResponsiveListItemRenderer) {
                                const i = item.musicResponsiveListItemRenderer;
                                const videoId = i.playlistItemData?.videoId||'';
                                const rawThumbs = i.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails||[];
                                const thumbnails = transformThumbs(rawThumbs, videoId);
                                const col = (n) => getRunsText(i.flexColumns?.[n]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs||[]);
                                const sub = col(1);
                                const clock = sub.match(/(\d{1,2}:\d{2})/);
                                topSongs.push({
                                    videoId,
                                    title: col(0),
                                    artist: sub.split('\u2022')[0].trim(),
                                    duration: clock ? clock[1] : '',
                                    plays: col(2) || '',
                                    album: col(3) || '',
                                    thumbnails
                                });
                            }
                        }
                    }
                    if (sec.musicCarouselShelfRenderer) {
                        const car = sec.musicCarouselShelfRenderer;
                        const ht = getRunsText(car.header?.musicCarouselShelfBasicHeaderRenderer?.title?.runs||[]);
                        const moreBrowse = car.header?.musicCarouselShelfBasicHeaderRenderer?.moreContentButton?.buttonRenderer?.navigationEndpoint?.browseEndpoint?.browseId || '';
                        if (/video/i.test(ht) && moreBrowse && moreBrowse.startsWith('VL')) videosPlaylistId = moreBrowse;
                        for (const item of car.contents || []) {
                            if (item.musicTwoRowItemRenderer) {
                                const it = item.musicTwoRowItemRenderer;
                                const rawItemThumbs = it.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails||[];
                                const vId = it.navigationEndpoint?.watchEndpoint?.videoId||'';
                                const meta = splitSubtitle(it.subtitle?.runs);
                                const parsed = { name: getRunsText(it.title?.runs||[]), artist: getRunsText(it.subtitle?.runs||[]), subtitle: meta.parts.join(' \u2022 '), year: meta.year || '', kind: meta.kind || '', views: meta.views || '', listeners: meta.listeners || '', owner: meta.artist || '', browseId: it.navigationEndpoint?.browseEndpoint?.browseId || it.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '', thumbnails: transformThumbs(rawItemThumbs, vId) };
                                if (/album/i.test(ht)) topAlbums.push(parsed);
                                else if (/singles|ep/i.test(ht)) topSingles.push(parsed);
                                else if (/video|live performance/i.test(ht)) { parsed.videoId = it.navigationEndpoint?.watchEndpoint?.videoId||''; parsed.live = /live/i.test(ht); topVideos.push(parsed); }
                                else if (/playlist/i.test(ht)) playlists.push(parsed);
                                else if (/featured/i.test(ht)) featuredOn.push(parsed);
                                else if (/similar|fans/i.test(ht)) similarArtists.push(parsed);
                            }
                        }
                    }
                }
            }
        } catch(e) {}

        const result = { status: true, input: { id: artistId }, result: { artistId, name, description, subscriberCount, monthlyListeners, thumbnails, songsPlaylistId, videosPlaylistId, topSongs, topAlbums, topSingles, topVideos, playlists, featuredOn, similarArtists, creator: 'Rikiz' } };
        removeKeysRecursive(result, ['creator']);
        // Bersihkan nilai kosong supaya klien tidak menampilkan baris kosong.
        Object.keys(result.result).forEach((key) => {
            const value = result.result[key];
            if (value === '' || value === null || value === undefined) delete result.result[key];
        });
        res.status(200).json(result);
    } catch(e) { res.status(500).json({ status: false, message: 'Gagal: '+e.message }); }
};