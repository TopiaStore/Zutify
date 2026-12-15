import { artworkUrl } from '../lib/cover.js';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Cast, Heart, Pause, Play, Shuffle, X } from 'lucide-react';
import { getApi } from '../lib/api.js';
import { applyTint, tintFromImage, tintFromString } from '../lib/palette.js';
import { usePlayer } from './PlayerContext.jsx';
import SongActionsMenu from './SongActionsMenu.jsx';

const validVideo = (id) => /^[A-Za-z0-9_-]{11}$/.test(String(id || ''));
const thumb = (list) => (Array.isArray(list) && list.length ? list[list.length - 1].url : '');
const songDuration = (value) => {
  const text = String(value || '').trim();
  const clock = text.match(/^(\d{1,2}):(\d{2})$/);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  return 0;
};

const toTrack = (song, fallbackArtist, fallbackArt = '') => ({
  id: `live:${song.videoId}`,
  videoId: song.videoId,
  title: song.title || 'Lagu tanpa judul',
  artist: song.artist && !/unknown artist|^unknown$/i.test(song.artist) ? song.artist : fallbackArtist,
  artistId: song.artistId || '',
  album: song.album || '',
  artwork: thumb(song.thumbnails) || fallbackArt || `https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg`,
  duration: songDuration(song.duration),
  durationLabel: /^\d{1,2}:\d{2}$/.test(String(song.duration || '')) ? song.duration : '',
  plays: song.plays || '',
  isRemote: true,
});

// Subjudul kartu dalam bahasa Indonesia: "Single • 2026", "19M views" → "19 jt tayangan",
// "8.12M monthly audience" → "8,12 jt audiens bulanan".
function cardSubtitle(item) {
  const parts = [];
  if (item.kind) parts.push(/single/i.test(item.kind) ? 'Single' : /ep/i.test(item.kind) ? 'EP' : /playlist/i.test(item.kind) ? 'Playlist' : 'Album');
  if (item.year) parts.push(item.year);
  if (item.views) parts.push(idLabel(item.views.replace(/views?/i, ''), 'tayangan'));
  if (item.listeners) parts.push(idLabel(item.listeners, 'audiens bulanan'));
  if (!parts.length && item.owner) parts.push(item.owner);
  if (!parts.length && item.artist && !/^\d{4}$/.test(item.artist)) parts.push(item.artist);
  if (!parts.length && item.artist) parts.push(item.artist);
  return parts.join(' • ');
}

