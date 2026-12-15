import { appStorage } from './lib/accountStorage.js';
import { cachedLyrics, rememberLyrics, rememberTracks } from './lib/fastCache.js';
import { useAuth } from './auth/AuthGate.jsx';
import PasswordSettings from './auth/PasswordSettings.jsx';
import {useAccountSync} from './auth/AccountSyncGate.jsx';
import AccountProfileForm from './components/AccountProfileForm.jsx';
import {PROFILE_KEY,defaultProfile,normalizeProfile,profilePhoto} from './lib/profile.js';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, LockKeyhole, Loader2, Pause, Play, Settings2, ShieldCheck, SkipBack, SkipForward, UserRound, X } from 'lucide-react';
import brand from './data/brand.json';
import BadgeGallery, { BadgeDetail } from './components/Badges.jsx';
import { PlayerProvider, usePlayer, usePlayerPosition } from './components/PlayerContext.jsx';
import PlayerModal from './components/PlayerModal.jsx';
import NativeBridge from './components/NativeBridge.jsx';
import LyricsScreen from './components/LyricsScreen.jsx';
import ArtistProfile from './components/ArtistProfile.jsx';
import ArtworkImage from './components/ArtworkImage.jsx';
import Presence from './components/Presence.jsx';
import LoadingState from './components/LoadingState.jsx';
import Toast from './components/Toast.jsx';
import HomePanel from './panels/HomePanel.jsx';
import SearchPanel from './panels/SearchPanel.jsx';
import LibraryPanel from './panels/LibraryPanel.jsx';
import ProfilePanel from './panels/ProfilePanel.jsx';
import { usePersistedState } from './hooks/usePersistedState.js';
import { getApi, postApi } from './lib/api.js';
import { shuffleSongsArray } from './lib/collections.js';
import { friendlyError } from './lib/friendlyError.js';
import { FeaturesProvider, useFeatures } from './hooks/useFeatures.jsx';
import useAppNavigation from './hooks/useAppNavigation.js';
import useMusicSearch from './hooks/useMusicSearch.js';
import AppHeader from './components/AppHeader.jsx';
import SearchDock from './components/SearchDock.jsx';
import NavigationBar from './components/NavigationBar.tsx';
import { useListeningRecorder } from './hooks/useListening.js';
import { AboutDialog, AppearanceSettings } from './components/GlassFeatures.jsx';
import { SongActionsProvider } from './components/SongActionsMenu.jsx';
import SongInfoDialog from './components/SongInfoDialog.jsx';
import { CollectionDetails, PlaylistChooser, SpotifyImport } from './components/CollectionDialogs.jsx';
import StatsDialog from './components/StatsDialog.jsx';
import PlaylistOptions from './components/PlaylistOptions.jsx';
import CompactPlaylistPlayer from './components/CompactPlaylistPlayer.jsx';
import VideoSourceDialog from './components/VideoSourceDialog.jsx';
const CombinedCardDialog = lazy(() => import('./components/CombinedCardDialog.jsx'));
import { artworkUrl } from './lib/cover.js';
import { readSharedTrack } from './lib/shareTrack.js';


function PlayerErrorReporter({ onNotify }) {
  const { error } = usePlayer();
  useEffect(() => { if (error) onNotify(error); }, [error, onNotify]);
  return null;
}

function PlayingPill({ onOpen }) {
  const { track, isPlaying, isBuffering, togglePlayback, next, previous, dismissPlayer } = usePlayer();
  const { currentTime, duration } = usePlayerPosition();
  const progress = duration > 0 ? Math.min(100, currentTime / duration * 100) : 0;
  const cover = artworkUrl(track.artwork || track.thumbnail);
  // The pill backdrop stretches the wide video frame like an Android media
  // notification; the square album cover stays in the round thumbnail.
  const backdrop = artworkUrl(track.thumbnail || track.artwork);
  return <div className="playing-pill" aria-label="Pemutar mini" data-track-id={track.id}>
    <span className="playing-pill__backdrop" aria-hidden="true"><ArtworkImage src={backdrop} alt="" /></span>
    <button type="button" className="playing-pill__track" onClick={onOpen} aria-label={`Buka pemutar ${track.title}`}>
      <span className="playing-pill__art"><ArtworkImage src={cover} alt="" /><img className="playing-pill__badge" src={brand.icon512} alt="" decoding="async" /></span>
      <span className="playing-pill__meta"><strong>{track.title}</strong><small>{track.artist}</small></span>
    </button>
    <span className="playing-pill__controls">
      <button type="button" className="playing-pill__prev" onClick={previous} aria-label="Lagu sebelumnya"><SkipBack size={22} fill="currentColor" strokeWidth={1.5} /></button>
      <button type="button" onClick={togglePlayback} aria-busy={isBuffering} aria-label={isBuffering ? 'Memuat musik' : isPlaying ? 'Jeda musik' : 'Putar musik'} className="playing-pill__pause">{isBuffering ? <Loader2 size={22} className="is-spinning" /> : isPlaying ? <Pause size={22} fill="currentColor" strokeWidth={0} /> : <Play size={22} fill="currentColor" strokeWidth={0} />}</button>
      <button type="button" className="playing-pill__next" onClick={next} aria-label="Lagu berikutnya"><SkipForward size={22} fill="currentColor" strokeWidth={1.5} /></button>
    </span>
    <button type="button" className="playing-pill__now" onClick={dismissPlayer} aria-label="Tutup pemutar" title="Tutup pemutar"><X size={18} strokeWidth={2.4} /></button>
    <span className="playing-pill__progress" aria-hidden="true"><span style={{ width: `${progress}%` }} /></span>
  </div>;
}

