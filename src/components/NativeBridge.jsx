// Menyambungkan pemutar web dengan aplikasi Android (APK):
//  - lirik lagu yang diputar dikirim ke aplikasi agar tampil di Dynamic Island,
//    notifikasi, layar kunci, dan overlay "lirik saat layar mati",
//  - tombol di notifikasi / Dynamic Island / headset diteruskan ke pemutar web
//    sehingga hanya ada satu pemutar (tidak ada audio ganda).
import { useCallback, useEffect, useRef } from 'react';
import { usePlayer, usePlayerPosition } from './PlayerContext.jsx';
import { cachedLyrics } from '../lib/fastCache.js';
import { getApi } from '../lib/api.js';
import { useFeatures } from '../hooks/useFeatures.jsx';
import {
  nativeBridgeAvailable, notifyNativeReady, onNativeAction, onNativeToast,
  pushNativeLyrics, pushNativeState, setNativeLyricsIsland,
} from '../lib/nativeApp.js';

export default function NativeBridge({ onNotify }) {
  const { track, isPlaying, isBuffering, togglePlayback, next, previous, seek } = usePlayer();
  const { currentTime, duration } = usePlayerPosition();
  const { preferences } = useFeatures();
  const sentKey = useRef('');
  // Bawaannya: lirik Dynamic Island aktif. Preferensi hanya menimpa bila
  // pengguna pernah mengubahnya (disimpan di perangkat).
  const islandEnabled = preferences.lyricsIsland !== false;
  // Posisi dipakai untuk baris aktif di layar mati; berubah tiap ~250 ms.
  // Dikirim dibatasi di efek bawah supaya hemat baterai.

  useEffect(() => {
    notifyNativeReady();
    if (!nativeBridgeAvailable()) return undefined;
    // "Lirik di Dynamic Island / notifikasi" bisa dimatikan di Tampilan.
    setNativeLyricsIsland(islandEnabled);
    return undefined;
  }, [islandEnabled]);

  // Lirik: pakai cache dulu (instan), kalau belum ada ambil sekali dari server.
  useEffect(() => {
    if (!islandEnabled) return undefined;
    const videoId = String(track?.videoId || '').trim();
    const key = videoId || `${track?.title || ''}:${track?.artist || ''}`;
    if (!key || key === ':' || key === sentKey.current) return undefined;
    let cancelled = false;
    const send = (data) => {
      if (cancelled || !data?.lines?.length) return;
      const ok = pushNativeLyrics({ track, lines: data.lines, type: data.type, duration: duration || track?.duration });
      if (ok) sentKey.current = key;
    };
    const remembered = videoId ? cachedLyrics(videoId) : null;
    if (remembered) { send(remembered); return undefined; }
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return undefined;
    (async () => {
      try {
        const data = await getApi('lyrics', {
          id: videoId,
          title: track?.title || '',
          artist: track?.artist || '',
          album: track?.album || '',
          duration: track?.duration || '',
        });
        const result = data.result || {};
        const lines = (result.lyrics?.lines || []).filter((line) => line && String(line.text || '').trim());
        if (!lines.length) return;
        send({ lines, type: result.lyrics?.type || 'plain' });
      } catch {                                                             }
    })();
    return () => { cancelled = true; };
  }, [track, duration, islandEnabled]);

  // Status + posisi: dipakai untuk menghitung baris aktif di layar mati.
  // Dibatasi ~2×/detik supaya hemat baterai walau posisi berubah tiap 250 ms.
  const lastStateAt = useRef(0);
  const lastSignature = useRef('');
  useEffect(() => {
    const signature = `${isPlaying}|${isBuffering}|${Math.round(duration)}`;
    const now = Date.now();
    if (signature === lastSignature.current && now - lastStateAt.current < 700) return;
    lastSignature.current = signature;
    lastStateAt.current = now;
    pushNativeState({ isPlaying, isBuffering, position: currentTime, duration });
  }, [isPlaying, isBuffering, currentTime, duration]);

  const handleAction = useCallback((action) => {
    if (action.startsWith('seek:')) { seek(Number(action.slice(5))); return; }
    if (action === 'play' || action === 'pause' || action === 'toggle' || action === 'play-pause') { togglePlayback(); return; }
    if (action === 'next') { next(); return; }
    if (action === 'previous') { previous(); }
  }, [next, previous, seek, togglePlayback]);

  useEffect(() => onNativeAction(handleAction), [handleAction]);
  useEffect(() => (onNotify ? onNativeToast(onNotify) : undefined), [onNotify]);

  return null;
}
