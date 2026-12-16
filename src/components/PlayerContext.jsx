import { resolveAudioApi } from '../lib/audioSourceResolver.js';
import { cachedAudioSource, cachedTracks, prewarmAudioSource, rememberAudioSource, rememberTracks } from '../lib/fastCache.js';
import { appStorage } from '../lib/accountStorage.js';
import { createMediaHandoff } from '../lib/mediaHandoff.js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { trackById, tracks } from '../data/music.js';
import { usePersistedState } from '../hooks/usePersistedState.js';
import { cachedOfflineUrl, getOfflineUrl, initOffline } from '../lib/offline.js';
import { coverFor, artworkUrl } from '../lib/cover.js';
import { mediaArtwork } from '../lib/mediaArtwork.js';
import { readSharedTrack } from '../lib/shareTrack.js';
import { lyricDuration } from '../lib/lyricTiming.js';
import { audioTicketExpired, playAudio, playbackFailure, playbackMessage, waitForPlayIntent } from '../lib/playback.js';

const PlayerContext = createContext(null);
const PlayerPositionContext = createContext(null);
const DEFAULT_QUEUE = tracks.map((track) => track.id);
const DEFAULT_SPEED = 1;
const SPEED_STEPS = [0.75, 1, 1.25, 1.5, 2];


function readResume() {
  try {
    const value = JSON.parse(appStorage.getItem('soft-sound-resume') || 'null');
    if (value && trackById[value.id] && Number.isFinite(Number(value.time))) {
      return { id: value.id, time: Math.max(0, Number(value.time)) };
    }
  } catch {                                  }
  return null;
}