function DialogFrame({ title, onClose, children, className = '' }) {
  useEffect(() => {
    function onKeyDown(event) { if (event.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return <div className={`overlay ${className ? `${className}-overlay` : ''}`} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className={`info-dialog ${className}`} role="dialog" aria-modal="true" aria-label={title}><div className="info-dialog__top"><span>{title}</span><button className="icon-button" type="button" onClick={onClose} aria-label="Close dialog"><X size={20} /></button></div>{children}</section></div>;
}


function LyricsDialog({ song, onClose }) {
  const { currentId, track: currentTrack, togglePlayback, playTrack } = usePlayer();
  const { currentTime, seek, duration } = usePlayerPosition();
  const followPlayback = useRef(Boolean(
    (song.id && song.id === currentTrack?.id) ||
    (song.videoId && song.videoId === currentTrack?.videoId)
  ));
  // A sheet opened from Now Playing keeps following Next/Previous. A lyric
  // preview opened on an unplayed search result stays on that selected song.
  const displayedSong = followPlayback.current && currentTrack ? currentTrack : song;
  const [state, setState] = useState(() => { const hit = cachedLyrics(String(displayedSong?.videoId || '').trim()); return hit ? { ...hit, videoId: String(displayedSong?.videoId || '').trim() } : { loading: true, lines: [], type: '', estimated: false, provider: '', error: '', videoId: '' }; });
  const [translation, setTranslation] = useState(null);
  const translationAbort = useRef(null);
  const syncKey = `soft-sound-lyric-offset:${displayedSong.videoId || displayedSong.title}`;
  const [syncOffset, setSyncOffset] = useState(0);
  useEffect(() => {
    try { setSyncOffset(Math.max(-30, Math.min(30, Number(appStorage.getItem(syncKey)) || 0))); }
    catch { setSyncOffset(0); }
  }, [syncKey]);

  useEffect(() => {
    setTranslation(null);
    translationAbort.current?.abort();
    const controller = new AbortController();
    // Lirik yang sudah pernah dimuat langsung tampil tanpa menunggu jaringan.
    const remembered = cachedLyrics(String(displayedSong.videoId || '').trim());
    if (remembered) {
      setState({ ...remembered, videoId: String(displayedSong.videoId || '').trim() });
      return () => controller.abort();
    }
    setState({ loading: true, lines: [], type: '', estimated: false, provider: '', error: '', videoId: '' });
    (async () => {
      try {
        let videoId = String(displayedSong.videoId || '').trim();
        let matchedSong = null;
        if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
          const search = await getApi('search', { query: `${displayedSong.title || ''} ${displayedSong.artist || ''}`.trim(), type: 'songs' }, { signal: controller.signal });
          matchedSong = search.result?.songs?.[0] || null;
          videoId = matchedSong?.videoId || '';
        }
        if (!videoId) throw new Error('Lagu tidak ditemukan untuk pencarian lirik.');
        const data = await getApi('lyrics', {
          id: videoId,
          title: displayedSong.title || matchedSong?.title || '',
          artist: displayedSong.artist || matchedSong?.artist || '',
          album: displayedSong.album || matchedSong?.album || '',
          duration: displayedSong.duration || matchedSong?.duration || '',
        }, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const result = data.result || {};
        const lines = (result.lyrics?.lines || []).filter((line) => line && String(line.text || '').trim());
        const next = {
          loading: false,
          lines,
          type: result.lyrics?.type || '', estimated: Boolean(result.lyrics?.estimated),
          provider: result.provider && result.provider !== 'none' ? result.provider : '',
          error: '', videoId,
        };
        setState(next);
        rememberLyrics(videoId, { lines, type: next.type, estimated: next.estimated, provider: next.provider });
      } catch (error) {
        if (!controller.signal.aborted) setState({ loading: false, lines: [], type: '', estimated: false, provider: '', error: friendlyError(error, 'Lirik belum tersedia untuk lagu ini.'), videoId: '' });
      }
    })();
    return () => { controller.abort(); translationAbort.current?.abort(); };
  }, [displayedSong.videoId, displayedSong.title, displayedSong.artist, displayedSong.album, displayedSong.duration]);

  const showTranslation = useCallback(async () => {
    if (translation?.loading || translation?.lines?.length || !state.lines.length) return;
    const controller = new AbortController();
    translationAbort.current?.abort();
    translationAbort.current = controller;
    setTranslation({ loading: true, error: '', lines: [], engine: '' });
    try {
      const data = await postApi('translate', { lines: state.lines.slice(0, 250).map((line) => line.text), to: 'id', title: displayedSong.title, artist: displayedSong.artist }, { signal: controller.signal });
      if (!controller.signal.aborted) setTranslation({ loading: false, error: '', lines: data.translations || [], engine: data.engine || '' });
    } catch (error) {
      if (!controller.signal.aborted) setTranslation({ loading: false, error: friendlyError(error, 'Terjemahan lirik belum tersedia sekarang.'), lines: [], engine: '' });
    }
  }, [translation, state.lines, displayedSong.title, displayedSong.artist]);

  const videoId = displayedSong.videoId || state.videoId;
  const isCurrentTrack = Boolean(
    (displayedSong.id && displayedSong.id === currentTrack?.id) ||
    (videoId && (currentId === videoId || currentId === `live:${videoId}` || currentTrack?.videoId === videoId))
  );
  const activeIndex = useMemo(() => {
    if (!isCurrentTrack || !state.lines.length || state.type !== 'synced') return -1;
    let active = -1;
    for (let index = 0; index < state.lines.length; index += 1) {
      const rawTime = state.lines[index]?.time;
      const time = rawTime == null ? NaN : Number(rawTime);
      if (Number.isFinite(time) && time >= 0 && time <= currentTime + syncOffset) active = index;
    }
    return active;
  }, [currentTime, isCurrentTrack, state.lines, state.type, syncOffset]);
  const handleSeek = useCallback((value) => seek(Number(value)), [seek]);
  const handleSyncChange = useCallback((value) => {
    const next = Math.max(-30, Math.min(30, Number(value) || 0));
    setSyncOffset(next);
    try { appStorage.setItem(syncKey, String(next)); } catch {                                  }
  }, [syncKey]);
  const playDisplayedSong = useCallback(() => {
    if (isCurrentTrack) togglePlayback();
    else {
      followPlayback.current = true;
      playTrack({ ...displayedSong, videoId, isRemote: true }, true);
    }
  }, [isCurrentTrack, togglePlayback, playTrack, displayedSong, videoId]);

  return <LyricsScreen
    track={displayedSong}
    lines={state.lines} activeIndex={activeIndex}
    currentTime={isCurrentTrack ? currentTime : 0}
    duration={(isCurrentTrack && duration) || displayedSong.duration || 0}
    loading={state.loading} status={state.error || 'Lirik belum tersedia untuk lagu ini.'}
    onSeek={isCurrentTrack ? handleSeek : undefined}
    translated={translation?.lines || []} translation={translation} translationLoading={translation?.loading}
    onToggleTranslation={showTranslation} syncOffset={syncOffset} onSyncChange={handleSyncChange} estimated={state.estimated} provider={state.provider}
    isCurrentTrack={isCurrentTrack} onPlay={playDisplayedSong} onClose={onClose}
  />;
}

function CatalogDetailsDialog({ selection, onClose, onNotify }) {
  const { playQueue } = usePlayer();
  const [retry, setRetry] = useState(0), [compact, setCompact] = useState(false);
  const [state, setState] = useState({ loading: true, result: null, songs: [], error: '' });
  const item = selection?.item || {};
  const isArtist = selection?.type === 'artists';
  const isAlbum = selection?.type === 'albums';

  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true, result: null, songs: [], error: '' });
    getApi(isArtist ? 'artist' : 'album', { id: item.id }, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        const result = data.result || {};
        const source = isArtist ? (result.topSongs || []) : (result.songs || []);
        const fallbackArtist = result.name || result.artist || item.artist || item.title || '';
        const songs = source.filter((song) => /^[A-Za-z0-9_-]{11}$/.test(String(song.videoId || ''))).slice(0, 40).map((song) => ({
          id: `live:${song.videoId}`, videoId: song.videoId, title: song.title || 'Lagu tanpa judul',
          artist: song.artist && !/unknown artist/i.test(song.artist) ? song.artist : fallbackArtist,
          album: song.album || '', duration: song.duration || '',
          artwork: song.thumbnails?.at?.(-1)?.url || song.thumbnail || result.thumbnails?.at?.(-1)?.url || item.artwork || '/assets/music-cover.svg',
          isRemote: true,
        }));
        setState({ loading: false, result, songs, error: '' });
      })
      .catch((error) => { if (!controller.signal.aborted) setState({ loading: false, result: null, songs: [], error: friendlyError(error, 'Daftar lagu ini belum dapat dimuat sekarang.') }); });
    return () => controller.abort();
  }, [isArtist, item.id, item.title, item.artwork, retry]);

  const title = state.result?.name || state.result?.title || item.title || item.name || 'Katalog';
  const artwork = state.result?.thumbnails?.at?.(-1)?.url || item.artwork || '/assets/music-cover.svg';
  const compactSongs = [...new Map(state.songs.map(song => [song.id, song])).values()];
  if (compact && compactSongs.length) return <CompactPlaylistPlayer name={title} songs={compactSongs} onClose={() => setCompact(false)} />;
  return <DialogFrame title={isArtist ? 'Detail artis' : isAlbum ? 'Detail album' : 'Detail playlist'} onClose={onClose} className="catalog-dialog">
    <div className="catalog-dialog__heading"><img src={artwork} alt="" onError={(event) => { event.currentTarget.src = '/assets/music-cover.svg'; }} /><div><strong>{title}</strong><span>{isArtist ? 'Koleksi lagu pilihan' : state.result?.description || item.artist || (isAlbum ? 'Album pilihan' : 'Playlist pilihan')}</span></div></div>
    {state.loading ? <LoadingState label="Memuat detail katalog…" /> : null}
    {state.error ? <div className="live-discovery__error"><span>{state.error}</span><button type="button" onClick={() => setRetry((value) => value + 1)}>Coba lagi</button></div> : null}
    {!state.loading && !state.error ? <>
      <div className="catalog-dialog__toolbar"><span>{state.songs.length} lagu</span><button type="button" onClick={() => { if (!state.songs.length) { onNotify('Tidak ada lagu yang bisa diputar.'); return; } playQueue(state.songs, 0); onClose(); }}>Putar semua</button>{!isArtist && !isAlbum && <PlaylistOptions disabled={!state.songs.length} shuffleDisabled={state.songs.length < 2} onShuffle={() => { if (state.songs.length < 2) return; setState((prev) => ({ ...prev, songs: shuffleSongsArray(prev.songs) })); onNotify('Urutan lagu diacak.'); }} onCompact={() => { playQueue(compactSongs, 0); setCompact(true); }} />}</div>
      {state.songs.length ? <ol className="catalog-dialog__songs">{state.songs.map((song, index) => <li key={song.id}><button type="button" onClick={() => { playQueue(state.songs, index); onClose(); }}><span>{index + 1}</span><img src={song.artwork} alt="" /><span><strong>{song.title}</strong><small>{song.artist}</small></span><Play size={15} /></button></li>)}</ol> : <p className="lyrics-dialog__status">Belum ada lagu yang tersedia untuk detail ini.</p>}
    </> : null}
  </DialogFrame>;
}