// Sheet koleksi di dalam halaman artis: album, single, playlist, atau daftar
// lengkap "Lagu teratas". Memakai /api/album (menerima MPREb… dan VL…/PL…).
function CollectionSheet({ collection, artistName, onClose, onNotify, onOpenPlayer, isLiked, onToggleLike }) {
  const { playQueue, playRemoteTrack, currentId, isPlaying, isBuffering, togglePlayback } = usePlayer();
  const [state, setState] = useState({ loading: true, result: null, error: '' });
  const [retry, setRetry] = useState(0);
  const latestPlay = useRef(0), currentIdRef = useRef(currentId);
  currentIdRef.current = currentId;
  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true, result: null, error: '' });
    getApi('album', { id: collection.id }, { signal: controller.signal })
      .then((payload) => { if (!controller.signal.aborted) setState({ loading: false, result: payload.result || {}, error: '' }); })
      .catch((error) => { if (!controller.signal.aborted) setState({ loading: false, result: null, error: error?.message || 'Koleksi belum tersedia.' }); });
    return () => controller.abort();
  }, [collection.id, retry]);
  const result = state.result || {};
  const title = collection.kindLabel === 'Semua lagu' || !result.title || result.title === 'Unknown' || result.title === 'Unknown Album' ? collection.title : result.title;
  const ownerName = result.artist || collection.artist || artistName;
  const art = artworkUrl(thumb(result.thumbnails) || collection.artwork || '');
  const tracks = (result.songs || []).filter((song) => validVideo(song.videoId)).map((song) => toTrack(song, ownerName, thumb(result.thumbnails) || collection.artwork || ''));
  const meta = [result.kind ? (/single/i.test(result.kind) ? 'Single' : /ep/i.test(result.kind) ? 'EP' : 'Album') : collection.kindLabel || '', result.year || collection.year || '', tracks.length ? `${tracks.length} lagu` : ''].filter(Boolean).join(' • ');
  async function playOne(track, index) {
    const request = ++latestPlay.current;
    try { await playQueue(tracks, index); if (request === latestPlay.current && currentIdRef.current === track.id) onOpenPlayer?.(); }
    catch (error) { if (request === latestPlay.current) onNotify?.(error?.message || 'Sumber audio tidak tersedia untuk lagu ini.'); }
  }
  useEffect(() => {
    function onKeyDown(event) { if (event.key === 'Escape') { event.preventDefault(); onClose(); } }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);
  return <div className="yt-artist__sheetwrap" role="dialog" aria-modal="true" aria-label={title}>
    <button type="button" className="yt-artist__sheetback" aria-label="Tutup" onClick={onClose} />
    <section className="yt-artist__sheet">
      <header className="yt-artist__sheethead">
        <img src={art} alt="" onError={(event) => { event.currentTarget.src = '/assets/music-cover.svg'; }} className={collection.round ? 'is-round' : ''} />
        <div className="yt-artist__sheettitle"><strong>{title}</strong><small>{[ownerName, meta].filter(Boolean).join(' • ')}</small></div>
        <button type="button" className="yt-artist__round" aria-label="Tutup" onClick={onClose}><X size={20} /></button>
      </header>
      <div className="yt-artist__sheetactions">
        <button type="button" className="yt-artist__subscribe is-on" disabled={!tracks.length} onClick={() => { playQueue(tracks, 0); onOpenPlayer?.(); }}><Play size={17} fill="currentColor" strokeWidth={0} /> Putar semua</button>
        <button type="button" className="yt-artist__circle" aria-label="Acak" disabled={!tracks.length} onClick={() => { playQueue([...tracks].sort(() => Math.random() - 0.5), 0); onOpenPlayer?.(); }}><Shuffle size={18} /></button>
      </div>
      <div className="yt-artist__sheetbody">
        {state.loading ? <div className="yt-artist__skeleton" aria-label="Memuat koleksi"><i /><i /><i /><i /></div> : null}
        {state.error ? <div className="yt-artist__error" role="alert"><p>{state.error}</p><button type="button" onClick={() => setRetry((value) => value + 1)}>Coba lagi</button></div> : null}
        {!state.loading && !state.error ? (tracks.length ? <ol className="yt-artist__list">{tracks.map((track, index) => {
          const playingThis = currentId === track.id;
          const liked = typeof isLiked === 'function' && isLiked(track.id);
          return <li key={track.id} className={playingThis ? 'is-current' : ''}>
            <button type="button" className="yt-artist__song" onClick={() => { if (!playingThis) { playOne(track, index); return; } if (!isPlaying && !isBuffering) togglePlayback(); onOpenPlayer?.(); }} aria-label={playingThis ? `Buka pemutar ${track.title}` : `Putar ${track.title}`}>
              <span className="yt-artist__index">{playingThis && isPlaying ? <Pause size={14} fill="currentColor" strokeWidth={0} /> : index + 1}</span>
              <span className="yt-artist__songtext"><strong>{track.title}</strong><small>{[track.artist, track.durationLabel].filter(Boolean).join(' • ')}</small></span>
            </button>
            <div className="yt-artist__songtools">
              <button type="button" aria-label={liked ? `Hapus ${track.title} dari suka` : `Sukai ${track.title}`} aria-pressed={liked} onClick={() => onToggleLike?.(track.id, track)}><Heart size={18} fill={liked ? 'currentColor' : 'none'} /></button>
              <SongActionsMenu track={track} vertical className="song-menu--on-dark" />
            </div>
          </li>;
        })}</ol> : <p className="yt-artist__empty">Belum ada lagu yang bisa diputar di koleksi ini.</p>) : null}
      </div>
    </section>
  </div>;
}

