import { useCallback, useEffect, useState } from 'react';
import { getApi } from '../lib/api.js';
import { lyricDuration } from '../lib/lyricTiming.js';
const cache = new Map();
const validId = value => /^[A-Za-z0-9_-]{11}$/.test(value || '');
function validSource(value) {
  try {
    const url = new URL(value, location.origin);
    return !url.username && !url.password && !url.hash && (url.protocol === 'https:' || (url.origin === location.origin && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)));
  } catch { return false; }
}

// Metadata is not proof of a playable video. Only a verified native source may
// become available; loading, unavailable and retry are separate visible states.
export default function useMusicVideo(track, { enabled = true } = {}) {
  const title = String(track?.title || '').slice(0, 180), artist = String(track?.artist || '').slice(0, 160);
  const duration = lyricDuration(track?.duration);
  const key = `${track?.id || ''}|${title}|${artist}|${duration}`;
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [refresh, setRefresh] = useState({ key: '', attempt: 0 });
  const [state, setState] = useState({ key: '', video: null, status: 'loading' });
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update);window.removeEventListener('offline', update); };
  }, []);
  useEffect(() => {
    if (!enabled || !online || !title.trim() || !artist.trim()) return undefined;
    const force = refresh.key === key && refresh.attempt > 0;
    const hit = cache.get(key);
    if (!force && hit && hit.until > Date.now()) { setState({ key, ...hit.state });return undefined; }
    const controller = new AbortController();
    let alive = true, timedOut = false;
    const timer = window.setTimeout(() => { timedOut = true;controller.abort(); }, 40000);
    setState({ key, video: null, status: 'loading' });
    (async () => {
      let video = null, status = 'unavailable';
      try {
        const metadata = await getApi('music-video', { title, artist, ...(duration ? { duration: String(duration) } : {}) }, { signal: controller.signal });
        const candidate = metadata.result?.available && metadata.result?.video;
        if (validId(candidate?.videoId) && candidate?.embeddable === true) {
          const resolved = await getApi('video-source', { v: candidate.videoId, ...(force ? { force: '1' } : {}) }, { signal: controller.signal });
          const source = resolved.result;
          if (source?.available && source.videoId === candidate.videoId && /^video\/(mp4|webm)$/.test(source.mime || '') && validSource(source.url)) {
            video = { ...candidate, ...source, kind: 'youtube', title: candidate.title, revision: source.expiresAt };
            status = 'available';
          }
        }
      } catch { status = 'error'; }
      clearTimeout(timer);
      if (!alive || (controller.signal.aborted && !timedOut)) return;
      const next = { video, status };
      setState({ key, ...next });
      cache.set(key, { state: next, until: Date.now() + (video ? 5 * 60000 : 15000) });
      if (cache.size > 60) cache.delete(cache.keys().next().value);
    })();
    return () => { alive = false;clearTimeout(timer);controller.abort(); };
  }, [key, enabled, online, title, artist, duration, refresh]);
  const markUnavailable = useCallback(() => {
    const next = { video: null, status: 'error' };
    cache.set(key, { state: next, until: Date.now() + 15000 });
    setState({ key, ...next });
  }, [key]);
  const retry = useCallback(() => {
    cache.delete(key);
    setState({ key, video: null, status: 'loading' });
    setRefresh(current => ({ key, attempt: current.key === key ? current.attempt + 1 : 1 }));
  }, [key]);
  const status = !online ? 'offline' : !title.trim() || !artist.trim() ? 'unavailable' : state.key === key ? state.status : 'loading';
  return { video: enabled && online && state.key === key ? state.video : null, status, retry, markUnavailable };
}
