import { artworkUrl } from '../lib/cover.js';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronDown, Disc3, FileText, Gauge, Heart, ListMusic, Loader2, Moon, Pause, Play, Repeat, Repeat1,
  Share2, Shuffle, SkipBack, SkipForward, UserRound, VideoOff, Volume1, Volume2, VolumeX, X,
} from 'lucide-react';
import { formatTime, usePlayer, usePlayerPosition } from './PlayerContext.jsx';
import SongActionsMenu from './SongActionsMenu.jsx';
import ArtworkImage from './ArtworkImage.jsx';
import ProgressiveBlur from './ProgressiveBlur.jsx';
import { shareTrack } from '../lib/shareTrack.js';
import MusicVideoPlayer from './MusicVideoPlayer.jsx';
import useVisualSource from '../hooks/useVisualSource.js';
import useMusicVideo from '../hooks/useMusicVideo.js';
import { applyTint, tintFromImage, tintFromString } from '../lib/palette.js';
import brand from '../data/brand.json';

const FALLBACK_ART = '/assets/music-cover.svg';

function QueueSheet({ queue, currentId, onClose, onPlay, onRemove, onMove, onClear }) {
  useEffect(() => {
    function onKeyDown(event) { if (event.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return <div className="sheet-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="sheet" role="dialog" aria-modal="true" aria-label="Daftar antrian">
      <header className="sheet__head"><span>Daftar antrian · {queue.length} lagu</span><div className="sheet__head-actions">{queue.length > 1 && <button className="sheet__ghost" type="button" onClick={onClear}>Bersihkan</button>}<button className="np-icon" type="button" onClick={onClose} aria-label="Tutup antrian"><X size={17} /></button></div></header>
      {queue.length ? <ol className="queue-list">{queue.map((item, index) => <li className={item.id === currentId ? 'is-current' : ''} key={`${item.id}-${index}`}>
        <button className="queue-list__play" type="button" onClick={() => onPlay(index)} aria-current={item.id === currentId ? 'true' : undefined}>
          <img src={item.artwork || item.thumbnail || FALLBACK_ART} alt="" loading="lazy" onError={(event) => { event.currentTarget.src = FALLBACK_ART; }} /><span><strong>{item.title}</strong><small>{item.artist}</small></span>
        </button>
        <div className="queue-list__actions">
          <button type="button" onClick={() => onMove(index, Math.max(0, index - 1))} disabled={index === 0} aria-label={`Naikkan ${item.title}`}>↑</button>
          <button type="button" onClick={() => onMove(index, Math.min(queue.length - 1, index + 1))} disabled={index === queue.length - 1} aria-label={`Turunkan ${item.title}`}>↓</button>
          {item.id !== currentId && <button type="button" onClick={() => onRemove(index)} aria-label={`Hapus ${item.title} dari antrian`}>×</button>}
        </div>
      </li>)}</ol> : <p className="queue-dialog__empty">Antrian kosong. Tambahkan lagu dari menu opsi lagu.</p>}
    </section>
  </div>;
}

// Sheet timer tidur: hanya pengaturan timer. Opsi lain (kecepatan, info artis,
// offline, bagikan) ada di menu titik tiga pemutar.
function SleepSheet({ open, onClose }) {
  const { sleepTimer, startSleepTimer, clearSleepTimer } = usePlayer();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!open || sleepTimer?.mode !== 'timer') return undefined;
    const id = setInterval(() => tick(value => value + 1), 15000);
    return () => clearInterval(id);
  }, [open, sleepTimer?.mode]);
  if (!open) return null;
  const remaining = sleepTimer?.mode === 'timer' ? Math.max(1, Math.ceil((sleepTimer.remaining ?? ((sleepTimer.endAt - Date.now()) / 1000)) / 60)) : 0;
  const status = sleepTimer?.mode === 'end' ? 'Musik berhenti di akhir lagu ini.' : sleepTimer?.mode === 'timer' ? `Musik berhenti dalam ${remaining} menit.` : 'Timer belum aktif.';
  const active = value => (sleepTimer?.mode === 'end' && value === 'end') || (sleepTimer?.mode === 'timer' && sleepTimer.minutes === value);
  return <div className="sheet-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="sheet sheet--options sheet--sleep" role="dialog" aria-modal="true" aria-label="Timer tidur">
      <header className="sheet__head"><span>Timer tidur</span><button className="np-icon" type="button" onClick={onClose} aria-label="Tutup timer tidur"><X size={17} /></button></header>
      <p className={`sleep-sheet__status ${sleepTimer ? 'is-active' : ''}`}><Moon size={16} />{status}</p>
      <div className="np-options sleep-sheet__options" role="group" aria-label="Pilih durasi">
        {[15, 30, 45, 60].map((minutes) => <button type="button" key={minutes} aria-pressed={active(minutes)} onClick={() => { startSleepTimer(minutes); onClose(); }}><Moon size={17} /><span>{minutes} menit</span><small>{active(minutes) ? 'Aktif' : ''}</small></button>)}
        <button type="button" aria-pressed={active('end')} onClick={() => { startSleepTimer('end'); onClose(); }}><Moon size={17} /><span>Di akhir lagu</span><small>{active('end') ? 'Aktif' : ''}</small></button>
        {sleepTimer && <button type="button" className="sleep-sheet__off" onClick={() => { clearSleepTimer(); onClose(); }}><X size={17} /><span>Matikan timer</span><small /></button>}
      </div>
    </section>
  </div>;
}

const volumeIcon = (value) => (value === 0 ? <VolumeX size={21} /> : value < 0.5 ? <Volume1 size={21} /> : <Volume2 size={21} />);

// Pemutar layar penuh gaya YouTube Music: sampul mengisi bagian atas, warnanya
// mengikuti sampul, pil Audio/Video, judul besar, kontrol besar, dan dock bawah.
export default function PlayerModal({ onClose, isLiked, onToggleLike, onOpenLyrics, onOpenCard, onNotify, onOpenArtist }) {
  const {
    track, currentId, isPlaying, isBuffering, audioReady, togglePlayback, previous, next,
    queue, shuffle, toggleShuffle, repeatMode, cycleRepeat, playQueue,
    removeFromQueue, moveQueueItem, clearQueue, volume, setVolume, playbackRate, cyclePlaybackRate, sleepTimer, error, clearError,
  } = usePlayer();
  const [retrying, setRetrying] = useState(false);
  const { currentTime, duration, seek } = usePlayerPosition();
  const [queueOpen, setQueueOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [videoSession, setVideoSession] = useState(null), [failedVideo, setFailedVideo] = useState('');
  const personalSource = useVisualSource(track);
  const youtubeVisual = useMusicVideo(track, { enabled: !personalSource });
  const source = personalSource || youtubeVisual.video;
  const video = source && source.url !== failedVideo ? source : null;
  const videoMode = videoSession === currentId;
  const videoStatus = video ? 'available' : failedVideo ? 'error' : youtubeVisual.status;
  const leaveVideo = useCallback(() => setVideoSession(null), []);
  const handleClose = useCallback(() => { setVideoSession(null);onClose(); }, [onClose]);
  const retryVideo = () => { setFailedVideo('');if (!personalSource) youtubeVisual.retry(); };
  const enterVideo = () => setVideoSession(currentId);
  const videoUnavailable = () => { setFailedVideo(source?.url || '');if (source?.kind === 'youtube') youtubeVisual.markUnavailable();onNotify?.('Video belum dapat diputar. Audio tetap dapat digunakan.'); };
  useEffect(() => { setVideoSession(null);setFailedVideo(''); }, [currentId]);
  useEffect(() => { setFailedVideo(''); }, [source?.url, source?.revision]);
  const [tint, setTint] = useState(() => tintFromString(track?.title || 'Zutify'));
  const cardRef = useRef(null), lyricsTriggerRef = useRef(null);

  const artwork = artworkUrl(track.artwork || track.thumbnail || FALLBACK_ART);

  useEffect(() => {
    let alive = true;
    tintFromImage(artwork).then((value) => { if (alive) setTint(value); });
    return () => { alive = false; };
  }, [artwork]);

  useEffect(() => { applyTint(cardRef.current, tint); }, [tint]);

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key !== 'Escape' || event.defaultPrevented || cardRef.current?.closest('[inert]') || event.target?.closest?.('[data-button-group-menu]')) return;
      if (queueOpen) { setQueueOpen(false); return; }
      if (optionsOpen) { setOptionsOpen(false); return; }
      handleClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose, queueOpen, optionsOpen]);

  // A shared link can open the full player immediately. Keep underlying Home
  // controls out of the keyboard/a11y tree, just as the lyrics modal does.
  useLayoutEffect(() => {
    const root = cardRef.current, layer = root?.closest('.presence') || root;
    const focused = document.activeElement, overflow = document.body.style.overflow;
    const siblings = [...(layer?.parentElement?.children || [])].filter(node => node !== layer).map(node => ({ node, inert: node.inert }));
    siblings.forEach(({ node }) => { node.inert = true; });
    document.body.style.overflow = 'hidden';
    root?.querySelector('.yt-player__close')?.focus({ preventScroll: true });
    const trap = event => {
      if (event.key !== 'Tab' || layer?.closest('[inert]') || event.target?.closest?.('[data-button-group-menu]')) return;
      const dialogs = [...layer.querySelectorAll('[role="dialog"]')], modal = dialogs.at(-1) || root;
      const nodes = [...modal.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]')].filter(node => node.getClientRects().length);
      const first = nodes[0], last = nodes.at(-1);
      if (!modal.contains(document.activeElement) || (!event.shiftKey && document.activeElement === last)) { event.preventDefault();first?.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault();last?.focus(); }
    };
    window.addEventListener('keydown', trap, true);
    return () => { window.removeEventListener('keydown', trap, true);siblings.forEach(({ node, inert }) => { node.inert = inert; });document.body.style.overflow = overflow;if (focused?.isConnected) focused.focus?.({ preventScroll: true }); };
  }, []);

  const fill = duration ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const subtitle = track.artist || '';
  const liked = isLiked(track.id);
  const remaining = Number.isFinite(duration) ? Math.max(0, duration - currentTime) : 0;
  const openLyrics = () => {
    // Lyrics overlays this same player; it is not an Audio-mode selection.
    // Keep the track-scoped video session and muted visual mounted so closing
    // Lyrics returns to the chosen mode without another source/load or seek.
    // Options closes its transient sheet first: retain a stable focus return.
    if (!cardRef.current?.contains(document.activeElement)) lyricsTriggerRef.current?.focus({ preventScroll: true });
    onOpenLyrics({ id: track.id, videoId: track.videoId || '', title: track.title, artist: track.artist, album: track.album || '', duration: track.duration || duration, artwork });
  };

  return <>
    <div className={`yt-player${videoMode ? ' is-video' : ''}`} ref={cardRef} role="dialog" aria-modal="true" aria-label={`Sedang diputar ${track.title}`}>
      {                                                                    
                                                                              
                                                                           }
      <div className="yt-player__bg" key={artwork} aria-hidden="true">
        <ArtworkImage className="yt-player__art" src={artwork} alt="" fetchpriority="high" onLoad={(event) => event.currentTarget.parentElement?.style.setProperty('--blur-image', `url(${JSON.stringify(event.currentTarget.currentSrc)})`)} />
        {!videoMode && <><ProgressiveBlur /><div className="yt-player__stageshade" /></>}
      </div>

      <div className="yt-player__stage">
        <div className="yt-player__top">
          <button type="button" className="yt-player__close" onClick={handleClose} aria-label="Tutup pemutar"><ChevronDown size={22} strokeWidth={2.2} /></button>
          <span className="yt-player__now">Sedang diputar</span>
          <SongActionsMenu track={track} className="song-menu--player song-menu--on-dark" triggerClassName="yt-player__more" label="Opsi pemutar" vertical extraItems={[
            { id: 'rate', label: `Kecepatan ${playbackRate}×`, reserve: ['Kecepatan 0.75×', 'Kecepatan 1.25×', 'Kecepatan 1.5×', 'Kecepatan 2×'], icon: <Gauge />, keepOpen: true, onSelect: cyclePlaybackRate },
            { id: 'artist', label: 'Info Artis', icon: <UserRound />, afterClose: true, onSelect: () => onOpenArtist?.(track) },
          ]} />
        </div>
        {                                                                        
                                                                           }
        {!videoMode && <div className="yt-player__cover-open" aria-hidden="true" />}
        {videoMode && video && <MusicVideoPlayer key={video.url} source={video} artwork={artwork} onUnavailable={videoUnavailable} />}
        {videoMode && !video && <div className="music-video music-video--state" data-video-status={videoStatus}>
          <div className="music-video__status" role="status" aria-live="polite">
            {videoStatus === 'loading' ? <Loader2 size={26} className="is-spinning" aria-hidden="true" /> : <VideoOff size={26} aria-hidden="true" />}
            <strong>{videoStatus === 'loading' ? 'Menyiapkan video lagu…' : videoStatus === 'offline' ? 'Video memerlukan internet' : 'Video lagu belum tersedia'}</strong>
            <p>{videoStatus === 'loading' ? 'Mencari video yang cocok dengan judul dan artis.' : 'Sumber video langsung belum dapat diputar. Audio tetap dapat digunakan.'}</p>
            {videoStatus !== 'loading' && videoStatus !== 'offline' && <button type="button" className="music-video__retry" onClick={retryVideo}>Coba lagi video</button>}
          </div>
        </div>}
      </div>

      <div className="yt-player__body">
        {isBuffering && !error ? <div className="yt-player__loading" role="status"><Loader2 className="is-spinning" /><span>Menyiapkan audio…</span></div> : null}
        {error ? <div className="yt-player__error" role="alert">
          <p>{error}</p>
          <div className="yt-player__errorbtns">
            <button type="button" onClick={async () => { setRetrying(true); clearError(); try { await playQueue(queue, Math.max(0, queue.findIndex((entry) => entry.id === currentId)), { forceRefresh: true }); } catch {                               } setRetrying(false); }} disabled={retrying}>{retrying ? 'Mencoba…' : 'Coba lagi'}</button>
            <button type="button" onClick={() => { clearError(); next(); }}>Lagu berikutnya</button>
          </div>
        </div> : null}
        <div className="yt-player__modes" data-video-source={video ? video.kind === 'youtube' ? 'youtube' : 'personal' : 'none'} data-video-status={videoStatus} role="group" aria-label="Mode tampilan">
          <button type="button" className={!videoMode ? 'is-on' : ''} aria-pressed={!videoMode} onClick={leaveVideo}>Audio</button>
          <button type="button" className={videoMode ? 'is-on' : ''} aria-pressed={videoMode} aria-busy={videoMode && videoStatus === 'loading'} onClick={enterVideo}><Play size={13} fill="currentColor" strokeWidth={0} aria-hidden="true" /> Video</button>
        </div>
        <div className="yt-player__meta">
          <div className="yt-player__text">
            <h2 title={track.title}>{track.title}</h2>
            <p title={subtitle}>{subtitle || 'Zutify'}</p>
            <span className="yt-player__brand" role="img" aria-label="Zutify">
              <img src={brand.mark} width="32" height="32" alt="" decoding="async" />
              <span aria-hidden="true">Zutify</span>
            </span>
          </div>
          <div className="yt-player__metaactions">
            <button className={`yt-player__round ${liked ? 'is-liked' : ''}`} type="button" onClick={() => onToggleLike(track.id, track)} aria-pressed={liked} aria-label={liked ? 'Hapus dari Lagu Disukai' : 'Tambahkan ke Lagu Disukai'}>
              <Heart size={21} fill={liked ? 'currentColor' : 'none'} strokeWidth={1.9} />
            </button>
            {onOpenCard && (
              <button className="yt-player__round" type="button" onClick={() => onOpenCard(track)} aria-label="Bagikan Card Lagu / Lirik" title="Buat Card Lagu / Lirik">
                <Disc3 size={20} strokeWidth={1.9} />
              </button>
            )}
            <button className="yt-player__round" ref={lyricsTriggerRef} type="button" onClick={openLyrics} aria-label={`Lirik ${track.title}`}><FileText size={20} strokeWidth={1.9} /></button>
          </div>
        </div>

        <div className="yt-player__progress">
          <label className="sr-only" htmlFor="np-progress">Posisi lagu</label>
          <input
            id="np-progress" type="range" min="0"
            max={Number.isFinite(duration) && duration > 0 ? duration : 1}
            step="0.1" value={Math.min(currentTime, duration || 1)} disabled={!audioReady || !duration}
            onChange={(event) => seek(event.target.value)}
            style={{ '--fill': `${fill}%` }}
          />
          <div className="yt-player__times"><span>{formatTime(currentTime)}</span><span>{duration > 0 ? `-${formatTime(remaining)}` : '—'}</span></div>
        </div>

        <div className="yt-player__controls">
          <button className={`yt-player__ctrl ${shuffle ? 'is-active' : ''}`} type="button" onClick={toggleShuffle} aria-pressed={shuffle} aria-label={shuffle ? 'Matikan acak' : 'Acak lagu'}><Shuffle size={24} strokeWidth={1.9} /></button>
          <button className="yt-player__ctrl" type="button" onClick={previous} aria-label="Lagu sebelumnya"><SkipBack size={30} fill="currentColor" strokeWidth={0} /></button>
          <button className="yt-player__play" type="button" onClick={togglePlayback} aria-busy={isBuffering} aria-label={isBuffering ? 'Memuat musik' : isPlaying ? 'Jeda musik' : 'Putar musik'}>{isBuffering ? <Loader2 size={28} className="is-spinning" /> : isPlaying ? <Pause size={30} fill="currentColor" strokeWidth={0} /> : <Play size={30} fill="currentColor" strokeWidth={0} />}</button>
          <button className="yt-player__ctrl" type="button" onClick={next} aria-label="Lagu berikutnya"><SkipForward size={30} fill="currentColor" strokeWidth={0} /></button>
          <button className={`yt-player__ctrl ${repeatMode !== 'off' ? 'is-active' : ''}`} type="button" onClick={cycleRepeat} aria-pressed={repeatMode !== 'off'} aria-label={repeatMode === 'one' ? 'Ulang satu lagu' : repeatMode === 'all' ? 'Ulang semua lagu' : 'Ulang nonaktif'}>
            {repeatMode === 'one' ? <Repeat1 size={24} strokeWidth={1.9} /> : <Repeat size={24} strokeWidth={1.9} />}
          </button>
        </div>

        <div className="yt-player__volume">
          <button className="yt-player__volbtn" type="button" onClick={() => setVolume(volume === 0 ? 0.7 : 0)} aria-label={volume === 0 ? 'Nyalakan suara' : 'Bisukan suara'}>{volumeIcon(volume)}</button>
          <label className="sr-only" htmlFor="yt-volume">Volume</label>
          <input id="yt-volume" type="range" min="0" max="1" step="0.01" value={volume} onChange={(event) => setVolume(event.target.value)} style={{ '--fill': `${volume * 100}%` }} />
          <button className="yt-player__volbtn" type="button" onClick={() => setVolume(1)} aria-label="Volume penuh"><Volume2 size={21} /></button>
        </div>
      </div>

      <nav className="yt-player__dock" aria-label="Aksi pemutar">
        <button type="button" onClick={openLyrics}><FileText size={21} /><span>Lirik</span></button>
        <button type="button" onClick={() => setQueueOpen(true)}><ListMusic size={21} /><span>Antrean</span></button>
        <button type="button" onClick={async () => {
          try { const message = await shareTrack(track);if (message) onNotify?.(message); } catch (error) { if (error.name !== 'AbortError') onNotify?.('Tautan lagu belum bisa dibagikan langsung dari browser ini.'); }
        }}><Share2 size={21} /><span>Bagikan</span></button>
        <button type="button" onClick={() => setOptionsOpen(true)} aria-pressed={Boolean(sleepTimer)} className={sleepTimer ? 'is-active' : ''}><Moon size={21} fill={sleepTimer ? 'currentColor' : 'none'} /><span>{sleepTimer ? (sleepTimer.mode === 'end' ? 'Akhir lagu' : `${Math.max(1, Math.ceil((sleepTimer.remaining ?? ((sleepTimer.endAt - Date.now()) / 1000)) / 60))} mnt`) : 'Timer Tidur'}</span></button>
      </nav>
    </div>
    {optionsOpen && <SleepSheet open onClose={() => setOptionsOpen(false)} />}
    {queueOpen && <QueueSheet queue={queue} currentId={currentId} onClose={() => setQueueOpen(false)} onPlay={(index) => { playQueue(queue, index); setQueueOpen(false); }} onRemove={removeFromQueue} onMove={moveQueueItem} onClear={clearQueue} />}
  </>;
}
