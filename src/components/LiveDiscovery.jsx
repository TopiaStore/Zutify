import { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileText, Loader2, Music2, Play, RefreshCw } from 'lucide-react';
import { getApi } from '../lib/api.js';
import { friendlyError } from '../lib/friendlyError.js';
import { usePlayer } from './PlayerContext.jsx';
import MusicCard from './MusicCard.jsx';
import LoadingState from './LoadingState.jsx';
import SongActionsMenu from './SongActionsMenu.jsx';

const validVideo = (id) => /^[A-Za-z0-9_-]{11}$/.test(String(id || ''));

function normalizeResults(items, type) {
  if (!Array.isArray(items)) return [];
  if (type === 'songs') return items.filter((item) => validVideo(item.videoId)).slice(0, 12).map((item) => ({
    id: `live:${item.videoId}`, videoId: item.videoId, title: item.title || 'Lagu tanpa judul', artist: item.artist || 'Artis tidak diketahui',
    album: item.album || '', artwork: item.thumbnail || item.thumbnails?.at?.(-1)?.url || '/assets/music-cover.svg', duration: item.duration || '', kind: 'song',
  }));
  return items.slice(0, 12).filter((item) => item && item.id).map((item) => ({
    id: item.id, title: item.title || item.name || 'Tanpa judul', artist: item.artist || '', artwork: item.cover || item.thumbnail || item.thumbnails?.at?.(-1)?.url || '/assets/music-cover.svg', kind: type === 'artists' ? 'artist' : 'playlist',
  }));
}

export default function LiveDiscovery({ query, type = 'songs', onOpenPlayer, onOpenLyrics, onOpenCatalog, onOpenArtist, onNotify }) {
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState({ phase: 'idle', items: [], error: '', query: '', type: '' });
  const [startingId, setStartingId] = useState('');
  const { playRemoteTrack, currentId } = usePlayer();
  const latestPlay = useRef(0), currentIdRef = useRef(currentId);
  currentIdRef.current = currentId;
  const term = query.trim();

  useEffect(() => {
    if (term.length < 2) { setState({ phase: 'idle', items: [], error: '', query: term, type }); return undefined; }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setState((previous) => ({ ...previous, phase: 'loading', error: '', query: term, type }));
      try {
        const data = await getApi('search', { query: term.slice(0, 120), type }, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const key = type === 'artists' ? 'artists' : type === 'playlists' ? 'playlists' : 'songs';
        setState({ phase: 'ready', items: normalizeResults(data.result?.[key], type), error: '', query: term, type });
      } catch (error) {
        if (!controller.signal.aborted) setState({ phase: 'error', items: [], error: friendlyError(error, 'Pencarian belum dapat dimuat sekarang. Periksa koneksi lalu coba lagi.'), query: term, type });
      }
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term, type, retry]);

  const requestIsCurrent = state.query === term && state.type === type;
  const loading = term.length >= 2 && (!requestIsCurrent || state.phase === 'loading');

  async function playSong(song, collection) {
    if (startingId === song.id) return;
    const request = ++latestPlay.current;
    setStartingId(song.id);
    const remoteQueue = collection.map((item) => ({ ...item, isRemote: true }));
    try {
      await playRemoteTrack({ ...song, isRemote: true }, remoteQueue);
      if (request === latestPlay.current && currentIdRef.current === song.id) onOpenPlayer();
    } catch (error) { if (request === latestPlay.current) onNotify(friendlyError(error, 'Lagu ini belum bisa diputar sekarang. Coba pilih lagu lain.')); }
    finally { if (request === latestPlay.current) setStartingId(''); }
  }

  const heading = type === 'artists' ? 'Artis' : type === 'playlists' ? 'Playlist' : 'Lagu';
  if (term.length < 2) return null;
  return (
    <section className="search-section live-discovery" aria-labelledby="live-discovery-heading" aria-busy={loading}>
      <div className="section-header"><h3 id="live-discovery-heading"><Music2 size={16} aria-hidden="true" /> {type === 'artists' ? 'Artis' : type === 'playlists' ? 'Playlist' : 'Jelajahi Musik'}</h3></div>
      {loading ? <LoadingState label={`Mencari ${heading.toLowerCase()}…`} /> : null}
      {term.length >= 2 && requestIsCurrent && state.phase === 'error' ? <div className="live-discovery__error"><span>{state.error}</span><button type="button" onClick={() => setRetry((value) => value + 1)} aria-label="Retry live search"><RefreshCw size={16} /></button></div> : null}
      {term.length >= 2 && requestIsCurrent && state.phase === 'ready' && !state.items.length ? <p className="live-discovery__note">Belum ada {heading.toLowerCase()} untuk “{term}”. Coba kata kunci lain.</p> : null}
      {term.length >= 2 && requestIsCurrent && state.phase === 'ready' && state.items.length > 0 ? (
        <div className="live-discovery__list" aria-live="polite">{state.items.map((item) => <MusicCard
          key={item.id}
          track={item}
          className="live-song"
          showPlay={false}
          queueTracks={state.items}
          subtitle={item.artist || (type === 'artists' ? 'Artis' : 'Playlist')}
          actions={type === 'songs' ? <>
            <button type="button" onClick={() => playSong(item, state.items)} disabled={startingId === item.id} aria-busy={startingId === item.id} aria-label={`Putar ${item.title}`}>{startingId === item.id ? <Loader2 size={13} className="is-spinning" /> : <Play size={12} />} {startingId === item.id ? 'Memuat' : 'Putar'}</button>
            <button type="button" onClick={() => onOpenLyrics(item)} aria-label={`Lirik ${item.title}`}><FileText size={12} /> Lirik</button>
            <SongActionsMenu track={{ ...item, isRemote: true }} label={`Opsi lain untuk ${item.title}`} className="song-menu--search" />
            <a href={`https://music.youtube.com/watch?v=${encodeURIComponent(item.videoId)}`} target="_blank" rel="noopener noreferrer" aria-label={`Buka ${item.title} di YouTube Music`}><ExternalLink size={12} /></a>
          </> : <>
            <button type="button" onClick={() => (type === 'artists' ? onOpenArtist({ id: item.id, title: item.title, name: item.title, artwork: item.artwork }) : onOpenCatalog({ type, item }))} aria-label={`Buka ${item.title}`}>Lihat {type === 'artists' ? 'artis' : type === 'playlists' ? 'playlist' : 'album'}</button>
            {type === 'playlists' && <a href={`https://music.youtube.com/playlist?list=${encodeURIComponent(item.id.replace(/^VL/, ''))}`} target="_blank" rel="noopener noreferrer" aria-label={`Buka ${item.title} di YouTube Music`}><ExternalLink size={12} /></a>}
          </>}
        />)}</div>
      ) : null}
    </section>
  );
}