function getInitialTrackId() {
  const shared = readSharedTrack();
  if (trackById[shared?.id] || validRemote(shared)) return shared.id;
  return readResume()?.id || 'worst';
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '0:00';
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

// Sumber audio untuk sebuah lagu: kalau lagu sudah diunduh, pakai blob lokal
// (jalan tanpa internet); kalau belum, pakai stream /api/audio milik lagu.
// Versi sinkron: penting agar audio.play() tetap terjadi di dalam gesture
// pengguna (kalau menunggu await, izin autoplay mobile bisa hilang).
function resolveAudioSourceSync(item) {
  if (!item) return '';
  const offline = cachedOfflineUrl(item.id);
  if (offline) return offline;
  // Tiket dari sesi sebelumnya dipakai bila masih berlaku; ini menghilangkan
  // tunggu /api/ytplay (hingga 18 detik) untuk lagu yang baru saja diputar.
  const cached = cachedAudioSource(item.id);
  if (cached) return cached;
  return typeof item.audio === 'string' && !audioTicketExpired(item.audio) ? item.audio : '';
}

async function resolveAudioSource(item) {
  if (!item) return '';
  const offline = cachedOfflineUrl(item.id) || (await getOfflineUrl(item.id));
  if (offline) return offline;
  const cached = cachedAudioSource(item.id);
  if (cached) return cached;
  return typeof item.audio === 'string' && !audioTicketExpired(item.audio) ? item.audio : '';
}

function validRemote(track) {
  return Boolean(track && /^live:[A-Za-z0-9_-]{11}$/.test(String(track.id || '')) && /^[A-Za-z0-9_-]{11}$/.test(String(track.videoId || '')));
}

function queueId(value) {
  if (typeof value === 'string') return value;
  return value && typeof value.id === 'string' ? value.id : '';
}

export function PlayerProvider({ children, dataSaver = false }) {
  const audioRef = useRef(null);
  const audioTrackRef = useRef(null);
  const [audioElement, setAudioElement] = useState(null);
  const getAudioTrack = useCallback(() => audioTrackRef.current, []);
  const initialShared = useRef(readSharedTrack());
  const initialRemote = (() => {
    // Lagu live yang pernah dibuka diingat di perangkat supaya antrean, favorit,
    // dan cover tetap tampil setelah halaman dimuat ulang (dulu hilang → hanya
    // tersisa "Lagu tersimpan", dan pemutaran ulang harus resolve dari nol).
    const stored = cachedTracks();
    const base = validRemote(initialShared.current) ? { [initialShared.current.id]: initialShared.current } : {};
    return { ...stored, ...base };
  })();
  const currentIdRef = useRef(getInitialTrackId());
  const initialResume = initialShared.current ? { id: currentIdRef.current, time: 0 } : readResume() || { id: currentIdRef.current, time: 0 };
  const [currentId, setCurrentId] = useState(currentIdRef.current);
  const [remoteTracks, setRemoteTracks] = useState(() => initialRemote);
  const remoteTracksRef = useRef(initialRemote);
  const [queueIds, setPersistedQueueIds] = usePersistedState('soft-sound-queue', [...Object.keys(initialRemote), ...DEFAULT_QUEUE]);
  const queueRef = useRef(queueIds);
  // Update the imperative playback queue before React renders, so rapid
  // next/previous/select commands always observe the most recent order.
  const setQueueIds = useCallback((next) => {
    const value = typeof next === 'function' ? next(queueRef.current) : next;
    queueRef.current = value;
    setPersistedQueueIds(value);
  }, [setPersistedQueueIds]);
  const [shuffle, setShuffle] = usePersistedState('soft-sound-shuffle', false);
  const shuffleRef = useRef(shuffle);
  const [repeatMode, setRepeatMode] = usePersistedState('soft-sound-repeat', 'off');
  const repeatRef = useRef(repeatMode);
  const [autoNext, setAutoNext] = usePersistedState('soft-sound-auto-next', true);
  const autoNextRef = useRef(autoNext);
  const [playbackRate, setPlaybackRateState] = usePersistedState('soft-sound-speed', DEFAULT_SPEED);
  const speedRef = useRef(playbackRate);
  const [resume, setResume] = usePersistedState('soft-sound-resume', initialResume);
  const resumeRef = useRef(resume || initialResume);
  const lastResumeSave = useRef(0);
  const commandVersion = useRef(0);
  const sourceAttemptRef = useRef(null);
  const pendingSeekRef = useRef(null);
  const recoveryRef = useRef(null);
  const sourceRequestRef = useRef(null);
  const remoteRetryIds = useRef(new Set());
  const offlineFallbackTried = useRef(new Set());
  const lastShuffleId = useRef('');
  const sleepTimerRef = useRef(null);
  const commandRef = useRef({});
  const [hasPlaybackSession, setHasPlaybackSession] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(initialResume?.id === currentIdRef.current ? initialResume.time : 0);
  const currentTimeRef = useRef(initialResume?.id === currentIdRef.current ? initialResume.time : 0);
  const [duration, setDuration] = useState(() => lyricDuration((trackById[currentIdRef.current] || initialRemote[currentIdRef.current])?.duration) || 0);
  const [error, setError] = useState('');
  const [volume, setVolumeState] = usePersistedState('soft-sound-volume', 0.7);
  const volumeRef = useRef(volume);
  const [sleepTimer, setSleepTimer] = useState(null);
  const [audioReady, setAudioReady] = useState(false);

  const mediaHandoffRef = useRef(null);
  if (!mediaHandoffRef.current) mediaHandoffRef.current = createMediaHandoff({
    getAudio: () => audioRef.current,
    getTrackId: () => currentIdRef.current,
    onPosition: (time) => { currentTimeRef.current = time; setCurrentTime(time); },
    onResumeError: () => setError('Ketuk Putar untuk melanjutkan audio.'),
  });
  const beginExternalPlayback = useCallback((controller) => {
    setIsBuffering(false);
    return mediaHandoffRef.current.acquire(controller);
  }, []);

  useEffect(() => { queueRef.current = queueIds; }, [queueIds]);
  useEffect(() => { shuffleRef.current = shuffle; }, [shuffle]);
  useEffect(() => { repeatRef.current = repeatMode; }, [repeatMode]);
  useEffect(() => { autoNextRef.current = autoNext; }, [autoNext]);
  useEffect(() => { speedRef.current = playbackRate; }, [playbackRate]);
  const initialShareApplied = useRef(false);
  useEffect(() => {
    if (initialShared.current && !initialShareApplied.current) {
      initialShareApplied.current = true;
      const fresh = { id: currentIdRef.current, time: 0 };
      resumeRef.current = fresh;setResume(fresh);
    } else resumeRef.current = resume;
  }, [resume, setResume]);
  useEffect(() => { volumeRef.current = volume; }, [volume]);
  useEffect(() => { remoteTracksRef.current = remoteTracks; }, [remoteTracks]);
  useEffect(() => { sleepTimerRef.current = sleepTimer; }, [sleepTimer]);

  const protectedIdsRef = useRef(new Set(Object.keys(initialRemote)));

  const registerTracks = useCallback((values) => {
    const list = Array.isArray(values) ? values : [values];
    const next = { ...remoteTracksRef.current };
    // Lagu live (id "live:…") tidak ada di katalog statis; tandai agar
    // sanitasi antrian tidak membuangnya.
    (Array.isArray(values) ? values : [values]).forEach((item) => {
      if (item && typeof item.id === 'string' && item.id.startsWith('live:')) protectedIdsRef.current.add(item.id);
    });
    for (const item of list) {
      if (validRemote(item)) next[item.id] = { ...next[item.id], ...item, isRemote: true };
      else if (trackById[item?.id] && item.videoId === trackById[item.id].videoId) {
        // Keep short-lived sources in memory for curated songs too. Preserve
        // canonical metadata; never persist a signed URL into the catalog.
        const audio = typeof item.audio === 'string' && item.audio.startsWith('/api/audio?') ? item.audio : next[item.id]?.audio;
        next[item.id] = { ...trackById[item.id], ...(audio ? { audio } : {}) };
      }
    }
    remoteTracksRef.current = next;
    setRemoteTracks(next);
    rememberTracks(list.filter((item) => item && item.isRemote));
    return next;
  }, []);

  const setQueue = useCallback((values, { preserveCurrent = false } = {}) => {
    const raw = Array.isArray(values) ? values : [];
    const seen = new Set();
    // Batch-register once: repeatedly copying the registry for each song makes
    // large playlists quadratic and can exhaust a mobile browser's memory.
    const remote = raw.filter(value => value && typeof value === 'object' && validRemote(value));
    if (remote.length) registerTracks(remote);
    const ids = raw.map(queueId).filter((id) => {
      if (!id || (!trackById[id] && !remoteTracksRef.current[id]) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    const current = currentIdRef.current;
    if (preserveCurrent && current && !seen.has(current) && (trackById[current] || remoteTracksRef.current[current])) ids.unshift(current);
    setQueueIds(ids.length ? ids : current ? [current] : DEFAULT_QUEUE);
  }, [registerTracks, setQueueIds]);

  const resolveTrack = useCallback((value) => {
    const id = queueId(value);
    if (value && typeof value === 'object' && validRemote(value)) return { ...remoteTracksRef.current[id], ...value, isRemote: true };
    return remoteTracksRef.current[id] || trackById[id] || null;
  }, []);

  const changeTrack = useCallback(async (value, autoplay = true, options = {}) => {
    let item = resolveTrack(value);
    if (!item && typeof value === 'object' && validRemote(value)) {
      registerTracks(value);
      item = value;
    }
    if (!item || !audioRef.current) return false;
    const id = item.id, audio = audioRef.current;
    // Repeated taps on the same unresolved selection must not restart it.
    if (autoplay && !options.forceRefresh && currentIdRef.current === id && sourceRequestRef.current) return false;
    setHasPlaybackSession(true);
    mediaHandoffRef.current.stop();
    sourceRequestRef.current?.abort();
    const version = ++commandVersion.current;
    pendingSeekRef.current = null;
    const changed = currentIdRef.current !== id;
    const preservePosition = !changed && (options.preservePosition || Boolean(audio.getAttribute('src')));
    const position = preservePosition ? Number(currentTimeRef.current) || 0 : 0;
    if (!options.retried) {
      remoteRetryIds.current.delete(id);
      offlineFallbackTried.current.delete(id);
    }
    // Do not keep the previous song audible under the new song's title while
    // waiting on a provider. A late resolver can never replace a newer tap.
    if (changed || options.forceRefresh) audio.pause();
    if (changed && audio.getAttribute('src')) {
      // Stop downloading the superseded stream, not just its sound.
      audio.removeAttribute('src');
      audio.load();
    }
    setError('');
    setIsBuffering(Boolean(autoplay));
    if (changed) {
      currentIdRef.current = id;
      setCurrentId(id);
      currentTimeRef.current = 0;
      setCurrentTime(0);
      setDuration(lyricDuration(item.duration) || 0);
      setAudioReady(false);
      const nextResume = { id, time: 0 };
      resumeRef.current = nextResume;
      setResume(nextResume);
    }

    let audioUrl = resolveAudioSourceSync(item);
    const offlineSource = audioUrl.startsWith('blob:');
    if (!offlineSource && item.isRemote && (options.forceRefresh || !audioUrl.startsWith('/api/audio?') || audioTicketExpired(audioUrl))) {
      const controller = new AbortController();
      sourceRequestRef.current = controller;
      try {
        await waitForPlayIntent(controller.signal);
        if (version !== commandVersion.current) return false;
        const data = await resolveAudioApi({ v: item.videoId, title: item.title || '', artist: item.artist || '' }, { signal: controller.signal, onWait: () => { if (version === commandVersion.current) setError('Sumber musik sedang sibuk. Menunggu sebentar lalu mencoba lagi…'); } });
        audioUrl = data.result?.stream?.proxy || data.result?.download?.proxy;
        if (typeof audioUrl !== 'string' || !audioUrl.startsWith('/api/audio?')) throw new Error('INVALID_AUDIO_SOURCE');
        if (version !== commandVersion.current) return false;
        item = { ...item, audio: audioUrl };
        registerTracks(item);
      } catch (reason) {
        if (version !== commandVersion.current) return false;
        const fallback = await resolveAudioSource(item).catch(() => '');
        if (version !== commandVersion.current) return false;
        if (fallback?.startsWith('blob:')) audioUrl = fallback;
        else {
          setIsPlaying(false); setIsBuffering(false);
          setError(reason?.name === 'AbortError' && navigator.onLine !== false
            ? 'Sumber audio terlalu lama merespons. Coba lagi sebentar.'
            : playbackMessage(reason, navigator.onLine !== false));
          return false;
        }
      } finally {
        if (sourceRequestRef.current === controller) sourceRequestRef.current = null;
      }
    }
    if (version !== commandVersion.current) return false;
    if (!audioUrl) {
      setIsPlaying(false); setIsBuffering(false);
      setError('Audio untuk lagu ini belum tersedia.');
      return false;
    }
    // Ingat sumber bertiket yang baru didapat agar pemutaran berikutnya langsung
    // jalan (tanpa menunggu /api/ytplay lagi).
    if (audioUrl.startsWith('/api/audio?') && !audioTicketExpired(audioUrl)) rememberAudioSource(id, audioUrl);
    const mustLoad = changed || audio.getAttribute('src') !== audioUrl || options.forceRefresh || Boolean(audio.error);
    sourceAttemptRef.current = { id, version };
    audioTrackRef.current = item;
    audio.dataset.trackId = id;
    if (mustLoad) {
      audio.dispatchEvent(new Event('rikimusicfy:before-source-change'));
      audio.pause();
      if (preservePosition) {
        resumeRef.current = { id, time: position };
        setResume(resumeRef.current);
      }
      pendingSeekRef.current = { id, version, time: preservePosition ? position : resumeRef.current?.id === id ? Number(resumeRef.current.time) || 0 : 0 };
      audio.src = audioUrl;
      audio.playbackRate = Number(speedRef.current) || DEFAULT_SPEED;
      audio.load();
    }
    if (!autoplay) {
      audio.pause();
      setIsPlaying(false); setIsBuffering(false);
      return true;
    }
    setIsBuffering(true);
    // Cached sources stay inside the tap. A first network resolve can outlive
    // browser activation; keep its source and show a truthful tap-to-play hint.
    const result = await playAudio(audio);
    if (version !== commandVersion.current || mediaHandoffRef.current.current()) return false;
    if (result.ok) { setIsPlaying(true); setIsBuffering(false);setError('');return true; }
    if (result.kind === 'cancelled') { setIsBuffering(false);return false; }
    return commandRef.current.recoverPlayback?.(item, version, result.error) || false;
  }, [registerTracks, resolveTrack, setResume]);

  // Both the media error event and play() rejection reach one recovery job.
  // No download? Continue to one fresh signed source, rather than returning
  // early or repeatedly playing the same rejected URL. A newer command wins.
  const recoverPlayback = useCallback((item, version, reason) => {
    if (!item || version !== commandVersion.current || currentIdRef.current !== item.id || mediaHandoffRef.current.current()) return false;
    const kind = playbackFailure(reason);
    if (kind === 'cancelled') return false;
    if (kind === 'blocked') {
      setIsPlaying(false);setIsBuffering(false);
      setError(playbackMessage(reason));
      return false;
    }
    if (recoveryRef.current?.version === version) return recoveryRef.current.promise;
    const promise = (async () => {
      setIsPlaying(false);setIsBuffering(true);
      const source = audioRef.current?.getAttribute('src') || '';
      if (!source.startsWith('blob:') && !offlineFallbackTried.current.has(item.id)) {
        offlineFallbackTried.current.add(item.id);
        const offline = await getOfflineUrl(item.id).catch(() => '');
        if (version !== commandVersion.current) return false;
        if (offline) return commandRef.current.changeTrack?.(item, true, { retried: true, preservePosition: true });
      }
      if (version !== commandVersion.current) return false;
      if (item.isRemote && navigator.onLine !== false && !remoteRetryIds.current.has(item.id)) {
        remoteRetryIds.current.add(item.id);
        return commandRef.current.changeTrack?.(item, true, { forceRefresh: true, retried: true, preservePosition: true });
      }
      setIsPlaying(false);setIsBuffering(false);
      setError(playbackMessage(reason, navigator.onLine !== false));
      return false;
    })();
    recoveryRef.current = { version, promise };
    return promise;
  }, []);

  const playTrack = useCallback((value, autoplay = true, collection) => {
    const selectedFromQueue = Array.isArray(collection) ? collection.find((entry) => queueId(entry) === queueId(value)) : null;
    let item = typeof value === 'object' ? value : resolveTrack(value) || (selectedFromQueue && typeof selectedFromQueue === 'object' ? selectedFromQueue : null);
    if (item?.isRemote || validRemote(item)) {
      registerTracks(item);
      item = { ...remoteTracksRef.current[item.id], ...item, isRemote: true };
    }
    if (!item) return false;
    const id = item.id;
    if (collection) {
      setQueue(collection, { preserveCurrent: false });
    } else if (!queueRef.current.includes(id)) {
      setQueueIds((current) => [...current.filter((entry) => entry !== id), id]);
    }
    return changeTrack(item, autoplay);
  }, [changeTrack, registerTracks, resolveTrack, setQueue, setQueueIds]);

  const playRemoteTrack = useCallback((track, collection) => {
    if (!validRemote(track) || (track.audio && !track.audio.startsWith('/api/audio?'))) {
      throw new Error('Sumber musik live tidak valid.');
    }
    const registry = registerTracks([...(collection || []), track]);
    const item = { ...registry[track.id], ...track, isRemote: true };
    const playlist = Array.isArray(collection) && collection.length ? collection : [item];
    return playTrack(item, true, playlist);
  }, [playTrack, registerTracks]);

  const playQueue = useCallback((values, start = 0, options = {}) => {
    const items = Array.isArray(values) ? values : [];
    const ids = items.map(queueId);
    const unique = [...new Set(ids)].filter(Boolean);
    if (!unique.length) return false;
    setQueue(items, { preserveCurrent: false });
    const index = Math.max(0, Math.min(Number(start) || 0, items.length - 1));
    const item = typeof items[index] === 'object' ? items[index] : resolveTrack(items[index]);
    return item ? changeTrack(item, true, options) : false;
  }, [changeTrack, resolveTrack, setQueue]);

  const seek = useCallback((seconds) => {
    const external = mediaHandoffRef.current.current();
    if (external) { external.seek?.(Math.max(0, Number(seconds) || 0)); return; }
    const audio = audioRef.current;
    if (!audio) return;
    const max = Number.isFinite(audio.duration) ? audio.duration : Number(duration) || 0;
    try { audio.currentTime = Math.max(0, Math.min(Number(seconds) || 0, max)); } catch { return; }
    currentTimeRef.current = audio.currentTime;
    setCurrentTime(audio.currentTime);
  }, [duration]);

  const seekBy = useCallback((seconds) => {
    const audio = audioRef.current;
    if (!audio) return;
    const external = mediaHandoffRef.current.current();
    seek((Number(external?.snapshot?.()?.time ?? audio.currentTime) || 0) + Number(seconds || 0));
  }, [seek]);

  const setVolume = useCallback((value) => {
    const nextVolume = Math.max(0, Math.min(1, Number(value)));
    volumeRef.current = nextVolume;
    setVolumeState(nextVolume);
    if (audioRef.current) audioRef.current.volume = nextVolume;
    mediaHandoffRef.current.current()?.setVolume?.(nextVolume);
  }, [setVolumeState]);

  const pausePlayback = useCallback(() => {
    commandVersion.current += 1;
    sourceRequestRef.current?.abort();sourceRequestRef.current = null;
    mediaHandoffRef.current.current()?.pause?.();
    audioRef.current?.pause();
    setIsPlaying(false);setIsBuffering(false);setError('');
  }, []);

  // Tutup mini player sekaligus hentikan sesi pemutaran. Berbeda dari pause:
  // sumber audio dilepas dan seluruh penanda sesi dibersihkan supaya pill
  // hilang, tanpa menghapus lagu dari antrean atau koleksi pengguna.
  const dismissPlayer = useCallback(() => {
    commandVersion.current += 1;
    sourceRequestRef.current?.abort(); sourceRequestRef.current = null;
    pendingSeekRef.current = null;
    sourceAttemptRef.current = null;
    audioTrackRef.current = null;
    recoveryRef.current = null;
    mediaHandoffRef.current.stop();
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      delete audio.dataset.trackId;
      audio.load();
    }
    sleepTimerRef.current = null;
    setSleepTimer(null);
    setHasPlaybackSession(false);
    setIsPlaying(false);
    setIsBuffering(false);
    setAudioReady(false);
    setError('');
    currentTimeRef.current = 0;
    setCurrentTime(0);
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try { navigator.mediaSession.playbackState = 'none'; } catch {                }
    }
  }, []);

  const togglePlayback = useCallback(() => {
    const external = mediaHandoffRef.current.current();
    if (external) { external.toggle?.(); return; }
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused && !sourceRequestRef.current) playTrack(currentIdRef.current, true);
    else pausePlayback();
  }, [playTrack, pausePlayback]);

  const nextId = useCallback((manual = true) => {
    const ids = queueRef.current.filter((id) => trackById[id] || remoteTracksRef.current[id]);
    if (!ids.length) return '';
    const current = currentIdRef.current;
    const currentIndex = ids.indexOf(current);
    if (shuffleRef.current && ids.length > 1) {
      const choices = ids.filter((id) => id !== current && id !== lastShuffleId.current);
      const fallback = ids.filter((id) => id !== current);
      const pool = choices.length ? choices : fallback;
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      lastShuffleId.current = current;
      return chosen || '';
    }
    if (currentIndex < 0) return ids[0];
    if (currentIndex < ids.length - 1) return ids[currentIndex + 1];
    if (repeatRef.current === 'all') return ids[0];
    return '';
  }, []);

  // Siapkan sumber lagu berikutnya di latar belakang (tanpa memutar). Saat
  // pengguna menekan Next atau lagu selesai, audio sudah siap → tanpa jeda.
  const warmNext = useCallback((upcomingId) => {
    const item = upcomingId ? (remoteTracksRef.current[upcomingId] || trackById[upcomingId]) : null;
    if (!item) return;
    prewarmAudioSource(item, {
      getSource: (track) => (track.isRemote || validRemote(track))
        ? resolveAudioApi({ v: track.videoId, title: track.title || '', artist: track.artist || '' }).catch(() => null)
        : null,
    });
  }, []);

  const next = useCallback(() => {
    const id = nextId(true);
    if (!id) return false;
    // Sudah disiapkan lebih awal? Tetap pakai jalur cache di changeTrack.
    // Lagu berikutnya dimuat belakangan supaya tidak berebut dengan lagu yang
    // sedang dibuka sekarang (permintaan ganda memperlambat keduanya).
    const upcoming = nextId(false);
    setTimeout(() => warmNext(upcoming), 8000);
    return playTrack(id, true);
  }, [nextId, playTrack, warmNext]);

  const previous = useCallback(() => {
    const audio = audioRef.current;
    const external = mediaHandoffRef.current.current();
    if (Number(external?.snapshot?.()?.time ?? audio?.currentTime) > 3) { seek(0); return true; }
    const ids = queueRef.current.filter((id) => trackById[id] || remoteTracksRef.current[id]);
    const index = ids.indexOf(currentIdRef.current);
    if (index > 0) return playTrack(ids[index - 1], true);
    if (index === 0 && repeatRef.current === 'all' && ids.length > 1) return playTrack(ids[ids.length - 1], true);
    if (audio) seek(0);
    return false;
  }, [playTrack, seek]);

  const addToQueue = useCallback((value, playImmediatelyAfter = false) => {
    let item = typeof value === 'object' ? value : resolveTrack(value);
    if (!item) return false;
    if (validRemote(item)) {
      registerTracks(item);
      item = { ...remoteTracksRef.current[item.id], ...item, isRemote: true };
    }
    const id = item.id;
    setQueueIds((current) => {
      const without = current.filter((entry) => entry !== id);
      if (playImmediatelyAfter) {
        const index = Math.max(-1, without.indexOf(currentIdRef.current));
        without.splice(index + 1, 0, id);
        return without;
      }
      return [...without, id];
    });
    return true;
  }, [registerTracks, resolveTrack, setQueueIds]);

  const removeFromQueue = useCallback((index) => {
    const current = queueRef.current;
    if (!Number.isInteger(index) || index < 0 || index >= current.length) return false;
    const removingCurrent = current[index] === currentIdRef.current;
    const nextQueue = current.filter((_, i) => i !== index);
    if (!nextQueue.length) {
      setQueueIds(currentIdRef.current ? [currentIdRef.current] : []);
      if (removingCurrent) { audioRef.current?.pause(); setIsPlaying(false); }
      return true;
    }
    setQueueIds(nextQueue);
    if (removingCurrent) {
      const replacement = nextQueue[Math.min(index, nextQueue.length - 1)];
      playTrack(replacement, isPlaying);
    }
    return true;
  }, [isPlaying, playTrack, setQueueIds]);

  const clearQueue = useCallback(() => {
    const id = currentIdRef.current;
    setQueueIds(id ? [id] : []);
  }, [setQueueIds]);

  const moveQueueItem = useCallback((from, to) => {
    const nextQueue = [...queueRef.current];
    if (from < 0 || from >= nextQueue.length || to < 0 || to >= nextQueue.length || from === to) return false;
    const [item] = nextQueue.splice(from, 1);
    nextQueue.splice(to, 0, item);
    setQueueIds(nextQueue);
    return true;
  }, [setQueueIds]);

  const setPlaybackRate = useCallback((value) => {
    const rate = Math.max(0.5, Math.min(2, Number(value) || DEFAULT_SPEED));
    speedRef.current = rate;
    setPlaybackRateState(rate);
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [setPlaybackRateState]);

  const cyclePlaybackRate = useCallback(() => {
    const index = SPEED_STEPS.findIndex((step) => Math.abs(step - Number(speedRef.current)) < 0.01);
    setPlaybackRate(SPEED_STEPS[(index + 1) % SPEED_STEPS.length]);
  }, [setPlaybackRate]);

  const cycleRepeat = useCallback(() => {
    const values = ['off', 'all', 'one'];
    const nextValue = values[(values.indexOf(repeatRef.current) + 1) % values.length];
    repeatRef.current = nextValue;
    setRepeatMode(nextValue);
    return nextValue;
  }, [setRepeatMode]);

  const startSleepTimer = useCallback((minutes) => {
    if (minutes === 'end') {
      sleepTimerRef.current = { mode: 'end', endAt: 0 };
      setSleepTimer({ mode: 'end', endAt: 0 });
      return;
    }
    const n = Number(minutes);
    if (!Number.isFinite(n) || n <= 0) {
      sleepTimerRef.current = null;
      setSleepTimer(null);
      return;
    }
    const timer = { mode: 'timer', minutes: n, endAt: Date.now() + n * 60_000 };
    sleepTimerRef.current = timer;
    setSleepTimer(timer);
  }, []);

  const clearSleepTimer = useCallback(() => {
    sleepTimerRef.current = null;
    setSleepTimer(null);
  }, []);

  useEffect(() => {
    const initial = remoteTracksRef.current[currentIdRef.current] || trackById[currentIdRef.current] || trackById.worst;
    const audio = new Audio();
    audioTrackRef.current = initial;
    audio.preload = dataSaver ? 'none' : 'metadata';
    audio.setAttribute('playsinline', '');
    audio.crossOrigin = 'anonymous';
    audio.dataset.rikimusicfyPlayer = 'audio';
    audio.dataset.trackId = initial.id;
    // Elemen audio harus ada di DOM agar kebijakan autoplay mobile konsisten.
    audio.style.display = 'none';
    document.body.appendChild(audio);
    audio.volume = volumeRef.current;
    audio.playbackRate = Number(speedRef.current) || DEFAULT_SPEED;
    if (typeof initial.audio === 'string' && initial.audio) audio.src = initial.audio;
    audioRef.current = audio;

    const onTimeUpdate = () => {
      if (audioTrackRef.current?.id !== currentIdRef.current || pendingSeekRef.current?.version === commandVersion.current) return;
      currentTimeRef.current = audio.currentTime;
      setCurrentTime(audio.currentTime);
      const now = Date.now();
      if (now - lastResumeSave.current >= 4000) {
        lastResumeSave.current = now;
        const value = { id: currentIdRef.current, time: Math.max(0, audio.currentTime || 0) };
        resumeRef.current = value;
        setResume(value);
      }
    };
    const onMetadata = () => {
      if (audioTrackRef.current?.id !== currentIdRef.current) return;
      const actual = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : lyricDuration(audioTrackRef.current?.duration) || 0;
      setDuration(actual);
      setAudioReady(true);
      const pending = pendingSeekRef.current;
      const saved = pending?.version === commandVersion.current ? pending : resumeRef.current;
      pendingSeekRef.current = null;
      if (saved && saved.id === currentIdRef.current && Number(saved.time) > 0) {
        try {
          audio.currentTime = Math.min(Number(saved.time), Math.max(0, actual - 0.25));
          currentTimeRef.current = audio.currentTime;
          setCurrentTime(audio.currentTime);
        } catch {                                                                 }
      }
    };
    const onPlay = () => {
      if (mediaHandoffRef.current.current()) { audio.pause(); return; }
      setIsPlaying(true); setIsBuffering(audio.readyState < 3);
    };
    const onPause = () => { setIsPlaying(false); if (!sourceRequestRef.current) setIsBuffering(false); };
    const onWaiting = () => { if (!audio.paused) setIsBuffering(true); };
    const onReady = () => { if (!sourceRequestRef.current && sourceAttemptRef.current?.version === commandVersion.current) { setIsBuffering(false);if (!audio.paused) setError(''); } };
    const onEnded = () => {
      const sleep = sleepTimerRef.current;
      if (sleep?.mode === 'end') {
        sleepTimerRef.current = null;
        setSleepTimer(null);
        setIsPlaying(false);
        return;
      }
      if (repeatRef.current === 'one') {
        audio.currentTime = 0;
        audio.play().catch(() => setIsPlaying(false));
        return;
      }
      if (!autoNextRef.current) { setIsPlaying(false); return; }
      const ids = queueRef.current.filter((id) => trackById[id] || remoteTracksRef.current[id]);
      const current = ids.indexOf(currentIdRef.current);
      let id = '';
      if (shuffleRef.current && ids.length > 1) {
        const choices = ids.filter((candidate) => candidate !== currentIdRef.current && candidate !== lastShuffleId.current);
        const pool = choices.length ? choices : ids.filter((candidate) => candidate !== currentIdRef.current);
        id = pool[Math.floor(Math.random() * pool.length)] || '';
        lastShuffleId.current = currentIdRef.current;
      } else if (current >= 0 && current < ids.length - 1) id = ids[current + 1];
      else if (current >= 0 && repeatRef.current === 'all' && ids.length) id = ids[0];
      if (id) commandRef.current.playTrack?.(id, true);
      else setIsPlaying(false);
    };
    const onError = () => {
      const attempt = sourceAttemptRef.current;
      if (!audio.error || !attempt || attempt.version !== commandVersion.current || attempt.id !== currentIdRef.current) return;
      commandRef.current.recoverPlayback?.(audioTrackRef.current, attempt.version, audio.error);
    };
    // Saat lagu hampir habis, siapkan sumber lagu berikutnya lebih awal.
    let warmedFor = '';
    const onPrefetchTick = () => {
      const total = Number(audio.duration) || 0;
      if (!total || !Number.isFinite(total)) return;
      if (total - Number(audio.currentTime) > 25) return;
      const ids = queueRef.current;
      const index = ids.indexOf(currentIdRef.current);
      const upcoming = index >= 0 && index < ids.length - 1 ? ids[index + 1] : '';
      if (!upcoming || warmedFor === upcoming) return;
      warmedFor = upcoming;
      const item = remoteTracksRef.current[upcoming] || trackById[upcoming];
      if (!item) return;
      prewarmAudioSource(item, {
        getSource: (track) => (track.isRemote || validRemote(track))
          ? resolveAudioApi({ v: track.videoId, title: track.title || '', artist: track.artist || '' }).catch(() => null)
          : null,
      });
    };
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('timeupdate', onPrefetchTick);
    audio.addEventListener('loadedmetadata', onMetadata);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('seeking', onWaiting);
    audio.addEventListener('playing', onReady);
    audio.addEventListener('canplay', onReady);
    audio.addEventListener('seeked', onReady);
    // Expose the created element immediately, not only after loadedmetadata.
    setAudioElement(audio);
    return () => {
      commandVersion.current += 1;
      sourceRequestRef.current?.abort();
      mediaHandoffRef.current.stop();
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('timeupdate', onPrefetchTick);
      audio.removeEventListener('loadedmetadata', onMetadata);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('seeking', onWaiting);
      audio.removeEventListener('playing', onReady);
      audio.removeEventListener('canplay', onReady);
      audio.removeEventListener('seeked', onReady);
      audio.removeAttribute('src');
      audio.load();
      audioRef.current = null;
      audio.remove();
    };
    // Create one audio element; state changes are read through refs below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Siapkan object URL semua lagu unduhan supaya pemutaran offline sinkron.
  useEffect(() => {
    let cancelled = false;
    initOffline().then(async (downloaded) => {
      // Do not open thousands of IndexedDB transactions for online-only songs.
      // Warm downloaded tracks in small batches, and stop when the queue changes.
      const ids = Array.from(new Set([currentIdRef.current, ...queueIds])).filter(id => downloaded.has(id));
      for (let i = 0; i < ids.length && !cancelled; i += 4) {
        await Promise.all(ids.slice(i, i + 4).map((id) => getOfflineUrl(id)));
      }
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueIds]);

  // Kembali online: segarkan sumber lagu yang tadi gagal karena jaringan.
  useEffect(() => {
    const onOnline = () => {
      const item = trackById[currentIdRef.current] || remoteTracksRef.current[currentIdRef.current];
      if (item?.isRemote) offlineFallbackTried.current.delete(item.id);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  useEffect(() => { if (audioRef.current) audioRef.current.preload = dataSaver ? 'none' : 'metadata'; }, [dataSaver]);
  useEffect(() => { if (audioRef.current) audioRef.current.volume = volume; }, [volume]);
  useEffect(() => { if (audioRef.current) audioRef.current.playbackRate = playbackRate; }, [playbackRate]);
  useEffect(() => {
    commandRef.current = { playTrack, pausePlayback, dismissPlayer, changeTrack, recoverPlayback, next, previous, seek, seekBy };
  }, [playTrack, pausePlayback, dismissPlayer, changeTrack, recoverPlayback, next, previous, seek, seekBy]);
  useEffect(() => {
    if (!sleepTimer || sleepTimer.mode !== 'timer') return undefined;
    const id = window.setInterval(() => {
      const active = sleepTimerRef.current;
      if (!active || active.mode !== 'timer') return;
      if (Date.now() >= active.endAt) {
        mediaHandoffRef.current.current()?.pause?.();
        audioRef.current?.pause();
        sleepTimerRef.current = null;
        setSleepTimer(null);
      } else {
        setSleepTimer({ ...active, remaining: Math.ceil((active.endAt - Date.now()) / 1000) });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimer?.mode, sleepTimer?.endAt]);
  useEffect(() => {
    setQueueIds((current) => {
      const valid = (Array.isArray(current) ? current : []).filter((id, index, all) => (trackById[id] || remoteTracksRef.current[id] || protectedIdsRef.current.has(id)) && all.indexOf(id) === index);
      if (!valid.length) return DEFAULT_QUEUE;
      if (!valid.includes(currentIdRef.current)) valid.unshift(currentIdRef.current);
      return valid;
    });
    // Sanitize persisted settings written by older builds or edited manually.
    if (!['off', 'all', 'one'].includes(repeatMode)) setRepeatMode('off');
    if (!Number.isFinite(Number(playbackRate)) || Number(playbackRate) < 0.5 || Number(playbackRate) > 2) setPlaybackRateState(DEFAULT_SPEED);
  // Run once when the player mounts; state setters are stable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const queue = useMemo(() => queueIds.map((id) => remoteTracks[id] || trackById[id]).filter(Boolean), [queueIds, remoteTracks]);
  const baseTrack = remoteTracks[currentId] || trackById[currentId] || trackById.worst;
  // Preserve a real square album cover. Only YouTube video thumbnails need
  // upgrading to maxres; replacing album art loses its colors and framing.
  const track = useMemo(() => {
    const id = baseTrack?.videoId;
    if (!id) return baseTrack;
    const supplied = baseTrack.artwork || baseTrack.thumbnail;
    if (supplied && !supplied.includes('i.ytimg.com/vi/') && supplied !== '/assets/music-cover.svg') {
      const image = artworkUrl(supplied);
      return baseTrack.artwork === image ? baseTrack : { ...baseTrack, artwork: image };
    }
    const full = coverFor(id);
    return baseTrack.artwork === full ? baseTrack : { ...baseTrack, artwork: full };
  }, [baseTrack]);
  // Slider progres/volume bisa dipakai dengan keyboard (fokus + panah).
  useEffect(() => {
    const onKeyDown = (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || target.type !== 'range') return;
      const step = Number(target.step) || 1;
      const min = Number(target.min) || 0;
      const max = Number(target.max) || 1;
      const current = Number(target.value);
      const jump = Math.max(step, (max - min) / 20);
      let next = null;
      if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = current + jump;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = current - jump;
      else if (event.key === 'PageUp') next = current + (max - min) / 10;
      else if (event.key === 'PageDown') next = current - (max - min) / 10;
      else if (event.key === 'Home') next = min;
      else if (event.key === 'End') next = max;
      if (next === null) return;
      event.preventDefault();
      event.stopPropagation();
      target.value = String(Math.min(max, Math.max(min, next)));
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // Media Session API → kontrol di lock screen / notifikasi (Android, iOS 16+).
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    const cover = track?.artwork || '/assets/music-cover.svg';
    // Declare dimensions only when they describe the actual file. A video
    // thumbnail must never be advertised as a square album image.
    const artwork = [{ src: cover, ...(cover.startsWith('/assets/albums/') ? { sizes: '800x800', type: 'image/jpeg' } : {}) }];
    let active = true;
    const setMetadata = images => {
      if (!active) return;
      try { session.metadata = new window.MediaMetadata({ title: track?.title || 'Zutify', artist: track?.artist || '', album: track?.album || 'Zutify', artwork: images }); }
      catch {                                                                    }
    };
    setMetadata(artwork);
    mediaArtwork(cover).then(setMetadata).catch(() => {});
    const handlers = {
      play: () => { const external = mediaHandoffRef.current.current(); if (external) { external.play?.(); return; } commandRef.current.playTrack?.(currentIdRef.current, true); },
      pause: () => commandRef.current.pausePlayback?.(),
      nexttrack: () => commandRef.current.next?.(),
      previoustrack: () => commandRef.current.previous?.(),
      stop: () => commandRef.current.dismissPlayer?.(),
      seekbackward: (event) => commandRef.current.seekBy?.(-(event?.seekOffset || 10)),
      seekforward: (event) => commandRef.current.seekBy?.(event?.seekOffset || 10),
      seekto: (event) => { if (Number.isFinite(event?.seekTime)) commandRef.current.seek?.(event.seekTime); },
    };
    Object.entries(handlers).forEach(([action, handler]) => { try { session.setActionHandler(action, handler); } catch {                           } });
    return () => { active = false;Object.keys(handlers).forEach((action) => { try { session.setActionHandler(action, null); } catch {            } }); };
  }, [track?.id, track?.title, track?.artist, track?.album, track?.artwork]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try { navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused'; } catch {                               }
  }, [isPlaying]);

  // Posisi untuk progress bar lock screen (diperbarui hemat, bukan tiap frame).
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !('setPositionState' in navigator.mediaSession)) return;
    if (mediaHandoffRef.current.current()) return;
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: audio.duration,
        position: Math.min(audio.currentTime, audio.duration),
        playbackRate: Math.min(2, Math.max(0.5, Number(playbackRate) || 1)),
      });
    } catch {                          }
  }, [currentTime, isPlaying, playbackRate]);

  const handleExternalEnded = useCallback(() => {
    const external = mediaHandoffRef.current.current();
    if (!external) return;
    if (sleepTimerRef.current?.mode === 'end') {
      sleepTimerRef.current = null; setSleepTimer(null); external.pause?.(); return;
    }
    if (repeatRef.current === 'one') { external.seek?.(0); external.play?.(); return; }
    if (!autoNextRef.current || !commandRef.current.next?.()) external.pause?.();
  }, []);

  const isShuffle = Boolean(shuffle);
  const cycleShuffle = useCallback(() => setShuffle((value) => !value), [setShuffle]);
  const clearError = useCallback(() => setError(''), []);
  const player = useMemo(() => ({
    track, currentId, hasPlaybackSession, isPlaying, isBuffering, volume, error,
    queue, queueIds, shuffle: isShuffle, repeatMode, autoNext, playbackRate, sleepTimer,
    audioReady, audioElement, getAudioTrack,
    playTrack, playRemoteTrack, playQueue, togglePlayback, next, previous, setVolume, clearError,
    seekBy, setQueue, addToQueue, playNext: (item) => addToQueue(item, true), removeFromQueue, clearQueue, moveQueueItem,
    toggleShuffle: cycleShuffle, cycleRepeat, setAutoNext, setPlaybackRate, cyclePlaybackRate,
    startSleepTimer, clearSleepTimer, resolveTrack, beginExternalPlayback, handleExternalEnded, dismissPlayer,
  }), [track, currentId, hasPlaybackSession, isPlaying, isBuffering, volume, error, queue, queueIds, isShuffle, repeatMode, autoNext, playbackRate, sleepTimer, audioReady, audioElement, getAudioTrack, playTrack, playRemoteTrack, playQueue, togglePlayback, next, previous, setVolume, clearError, seekBy, setQueue, addToQueue, removeFromQueue, clearQueue, moveQueueItem, cycleShuffle, cycleRepeat, setAutoNext, setPlaybackRate, cyclePlaybackRate, startSleepTimer, clearSleepTimer, resolveTrack, beginExternalPlayback, handleExternalEnded, dismissPlayer]);
  const position = useMemo(() => ({ currentTime, duration, seek, formatTime }), [currentTime, duration, seek]);

  return <PlayerContext.Provider value={player}><PlayerPositionContext.Provider value={position}>{children}</PlayerPositionContext.Provider></PlayerContext.Provider>;
}

export function usePlayer() {
  const context = useContext(PlayerContext);
  if (!context) throw new Error('usePlayer must be used within PlayerProvider');
  return context;
}

export function usePlayerPosition() {
  const context = useContext(PlayerPositionContext);
  if (!context) throw new Error('usePlayerPosition must be used within PlayerProvider');
  return context;
}