// Halaman artis gaya YouTube Music: hero gelap bertint warna foto, judul besar,
// "Berlangganan" + shuffle + radio, tentang, lalu daftar "Lagu teratas".
// Data diambil dari /api/artist (id kanal YouTube Music).
export default function ArtistProfile({ artist, onClose, onNotify, onOpenPlayer, onOpenArtist, isLiked, onToggleLike }) {
  const { playRemoteTrack, playQueue, currentId, isPlaying, togglePlayback, track: nowPlaying, hasPlaybackSession, isBuffering } = usePlayer();
  const [heroBroken, setHeroBroken] = useState(false);
  useEffect(() => { setHeroBroken(false); }, [artist?.id]);
  const showNow = Boolean(nowPlaying?.title) && (hasPlaybackSession || isPlaying || isBuffering);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const [subscribed, setSubscribed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const latestPlay = useRef(0), currentIdRef = useRef(currentId);
  currentIdRef.current = currentId;
  const [tint, setTint] = useState(() => tintFromString(artist?.name || 'Zutify'));
  const [collection, setCollection] = useState(null);
  const rootRef = useRef(null);
  const scrollRef = useRef(null);

  const artistId = artist?.id || '';
  const name = state.data?.name || artist?.title || artist?.name || 'Artis';

  useEffect(() => {
    if (!artistId) return undefined;
    const controller = new AbortController();
    setState({ loading: true, data: null, error: '' });
    // Pindah ke artis lain (dari "Artis serupa"): reset tampilan & gulir ke atas.
    setCollection(null); setExpanded(false); setSubscribed(false);
    setTint(tintFromString(artist?.name || artist?.title || 'Zutify'));
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    getApi('artist', { id: artistId }, { signal: controller.signal })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setState({ loading: false, data: payload.result || {}, error: '' });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ loading: false, data: null, error: error?.message || 'Halaman artis belum tersedia.' });
      });
    return () => controller.abort();
  }, [artistId, retry]);

  const data = state.data || {};
  const originalHero = thumb(data.thumbnails) || artist?.artwork || artist?.cover || '';
  const hero = originalHero ? artworkUrl(originalHero) : '';
  const songs = (data.topSongs || []).filter((song) => validVideo(song.videoId)).slice(0, 12).map((song) => toTrack(song, name));
  const videos = (data.topVideos || []).filter((video) => validVideo(video.videoId)).slice(0, 12).map((video) => ({
    ...toTrack({ videoId: video.videoId, title: video.name, artist: video.owner || name, thumbnails: video.thumbnails }, name),
    artwork: thumb(video.thumbnails) || `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`,
    subtitle: cardSubtitle(video) || name,
  }));
  const releases = (data.topAlbums || []).concat(data.topSingles || []).filter((album) => album.browseId || album.name).slice(0, 12);
  const playlists = (data.playlists || []).concat(data.featuredOn || []).filter((item) => item.browseId).slice(0, 12);
  const similar = (data.similarArtists || []).filter((item) => item.browseId).slice(0, 12);

  // Tint diambil dari foto hero → seluruh halaman terasa menyatu dengan gambar.
  useEffect(() => {
    if (!hero) return;
    let alive = true;
    tintFromImage(hero).then((value) => { if (alive) setTint(value); });
    return () => { alive = false; };
  }, [hero]);

  useEffect(() => {
    applyTint(rootRef.current, tint);
  }, [tint]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKeyDown(event) { if (event.key === 'Escape' && !event.defaultPrevented && !event.target?.closest?.('[data-button-group-menu]') && !rootRef.current?.closest('[inert]') && !rootRef.current?.querySelector('.yt-artist__sheetwrap')) onClose(); }
    window.addEventListener('keydown', onKeyDown);
    return () => { document.body.style.overflow = previous; window.removeEventListener('keydown', onKeyDown); };
  }, [onClose]);

  async function playSong(song) {
    const request = ++latestPlay.current;
    try {
      await playRemoteTrack({ ...song, isRemote: true }, songs.map((item) => ({ ...item, isRemote: true })));
      if (request === latestPlay.current && currentIdRef.current === song.id) onOpenPlayer?.();
    } catch (error) {
      if (request === latestPlay.current) onNotify?.(error?.message || 'Sumber audio tidak tersedia untuk lagu ini.');
    }
  }

  function playAll(shuffle = false) {
    if (!songs.length) { onNotify?.('Belum ada lagu yang bisa diputar.'); return; }
    const list = shuffle ? [...songs].sort(() => Math.random() - 0.5) : songs;
    playQueue(list, 0);
    onOpenPlayer?.();
  }

  // "Radio artis": lagu teratas + video musik diacak jadi satu antrean panjang.
  function playRadio() {
    const seen = new Set();
    const pool = [...songs, ...videos].filter((track) => (seen.has(track.videoId) ? false : seen.add(track.videoId)));
    if (!pool.length) { onNotify?.('Belum ada lagu yang bisa diputar.'); return; }
    playQueue([...pool].sort(() => Math.random() - 0.5), 0);
    onOpenPlayer?.();
  }

  async function playVideo(video, index) {
    const request = ++latestPlay.current;
    try { await playQueue(videos, index); if (request === latestPlay.current && currentIdRef.current === video.id) onOpenPlayer?.(); }
    catch (error) { if (request === latestPlay.current) onNotify?.(error?.message || 'Video tidak bisa diputar.'); }
  }

  function openRelease(album) {
    if (!album.browseId) { onNotify?.('Koleksi ini belum bisa dibuka.'); return; }
    setCollection({ id: album.browseId, title: album.name, artist: name, artwork: thumb(album.thumbnails), year: album.year || '', kindLabel: album.kind ? (/single/i.test(album.kind) ? 'Single' : /ep/i.test(album.kind) ? 'EP' : 'Album') : 'Album' });
  }

  function openAllSongs() {
    if (data.songsPlaylistId) { setCollection({ id: data.songsPlaylistId, title: `Lagu teratas ${name}`, artist: name, artwork: originalHero, kindLabel: 'Semua lagu' }); return; }
    playAll(false);
  }

  function openSimilar(item) {
    if (!item.browseId) return;
    if (typeof onOpenArtist === 'function') onOpenArtist({ id: item.browseId, title: item.name, name: item.name, artwork: thumb(item.thumbnails) });
    else onNotify?.('Halaman artis belum bisa dibuka dari sini.');
  }

  const about = data.description || artist?.description || '';
  const aboutShort = about.length > 190 ? `${about.slice(0, 190).trim()}…` : about;

  return <div className="yt-artist" ref={rootRef} role="dialog" aria-modal="true" aria-label={`Halaman artis ${name}`}>
    <div className="yt-artist__scroll" ref={scrollRef}>
      <header className="yt-artist__hero">
        {hero && !heroBroken ? <img className="yt-artist__heroimg" src={hero} alt="" onError={() => setHeroBroken(true)} /> : <div className="yt-artist__heroimg yt-artist__heroimg--empty" />}
        <div className="yt-artist__heroshade" aria-hidden="true" />
        <div className="yt-artist__topbar">
          <button type="button" className="yt-artist__round" onClick={onClose} aria-label="Kembali"><ArrowLeft size={22} /></button>
          <button type="button" className="yt-artist__round" aria-label="Transmisikan ke perangkat lain"><Cast size={20} /></button>
        </div>
        <h1 className="yt-artist__name">{name}</h1>
      </header>

      <div className="yt-artist__actions">
        <button type="button" className={`yt-artist__subscribe ${subscribed ? 'is-on' : ''}`} onClick={() => { setSubscribed((value) => !value); onNotify?.(subscribed ? `Berhenti berlangganan ${name}.` : `Berlangganan ${name}.`); }} aria-pressed={subscribed}>
          {subscribed ? 'Berlangganan ✓' : 'Berlangganan'}
        </button>
        <button type="button" className="yt-artist__circle" aria-label="Radio artis" onClick={playRadio}><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" /><path d="M8.4 8.4a5 5 0 0 0 0 7.2M15.6 8.4a5 5 0 0 1 0 7.2" /><path d="M5.5 5.5a9 9 0 0 0 0 13M18.5 5.5a9 9 0 0 1 0 13" /></svg></button>
        <button type="button" className="yt-artist__circle" aria-label="Acak semua lagu" onClick={() => playAll(true)}><Shuffle size={20} /></button>
      </div>

      {state.loading ? <div className="yt-artist__skeleton" aria-label="Memuat artis"><i /><i /><i /><i /><i /></div> : null}
      {state.error ? <div className="yt-artist__error" role="alert"><p>{state.error}</p><button type="button" onClick={() => setRetry((value) => value + 1)}>Coba lagi</button></div> : null}

      {!state.loading && !state.error ? <>
        {(about || data.subscriberCount || data.monthlyListeners) ? <section className="yt-artist__about">
          <h2>Tentang</h2>
          {data.subscriberCount ? <p className="yt-artist__stat">{idLabel(data.subscriberCount, 'subscriber')}</p> : null}
          {data.monthlyListeners ? <p className="yt-artist__stat">{idLabel(data.monthlyListeners, 'audiens bulanan')}</p> : null}
          {about ? <p>{expanded ? about : aboutShort} {about.length > 190 ? <button type="button" className="yt-artist__more" onClick={() => setExpanded((value) => !value)}>{expanded ? 'Tampilkan lebih sedikit' : 'Tampilkan lebih banyak'}</button> : null}</p> : null}
        </section> : null}

        <section className="yt-artist__songs">
          <div className="yt-artist__sectionhead"><h2>Lagu teratas</h2><button type="button" aria-label="Lihat semua lagu teratas" onClick={openAllSongs}><ArrowRight size={20} /></button></div>
          {songs.length ? <ol>{songs.map((song, index) => {
            const playingThis = currentId === song.id;
            const liked = typeof isLiked === 'function' && isLiked(song.id);
            return <li key={song.id} className={playingThis ? 'is-current' : ''}>
              <button type="button" className="yt-artist__song" onClick={() => { if (!playingThis) { playSong(song); return; } if (!isPlaying && !isBuffering) togglePlayback(); onOpenPlayer?.(); }} aria-label={playingThis ? `Buka pemutar ${song.title}` : `Putar ${song.title}`}>
                <span className="yt-artist__cover"><img src={artworkUrl(song.artwork)} alt="" loading="lazy" onError={(event) => { event.currentTarget.src = '/assets/music-cover.svg'; }} />
                  <span className="yt-artist__coverplay" aria-hidden="true">{playingThis && isPlaying ? <Pause size={16} fill="currentColor" strokeWidth={0} /> : <Play size={16} fill="currentColor" strokeWidth={0} />}</span>
                </span>
                <span className="yt-artist__songtext">
                  <strong>{song.title}</strong>
                  <small>{[song.artist, song.durationLabel || (song.duration ? formatDur(song.duration) : '') || (song.plays ? idLabel(song.plays.replace(/plays?/i, ''), 'diputar') : '')].filter(Boolean).join(' • ')}</small>
                </span>
              </button>
              <div className="yt-artist__songtools">
                <button type="button" aria-label={liked ? `Hapus ${song.title} dari suka` : `Sukai ${song.title}`} aria-pressed={liked} onClick={() => onToggleLike?.(song.id, song)}><Heart size={18} fill={liked ? 'currentColor' : 'none'} /></button>
                <SongActionsMenu track={song} vertical className="song-menu--on-dark" />
              </div>
            </li>;
          })}</ol> : <p className="yt-artist__empty">Belum ada lagu teratas untuk artis ini.</p>}
        </section>

        {releases.length ? <section className="yt-artist__songs">
          <div className="yt-artist__sectionhead"><h2>Album & single</h2></div>
          <div className="yt-artist__albums">
            {releases.map((album) => <button type="button" key={album.browseId || album.name} className="yt-artist__card" onClick={() => openRelease(album)} aria-label={`Buka ${album.name}`}>
              <img src={artworkUrl(thumb(album.thumbnails))} alt="" loading="lazy" onError={(event) => { event.currentTarget.src = '/assets/music-cover.svg'; }} />
              <strong>{album.name}</strong>
              <small>{cardSubtitle(album) || 'Album'}</small>
            </button>)}
          </div>
        </section> : null}

        {videos.length ? <section className="yt-artist__songs">
          <div className="yt-artist__sectionhead"><h2>Video musik</h2><button type="button" aria-label="Putar semua video" onClick={() => { playQueue(videos, 0); onOpenPlayer?.(); }}><Play size={18} fill="currentColor" strokeWidth={0} /></button></div>
          <div className="yt-artist__albums yt-artist__albums--wide">
            {videos.map((video, index) => <button type="button" key={video.id} className={`yt-artist__card ${currentId === video.id ? 'is-current' : ''}`} onClick={() => { if (currentId !== video.id) { playVideo(video, index); return; } if (!isPlaying && !isBuffering) togglePlayback(); onOpenPlayer?.(); }} aria-label={`Putar video ${video.title}`}>
              <span className="yt-artist__cardmedia"><img src={artworkUrl(video.artwork)} alt="" loading="lazy" onError={(event) => { event.currentTarget.src = '/assets/music-cover.svg'; }} /><span className="yt-artist__coverplay" aria-hidden="true">{currentId === video.id && isPlaying ? <Pause size={18} fill="currentColor" strokeWidth={0} /> : <Play size={18} fill="currentColor" strokeWidth={0} />}</span></span>
              <strong>{video.title}</strong>
              <small>{video.subtitle}</small>
            </button>)}
          </div>
        </section> : null}

        {playlists.length ? <section className="yt-artist__songs">
          <div className="yt-artist__sectionhead"><h2>Playlist</h2></div>
          <div className="yt-artist__albums">
            {playlists.map((item) => <button type="button" key={item.browseId} className="yt-artist__card" onClick={() => setCollection({ id: item.browseId, title: item.name, artist: item.owner || '', artwork: thumb(item.thumbnails), kindLabel: 'Playlist' })} aria-label={`Buka playlist ${item.name}`}>
              <img src={artworkUrl(thumb(item.thumbnails))} alt="" loading="lazy" onError={(event) => { event.currentTarget.src = '/assets/music-cover.svg'; }} />
              <strong>{item.name}</strong>
              <small>{cardSubtitle(item) || 'Playlist'}</small>
            </button>)}
          </div>
        </section> : null}

        {similar.length ? <section className="yt-artist__songs">
          <div className="yt-artist__sectionhead"><h2>Artis serupa</h2></div>
          <div className="yt-artist__albums yt-artist__albums--round">
            {similar.map((item) => <button type="button" key={item.browseId} className="yt-artist__card" onClick={() => openSimilar(item)} aria-label={`Buka artis ${item.name}`}>
              <img src={artworkUrl(thumb(item.thumbnails))} alt="" loading="lazy" onError={(event) => { event.currentTarget.src = '/assets/music-cover.svg'; }} />
              <strong>{item.name}</strong>
              <small>{cardSubtitle(item) || 'Artis'}</small>
            </button>)}
          </div>
        </section> : null}
      </> : null}
    </div>

    {showNow ? <div className="yt-artist__now" role="region" aria-label="Sedang diputar">
      <button type="button" className="yt-artist__nowmain" onClick={() => onOpenPlayer?.()} aria-label={`Buka pemutar ${nowPlaying.title}`}>
        <img src={artworkUrl(nowPlaying.artwork)} alt="" onError={(event) => { event.currentTarget.src = '/assets/music-cover.svg'; }} />
        <span className="yt-artist__songtext"><strong>{nowPlaying.title}</strong><small>{nowPlaying.artist || ''}</small></span>
      </button>
      <button type="button" className="yt-artist__nowplay" onClick={togglePlayback} aria-label={isPlaying ? 'Jeda' : 'Putar'}>{isPlaying ? <Pause size={20} fill="currentColor" strokeWidth={0} /> : <Play size={20} fill="currentColor" strokeWidth={0} />}</button>
    </div> : null}

    {collection ? <CollectionSheet collection={collection} artistName={name} onClose={() => setCollection(null)} onNotify={onNotify} onOpenPlayer={onOpenPlayer} isLiked={isLiked} onToggleLike={onToggleLike} /> : null}

    {songs.length && !collection ? <div className="yt-artist__dock">
      <div className="yt-artist__dockinfo"><img src={artworkUrl(songs[0].artwork)} alt="" /><span><strong>{songs[0].title}</strong><small>{name}</small></span></div>
      <button type="button" className="yt-artist__dockplay" onClick={() => playAll(false)} aria-label="Putar lagu teratas"><Play size={22} fill="currentColor" strokeWidth={0} /></button>
    </div> : null}
  </div>;
}

// Angka gaya Indonesia: "850K" → "850 rb", "13M monthly audience" → "13 jt audiens bulanan".
function idLabel(text, suffix) {
  const raw = String(text || '').replace(/monthly audience/i, '').trim();
  const converted = raw
    .replace(/(\d)\.(\d)/g, '$1,$2')
    .replace(/(\d)\s*K\b/i, '$1 rb')
    .replace(/(\d)\s*M\b/i, '$1 jt')
    .replace(/(\d)\s*B\b/i, '$1 M');
  return `${converted} ${suffix}`.trim();
}

function formatDur(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
