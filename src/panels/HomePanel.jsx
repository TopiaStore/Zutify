import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Download, Heart, ListMusic, Play } from 'lucide-react';
import SignInEntry from '../auth/SignInEntry.jsx';
import SectionShell from '../components/SectionShell.jsx';
import TrackRow from '../components/TrackRow.jsx';
import LyricCard from '../components/LyricCard.jsx';
import { usePlayer, usePlayerPosition } from '../components/PlayerContext.jsx';
import { trackById } from '../data/music.js';
import { getApi } from '../lib/api.js';
import { useActivity } from '../hooks/useListening.js';
import useCollections from '../hooks/useCollections.js';
import useOfflineLibrary from '../hooks/useOfflineLibrary.js';
import { summarizeActivity } from '../lib/listening.js';

const homeSongs = ['worst', 'worried', 'flume', 'getup', 'asitwas', 'levitating'].map(id => trackById[id]);

export default function HomePanel({ activeSection, onNavigate, onLibraryTab, onOpenLyrics, onNotify, likedIds, profileName = 'Pendengar', accountIdentity = false, canSignIn = false, privateSession = false }) {
  const { data: activity, error: activityError } = useActivity();
  const collections = useCollections(), offline = useOfflineLibrary();
  const [showMoreTrending, setShowMoreTrending] = useState(false);
  const [showAllRecent, setShowAllRecent] = useState(false);
  const [lyrics, setLyrics] = useState({ phase: 'idle', lines: [], error: '' });
  const { playQueue, track: currentTrack } = usePlayer();
  const { currentTime, seek: seekTo } = usePlayerPosition();
  const lyricKey = currentTrack?.videoId || currentTrack?.id || '';

  useEffect(() => {
    if (activeSection !== 'home') return undefined;
    if (!lyricKey) { setLyrics({ phase: 'idle', lines: [], error: '' }); return undefined; }
    const controller = new AbortController();
    setLyrics({ phase: 'loading', lines: [], error: '' });
    const timer = window.setTimeout(async () => {
      try {
        const data = await getApi('lyrics', {
          id: currentTrack.videoId || '', title: currentTrack.title || '', artist: currentTrack.artist || '',
          album: currentTrack.album || '', duration: currentTrack.duration || '',
        }, { signal: controller.signal });
        if (!controller.signal.aborted) setLyrics({ phase: 'ready', lines: data.result?.lyrics?.lines || [], error: '' });
      } catch (error) {
        if (!controller.signal.aborted) setLyrics({ phase: 'error', lines: [], error: error.message || 'Lirik belum tersedia.' });
      }
    }, 500);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [activeSection, currentTrack?.videoId, currentTrack?.title, currentTrack?.artist, currentTrack?.album, currentTrack?.duration, lyricKey]);

  const lyricActive = useMemo(() => {
    if (!Array.isArray(lyrics.lines) || !lyrics.lines.length) return -1;
    let index = -1;
    lyrics.lines.forEach((line, i) => { const time = line?.time == null ? NaN : Number(line.time); if (Number.isFinite(time) && time <= currentTime) index = i; });
    return index;
  }, [lyrics.lines, currentTime]);
  const trendingIds = showMoreTrending ? ['lizzo', 'afterhours', 'worry', 'snooze', 'golden', 'antihero'] : ['lizzo', 'afterhours', 'worry', 'snooze'];
  const recentSource = useMemo(() => summarizeActivity(activity, 'all').recent, [activity]);
  const visibleRecent = recentSource.slice(0, showAllRecent ? 100 : 3);
  const openCollection = tab => { onLibraryTab(tab); onNavigate('library'); };
  const collectionEntries = [
    { tab: 'Playlists', title: 'Playlist', detail: `${collections.length} playlist pribadi`, Icon: ListMusic, color: 'blue' },
    { tab: 'Liked', title: 'Disukai', detail: `${likedIds?.length || 0} lagu favorit`, Icon: Heart, color: 'rose' },
    { tab: 'Downloads', title: 'Unduhan', detail: !offline.ready ? 'Membaca unduhan…' : offline.error ? 'Buka penyimpanan' : `${offline.count} lagu offline`, Icon: Download, color: 'mint' },
  ];

  return <SectionShell id="home" title="Beranda" activeSection={activeSection}>
    {canSignIn && !accountIdentity && <SignInEntry className="home-account-entry" />}
    <div className="home-welcome"><span className="page-eyebrow">Ruang untuk musikmu</span><h1 className="page-title" tabIndex={-1}>Hai, {profileName}<span className="welcome-dot">.</span></h1><p>Putar yang kamu suka. Temukan yang baru.</p></div>

    <section className="home-section home-collection" aria-labelledby="home-collection-heading">
      <div className="section-header"><h2 id="home-collection-heading">Koleksi musikmu</h2><button type="button" className="text-link" aria-label="Lihat semua koleksi" onClick={() => openCollection('Playlists')}>Lihat semua <ArrowUpRight size={17} /></button></div>
      <div className="collection-shortcuts">{collectionEntries.map(({ tab, title, detail, Icon, color }) => <button type="button" key={tab} className={`collection-shortcut collection-shortcut--${color}`} onClick={() => openCollection(tab)} aria-label={`Buka ${title.toLowerCase()}`}><span className="collection-shortcut__icon"><Icon size={24} fill={tab === 'Liked' ? 'currentColor' : 'none'} strokeWidth={1.7} /></span><span className="collection-shortcut__copy"><strong>{title}</strong><small>{detail}</small></span><ArrowUpRight className="collection-shortcut__arrow" size={18} /></button>)}</div>
    </section>

    <div className="home-content-grid">
      <section className="home-section home-section--recent" aria-labelledby="home-recent-heading">
        <div className="section-header"><h2 id="home-recent-heading">Riwayat</h2>{recentSource.length > 3 && <button type="button" className="text-link" aria-expanded={showAllRecent} onClick={() => setShowAllRecent(value => !value)}>{showAllRecent ? 'Ringkas' : 'Lihat semua'}</button>}</div>
        {privateSession && <p className="home-history-note" role="status">Sesi privat aktif. Riwayat tidak dicatat.</p>}
        {activityError && <p className="home-history-error" role="alert">{activityError}</p>}
        {!visibleRecent.length && !privateSession && <p className="home-history-note home-history-note--empty">Belum ada riwayat. Putar lagu untuk mulai.</p>}
        <div className="home-recent-list" aria-live="polite" aria-relevant="additions">{visibleRecent.map(track => <TrackRow key={track.id} track={track} queueTracks={recentSource} />)}</div>
      </section>
      <section className="home-section home-section--songs" aria-labelledby="home-songs-heading">
        <div className="section-header"><h2 id="home-songs-heading">Lagu untukmu</h2><button type="button" className="text-link" onClick={() => playQueue(homeSongs, 0)}><Play size={14} fill="currentColor" />Putar semua</button></div>
        <div className="home-song-list">{homeSongs.map(track => <TrackRow key={track.id} track={track} queueTracks={homeSongs} />)}</div>
      </section>
    </div>

    <section className="home-section home-section--trending" aria-labelledby="home-trending-heading">
      <div className="section-header"><h2 id="home-trending-heading">Pop Indonesia</h2><button type="button" className="text-link" onClick={() => setShowMoreTrending(value => !value)}>{showMoreTrending ? 'Ringkas' : 'Lihat semua'}</button></div>
      <div className="trending-rail scroll-rail">{trendingIds.map(id => { const track = trackById[id]; return <button key={id} type="button" className="trending-card" onClick={() => playQueue(trendingIds, trendingIds.indexOf(id))} aria-label={`Putar ${track.title}`} title={`${track.title} — ${track.artist}`}><img src={track.artwork} alt="" loading="lazy" onError={event => { event.currentTarget.src = '/assets/music-cover.svg'; }} /><span className="trending-card__scrim" aria-hidden="true" /><span className="trending-card__play" aria-hidden="true"><Play size={15} fill="currentColor" /></span><span className="trending-card__meta"><strong>{track.title}</strong><small>{track.artist}</small></span></button>; })}</div>
    </section>

    <section className="home-section home-section--lyrics" aria-labelledby="home-lyrics-heading">
      <div className="section-header"><h2 id="home-lyrics-heading">Lirik</h2>{lyrics.phase === 'error' && <button type="button" className="text-link" onClick={() => onNotify?.(lyrics.error)}>Info</button>}</div>
      <LyricCard track={currentTrack} lines={lyrics.lines} activeIndex={lyricActive} currentTime={currentTime} duration={currentTrack?.duration || 0}
        loading={lyrics.phase === 'loading'} status={lyrics.phase === 'error' ? lyrics.error : lyrics.phase === 'idle' ? 'Putar lagu untuk melihat lirik.' : ''}
        onSeek={seekTo} onExpand={currentTrack ? () => onOpenLyrics?.({ id: currentTrack.id, videoId: currentTrack.videoId || '', title: currentTrack.title, artist: currentTrack.artist, album: currentTrack.album || '', duration: currentTrack.duration || '', artwork: currentTrack.artwork }) : undefined}
      />
    </section>
  </SectionShell>;
}