function SettingsDialog({ dialog, profileName, profile, providerPhoto, email, authenticated, emailVerified, onSaveAccount, dataSaver, onSetDataSaver, privateSession, onSetPrivateSession, onClose, onSignOut, onOpenPlayer, onArtistSearch }) {
  const { playTrack, isPlaying, togglePlayback } = usePlayer();
  const [leaving, setLeaving] = useState(false), [leaveError, setLeaveError] = useState('');
  if (!dialog) return null;
  const { type, payload } = dialog;
  const titles = { account: 'Akun & Profil', data: 'Data Saver', privacy: 'Privacy', signout: 'Keluar akun', followers: 'Followers', following: 'Following', badge: 'Lencana', badges: 'Semua lencana', artist: 'Favorite artist' };
  return <DialogFrame title={titles[type] || 'Details'} onClose={onClose} className={type === 'account' ? 'account-settings-dialog' : type === 'badges' ? 'badges-dialog' : ''}>
    {type === 'account' && <><AccountProfileForm profileName={profileName} profile={profile} providerPhoto={providerPhoto} email={email} authenticated={authenticated} emailVerified={emailVerified} onSave={onSaveAccount} />{authenticated && <PasswordSettings />}</>}
    {type === 'data' && <div className="settings-dialog-body"><div className="dialog-icon"><Settings2 size={25} /></div><h3>Listen with less data</h3><p>When Data Saver is on, audio previews only load when you choose to play them. Artwork further down the page loads as you browse.</p><label className="switch-row"><span><strong>Data Saver</strong><small>{dataSaver ? 'On · lighter browsing' : 'Off · standard browsing'}</small></span><input type="checkbox" checked={dataSaver} onChange={(event) => onSetDataSaver(event.target.checked)} /><span className="switch" aria-hidden="true" /></label></div>}
    {type === 'privacy' && <div className="settings-dialog-body"><div className="dialog-icon"><ShieldCheck size={25} /></div><h3>Your listening, your choice</h3><p>Sesi privat menghentikan pencatatan riwayat dan waktu dengar untuk Statistik/Recap. {authenticated ? "Di luar sesi privat, riwayat dan koleksi disinkronkan hanya ke akun Anda, bukan profil publik." : "Aktivitas lain hanya tersimpan di perangkat ini, bukan profil publik."}</p><label className="switch-row"><span><strong>Private session</strong><small>{privateSession ? 'Aktif · tidak dicatat' : 'Nonaktif · statistik lokal aktif'}</small></span><input type="checkbox" checked={privateSession} onChange={(event) => onSetPrivateSession(event.target.checked)} /><span className="switch" aria-hidden="true" /></label></div>}
    {type === 'signout' && <div className="settings-dialog-body"><div className="dialog-icon"><LockKeyhole size={25} /></div><h3>Keluar dari akun?</h3><p>Musik akan berhenti dan sesi di browser ini akan ditutup. Riwayat, playlist, dan unduhan akun tidak dihapus; masuk kembali ke akun yang sama untuk membukanya.</p>{leaveError && <p role="alert">{leaveError}</p>}<div className="dialog-actions"><button type="button" disabled={leaving} onClick={onClose}>Batal</button><button type="button" className="dialog-primary" disabled={leaving} onClick={async () => { if (isPlaying) togglePlayback(); setLeaving(true); setLeaveError(''); try { await onSignOut(); } catch (error) { setLeaveError(friendlyError(error, 'Belum berhasil keluar sekarang. Periksa koneksi internetmu lalu coba lagi.')); setLeaving(false); } }}>{leaving ? 'Menutup sesi…' : 'Keluar akun'}</button></div></div>}
    {(type === 'followers' || type === 'following') && <div className="settings-dialog-body"><div className="dialog-icon"><UserRound size={25} /></div><h3>{type === 'followers' ? '152 followers' : '104 following'}</h3><p>{type === 'followers' ? 'A lovely little community listening along with you.' : 'Your favorite people and artists, all in one place.'}</p><div className="follower-preview"><img src="/assets/artist-woman-1.jpg" alt="" /><img src="/assets/artist-male-2.jpg" alt="" /><img src="/assets/artist-woman-3.jpg" alt="" /><span>And many more...</span></div></div>}
    {type === 'badge' && <div className="settings-dialog-body badge-dialog"><BadgeDetail badge={payload} /></div>}
    {type === 'badges' && <div className="settings-dialog-body badges-dialog-body"><BadgeGallery badges={payload.badges} /></div>}
    {type === 'artist' && <div className="settings-dialog-body artist-dialog"><img className="artist-dialog__photo" src={payload.photo} alt={payload.name} /><h3>{payload.name}</h3><p>Keep discovering the sounds you love.</p><div className="dialog-actions"><button type="button" onClick={() => onArtistSearch(payload)}>Explore artist</button><button type="button" className="dialog-primary" onClick={() => { playTrack(payload.track); onClose(); onOpenPlayer(); }}><Play size={16} fill="currentColor" /> Listen now</button></div></div>}
  </DialogFrame>;
}

function MusicApp({ dataSaver, onSetDataSaver }) {
  const player = usePlayer();
  const { preferences, platform } = useFeatures();
  const auth = useAuth(), authenticated = Boolean(auth.user?.uid), accountSync = useAccountSync();
  const { activeSection, direction: navigationDirection, navigate: navigateScreen, goBack, resetBackToHome } = useAppNavigation();
  const previousNavbar = useRef(preferences.navigationBar);
  useEffect(() => {
    if (previousNavbar.current && !preferences.navigationBar) resetBackToHome();
    previousNavbar.current = preferences.navigationBar;
  }, [preferences.navigationBar, resetBackToHome]);
  const [query, setQuery] = useState('');
  const search = useMusicSearch(query, activeSection === 'search');
  const [focusToken, setFocusToken] = useState(0);
  const [libraryTab, setLibraryTab] = useState('Playlists');
  const [likedIds, setLikedIds] = usePersistedState('soft-sound-liked', []);
  const [likedDetails, setLikedDetails] = usePersistedState('soft-sound-liked-details', {});
  const [downloadedIds, setDownloadedIds] = usePersistedState('soft-sound-playlists', []);
  const [downloadedTrackIds, setDownloadedTrackIds] = usePersistedState('soft-sound-track-downloads', []);
  const [likedArtist, setLikedArtist] = usePersistedState('soft-sound-artist-like', false);
  const [privateSession, setPrivateSession] = usePersistedState('soft-sound-private', false);
  useListeningRecorder(privateSession);
  // A fresh account must not publish a display placeholder as a local rename
  // while the real saved name is still arriving from background sync.
  const [deviceName, setDeviceName] = usePersistedState('soft-sound-name', authenticated ? '' : 'Pendengar');
  const [savedEmail, setEmail] = usePersistedState('soft-sound-email', '');
  const [storedProfile, setStoredProfile] = usePersistedState(PROFILE_KEY, defaultProfile());
  const profile = useMemo(() => { try { return normalizeProfile(storedProfile) || defaultProfile(); } catch { return defaultProfile(); } }, [storedProfile]);
  // Legacy names/emails are preserved, but never impersonate the verified
  // Google/Firebase identity. Only an explicit new profile edit overrides it.
  const profileName = profile.name || (authenticated ? auth.user.displayName || auth.user.email?.split('@')[0] || 'Pendengar' : deviceName);
  const providerPhoto = auth.user?.photoURL || '', avatar = profilePhoto(profile, providerPhoto);
  const email = authenticated ? auth.user.email : savedEmail;
  const [playerOpen, setPlayerOpen] = useState(() => Boolean(readSharedTrack()));
  const [dialog, setDialog] = useState(null);
  const [infoTrack, setInfoTrack] = useState(null);
  const [featureDialog, setFeatureDialog] = useState(null), [playlistTarget, setPlaylistTarget] = useState(null), [collectionId, setCollectionId] = useState('');
  const [lyricsTrack, setLyricsTrack] = useState(null);
  const [catalogDetails, setCatalogDetails] = useState(null);
  const [artistProfile, setArtistProfile] = useState(null);
  // Riwayat halaman artis: membuka "Artis serupa" menumpuk, tombol kembali
  // memulihkan artis sebelumnya (bukan langsung menutup).
  const artistStack = useRef([]);
  const openArtistPage = useCallback((next) => {
    if (!next?.id) return;
    setArtistProfile((current) => {
      if (current && current.id !== next.id) artistStack.current = [...artistStack.current.slice(-9), current];
      return current && current.id === next.id ? current : next;
    });
  }, []);
  const closeArtistPage = useCallback(() => {
    const previous = artistStack.current.pop();
    setArtistProfile(previous || null);
  }, []);
  const [toast, setToast] = useState('');
  const toastTimer = useRef(null);
  const safeLikedIds = Array.isArray(likedIds) ? likedIds : [];

  const notify = useCallback((message) => {
    if (!message) return;
    setToast(friendlyError(message, String(message)));
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3900);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  // "Info Artis" dari menu pemutar: pakai ID artis bila lagu membawanya,
  // kalau tidak cari artis bernama sama lewat API lalu buka halaman artisnya.
  const openArtistFromTrack = useCallback(async (song) => {
    if (!song) return;
    const name = String(song.artist || '').split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b|\bdan\b)\s*/i)[0].trim();
    if (song.artistId) { setPlayerOpen(false); if (artistProfile?.id === song.artistId) return; artistStack.current = []; setArtistProfile({ id: song.artistId, title: name || song.artist, name: name || song.artist, artwork: song.artwork }); return; }
    if (!name || /^(unknown|tidak diketahui|artis)$/i.test(name)) { notify('Nama artis lagu ini belum tersedia.'); return; }
    try {
      const data = await getApi('search', { query: name.slice(0, 120), type: 'artists' });
      const list = Array.isArray(data?.result?.artists) ? data.result.artists : [];
      const lower = name.toLowerCase();
      const match = list.find(item => String(item.title || '').trim().toLowerCase() === lower) || list.find(item => String(item.title || '').toLowerCase().includes(lower)) || list[0];
      if (!match?.id) { notify(`Halaman artis ${name} belum ditemukan.`); return; }
      setPlayerOpen(false);
      artistStack.current = [];
      setArtistProfile({ id: match.id, title: match.title || name, name: match.title || name, artwork: match.cover || song.artwork });
    } catch (error) {
      notify(error?.message || 'Belum bisa membuka halaman artis. Coba lagi.');
    }
  }, [notify]);

  const navigate = useCallback((id, focusSearch = false) => {
    navigateScreen(id);
    if (focusSearch) setFocusToken(value => value + 1);
  }, [navigateScreen]);
  const chooseSearch = useCallback(term => {
    setQuery(term);
    search.remember(term);
    navigate('search');
  }, [search.remember, navigate]);

  const toggleLike = useCallback((id, trackOverride) => {
    const currentLiked = safeLikedIds;
    const wasLiked = currentLiked.includes(id);
    setLikedIds((current) => {
      const safe = Array.isArray(current) ? current : [];
      return safe.includes(id) ? safe.filter((entry) => entry !== id) : [...safe, id];
    });
    setLikedDetails((current) => {
      const next = { ...(current && typeof current === 'object' ? current : {}) };
      if (wasLiked) delete next[id];
      else {
        const track = trackOverride || player.resolveTrack(id);
        if (track) next[id] = { id, videoId: track.videoId || '', title: track.title || 'Lagu', artist: track.artist || 'Artis', artwork: track.artwork || track.thumbnail || '/assets/music-cover.svg', genre: track.genre || '', isRemote: Boolean(track.isRemote || String(id).startsWith('live:')) };
      }
      return next;
    });
  }, [safeLikedIds, player, setLikedDetails, setLikedIds]);
  const likedTracks = useMemo(() => safeLikedIds.map((id) => player.resolveTrack(id) || likedDetails?.[id]).filter(Boolean), [safeLikedIds, likedDetails, player]);
  const isLiked = useCallback((id) => safeLikedIds.includes(id), [safeLikedIds]);
  const toggleDownload = useCallback((id) => {
    const wasSaved = downloadedIds.includes(id);
    setDownloadedIds((current) => current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]);
    notify(wasSaved ? 'Kurasi dihapus dari simpanan.' : 'Kurasi rekomendasi disimpan; audio belum diunduh.');
  }, [downloadedIds, setDownloadedIds, notify]);
  const toggleTrackDownload = useCallback((id) => setDownloadedTrackIds((current) => current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]), [setDownloadedTrackIds]);
  // Putar lagu langsung dari penyimpanan offline (dipakai kartu "Musik offline").
  const playOfflineItem = useCallback((item) => {
    if (!item?.id) return;
    const existing = player.resolveTrack(item.id);
    const value = existing || {
      id: item.id, videoId: item.videoId || '', title: item.title, artist: item.artist,
      album: item.album || '', artwork: item.artworkUrl || '/assets/music-cover.svg',
      duration: Number(item.duration) || 0, isRemote: true,
    };
    player.playTrack(value, true);
    notify('Memutar lagu dari penyimpanan offline.');
  }, [player, notify]);
  const openDialog = useCallback((type, payload) => { if (['appearance', 'stats', 'about', 'import'].includes(type)) setFeatureDialog({ type, payload });else setDialog({ type, payload }); }, []);
  const closeDialog = useCallback(() => setDialog(null), []);

  const voiceSearch = () => {
    navigate('search');
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) { navigate('search', true); notify('Pencarian suara belum didukung browser ini. Silakan ketik pencarian.'); return; }
    const recognition = new Recognition();
    recognition.lang = navigator.language || 'en-US';
    recognition.interimResults = false;
    recognition.onresult = (event) => { chooseSearch(event.results[0][0].transcript); notify('Pencarian suara selesai.'); };
    recognition.onerror = () => notify('Suara belum terdengar. Silakan ketik pencarian.');
    try { recognition.start(); notify('Mendengarkan judul lagu atau artis…'); }
    catch { notify('Mikrofon tidak tersedia. Silakan ketik pencarian.'); }
  };

  useEffect(() => {
    function onShortcut(event) {
      const target = event.target;
      if (event.defaultPrevented || target instanceof HTMLElement && target.closest('[data-button-group-menu]')) return;
      const editing = target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if (editing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === '/' && !event.shiftKey) {
        event.preventDefault();
        navigate('search', true);
        return;
      }
      if (target instanceof HTMLElement && target.closest('button,a,[role="button"]')) return;
      if (event.key === ' ' || event.code === 'Space') { event.preventDefault(); player.togglePlayback(); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); player.seekBy(-5); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); player.seekBy(5); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); player.setVolume(Math.min(1, player.volume + 0.05)); }
      else if (event.key === 'ArrowDown') { event.preventDefault(); player.setVolume(Math.max(0, player.volume - 0.05)); }
      else if (event.key.toLowerCase() === 'l') { event.preventDefault(); toggleLike(player.currentId); notify(safeLikedIds.includes(player.currentId) ? 'Dihapus dari Lagu Disukai.' : 'Ditambahkan ke Lagu Disukai.'); }
    }
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [player, navigate, toggleLike, safeLikedIds, notify]);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => { if (entry.isIntersecting) { entry.target.classList.add('is-revealed'); observer.unobserve(entry.target); } });
    }, { threshold: 0.08 });
    document.querySelectorAll('.home-section, .search-section, .chart-card, .chart-ranking, .profile-section, .library-music-grid').forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  // A failed or cancelled first attempt must not remove the user's retry path.
  const audioActive = player.hasPlaybackSession || player.isPlaying || player.isBuffering || player.audioReady;
  return <SongActionsProvider navigationKey={`${activeSection}:${playerOpen}:${collectionId}`} isLiked={isLiked} onLike={toggleLike} onNotify={notify} onPlaylist={track => setPlaylistTarget({ track })} onInfo={setInfoTrack}>
  <div className={`app-shell app-shell--focused ${preferences.navigationBar ? 'app-shell--with-navbar' : ''} ${activeSection === 'search' ? 'app-shell--searching' : ''} ${dataSaver ? 'app-shell--data-saver' : ''} ${audioActive ? 'app-shell--has-player' : ''}`} data-playing={player.isPlaying} style={{ '--ambient-art': `url(${JSON.stringify(artworkUrl(player.track.artwork))})` }}>
    <a href="#music-content" className="skip-link">Langsung ke musik</a>
    <AppHeader section={activeSection} onNavigate={navigate} onBack={goBack} profileName={profileName} profilePhoto={avatar} />
    <main id="music-content" tabIndex={-1} className="showcase" aria-label="Aplikasi musik" data-nav-direction={navigationDirection}>
      <HomePanel activeSection={activeSection} onNavigate={navigate} onLibraryTab={setLibraryTab} onOpenLyrics={setLyricsTrack} onNotify={notify} likedIds={safeLikedIds} profileName={profileName} accountIdentity={authenticated} canSignIn={auth.signInAvailable} privateSession={privateSession} />
      <SearchPanel activeSection={activeSection} query={query} onQueryChange={setQuery} history={search.history} onHistoryPick={chooseSearch} onHistoryRemove={search.remove} onHistoryClear={search.clear} onFocusSearch={() => navigate('search', true)} onOpenPlayer={() => setPlayerOpen(true)} onOpenLyrics={setLyricsTrack} onOpenCatalog={setCatalogDetails} onOpenArtist={(item) => { artistStack.current = []; setArtistProfile(item); }} onNotify={notify} />
      <LibraryPanel onPlayOffline={playOfflineItem} onNotify={notify} onImport={() => openDialog('import')} onCreate={() => setPlaylistTarget({ track: null })} onOpenCollection={setCollectionId} activeSection={activeSection} onNavigate={navigate} tab={libraryTab} onTabChange={setLibraryTab} downloadedIds={downloadedIds} downloadedTrackIds={downloadedTrackIds} onToggleDownload={toggleDownload} likedIds={safeLikedIds} likedTracks={likedTracks} onPlayQueue={player.playQueue} onToggleLike={toggleLike} likedArtist={likedArtist} onToggleArtistLike={() => setLikedArtist((value) => !value)} onArtistOpen={(artist) => openDialog('artist', artist)} onOpenLyrics={setLyricsTrack} />
      <ProfilePanel activeSection={activeSection} onNavigate={navigate} onOpenModal={openDialog} profileName={profileName} profilePhoto={avatar} accountIdentity={authenticated} canSignIn={auth.signInAvailable} email={email} emailVerified={auth.user?.emailVerified} privateSession={privateSession} likedCount={safeLikedIds.length} />
    </main>
    <SearchDock active={activeSection === 'search'} query={query} onChange={setQuery} onActivate={() => navigate('search')} onExit={goBack} onMic={voiceSearch} onSubmit={search.remember} suggestions={search.suggestions} onSuggestion={chooseSearch} focusToken={focusToken} navigation={preferences.navigationBar ? <NavigationBar section={activeSection} onNavigate={navigate} richGlass={platform.richGlass} /> : null}>
      {audioActive && <PlayingPill onOpen={() => setPlayerOpen(true)} />}
    </SearchDock>
    <PlayerErrorReporter onNotify={notify} />
    {catalogDetails && <CatalogDetailsDialog selection={catalogDetails} onClose={() => setCatalogDetails(null)} onNotify={notify} />}
    <Presence show={Boolean(artistProfile)}>{artistProfile && <ArtistProfile artist={artistProfile} onClose={closeArtistPage} onOpenArtist={openArtistPage} onNotify={notify} isLiked={isLiked} onToggleLike={toggleLike} onOpenPlayer={() => setPlayerOpen(true)} />}</Presence>
    {                                                                                                }
    <Presence show={playerOpen}><PlayerModal onClose={() => setPlayerOpen(false)} isLiked={isLiked} onToggleLike={toggleLike} onOpenLyrics={setLyricsTrack} onOpenCard={track => setFeatureDialog({ type: 'card', track })} onNotify={notify} onOpenArtist={openArtistFromTrack} /></Presence>
    <NativeBridge onNotify={notify} />
    <Presence show={Boolean(lyricsTrack)}>{lyricsTrack && <LyricsDialog key={lyricsTrack.videoId || `${lyricsTrack.title}:${lyricsTrack.artist}`} song={lyricsTrack} onClose={() => setLyricsTrack(null)} />}</Presence>
    {collectionId && <CollectionDetails id={collectionId} onClose={() => setCollectionId('')} onNotify={notify} />}
    {infoTrack && <SongInfoDialog track={infoTrack} onClose={() => setInfoTrack(null)} onVideo={track => { setInfoTrack(null); setFeatureDialog({ type: 'video', track }); }} onCard={track => { setInfoTrack(null); setFeatureDialog({ type: 'card', track }); }} />}
    {playlistTarget && <PlaylistChooser track={playlistTarget.track} onClose={() => setPlaylistTarget(null)} onNotify={notify} />}
    {featureDialog?.type === 'appearance' && <AppearanceSettings onClose={() => setFeatureDialog(null)} />}
    {featureDialog?.type === 'about' && <AboutDialog onClose={() => setFeatureDialog(null)} />}
    {featureDialog?.type === 'stats' && <StatsDialog onClose={() => setFeatureDialog(null)} />}
    {featureDialog?.type === 'import' && <SpotifyImport onClose={() => setFeatureDialog(null)} onNotify={notify} />}
    {featureDialog?.type === 'video' && <VideoSourceDialog track={featureDialog.track} onClose={() => setFeatureDialog(null)} onNotify={notify} />}
    {featureDialog?.type === 'card' && <Suspense fallback={null}><CombinedCardDialog track={featureDialog.track} initialLiked={isLiked(featureDialog.track?.id)} onClose={() => setFeatureDialog(null)} onNotify={notify} /></Suspense>}
    {dialog && <SettingsDialog dialog={dialog} profileName={profileName} profile={profile} providerPhoto={providerPhoto} email={email} authenticated={authenticated} emailVerified={auth.user?.emailVerified} onSaveAccount={async (value, updatedEmail) => {
      const next = normalizeProfile(value), serialized = JSON.stringify(next);
      try { appStorage.setItem(PROFILE_KEY, serialized);if (appStorage.getItem(PROFILE_KEY) !== serialized) throw new Error('Storage unavailable'); }
      catch { throw new Error('Penyimpanan perangkat penuh atau diblokir. Profil belum disimpan; kosongkan ruang lalu coba lagi.'); }
      setStoredProfile(next);if (!authenticated) { setDeviceName(next.name);setEmail(updatedEmail); }
      closeDialog();notify(authenticated ? 'Profil disimpan di perangkat; menunggu sinkronisasi akun.' : 'Profil disimpan di perangkat ini.');
      if (authenticated) accountSync.sync();
    }} dataSaver={dataSaver} onSetDataSaver={onSetDataSaver} privateSession={privateSession} onSetPrivateSession={setPrivateSession} onClose={closeDialog} onSignOut={async () => { await auth.signOut(); }} onOpenPlayer={() => setPlayerOpen(true)} onArtistSearch={(artist) => { setQuery(artist.name); closeDialog(); navigate('search', true); }} />}
    <Toast message={toast} onDismiss={() => setToast('')} />
  </div></SongActionsProvider>;
}

export default function App() {
  const [dataSaver, setDataSaver] = usePersistedState('soft-sound-data-saver', false);
  return <FeaturesProvider><PlayerProvider dataSaver={dataSaver}><MusicApp dataSaver={dataSaver} onSetDataSaver={setDataSaver} /></PlayerProvider></FeaturesProvider>;
}
