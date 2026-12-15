import { useEffect, useRef, useState } from 'react';
import { Loader2, Play } from 'lucide-react';
// Native visual only. One persistent audio owns sound, time and Media Session.
export default function MusicVideoPlayer({ source, artwork, onUnavailable }) {
  const ref = useRef(null), [ready, setReady] = useState(false), [blocked, setBlocked] = useState(false), callbacks = useRef(onUnavailable);callbacks.current = onUnavailable;
  useEffect(() => {
    const video = ref.current, audio = document.querySelector('audio[data-rikimusicfy-player="audio"]');if (!video || !audio) return;
    let alive = true, failed = false, pending = false, gestureRequired = false;
    setReady(false);setBlocked(false);video.muted = true;video.volume = 0;
    const failure = () => { if (alive && !failed) { failed = true;callbacks.current?.(); } };
    const startup = window.setTimeout(() => { if (video.readyState < 2) failure(); }, 20000);
    const follow = () => {
      if (!alive || failed) return;video.muted = true;video.volume = 0;
      if (video.readyState < 1 || !Number.isFinite(video.duration)) return;
      const time = Math.max(0, Math.min(audio.currentTime || 0, Math.max(0, video.duration - .04)));
      if (Math.abs(video.currentTime - time) > .3) { try { video.currentTime = time; } catch {                     } }
      video.playbackRate = audio.playbackRate;
      const shouldPlay = !audio.paused && !audio.ended && !audio.seeking && audio.readyState >= 3 && audio.currentTime < video.duration - .04;
      if (!shouldPlay) video.pause();
      else if (video.paused && !pending && !gestureRequired) {
        pending = true;
        video.play()?.catch(error => {
          if (!alive || error?.name === 'AbortError') return;
          if (['NotAllowedError', 'SecurityError'].includes(error?.name)) { gestureRequired = true;setBlocked(true); }
          else failure();
        }).finally(() => { pending = false; });
      }
    };
    const loaded = () => { if (alive) { clearTimeout(startup);setReady(true);follow(); } };
    const enforceMute = () => { if (!video.muted || video.volume !== 0) { video.muted = true;video.volume = 0; } };
    const gesture = () => { gestureRequired = false;setBlocked(false);follow(); };
    video.addEventListener('loadedmetadata', follow);video.addEventListener('loadeddata', loaded);video.addEventListener('error', failure);video.addEventListener('volumechange', enforceMute);video.addEventListener('rikimusicfy:play-visual', gesture);
    const events = ['play', 'pause', 'seeking', 'seeked', 'ratechange', 'ended', 'timeupdate', 'waiting', 'playing'];events.forEach(e => audio.addEventListener(e, follow));const interval = window.setInterval(follow, 250);follow();
    return () => { alive = false;clearTimeout(startup);clearInterval(interval);events.forEach(e => audio.removeEventListener(e, follow));video.removeEventListener('loadedmetadata', follow);video.removeEventListener('loadeddata', loaded);video.removeEventListener('error', failure);video.removeEventListener('volumechange', enforceMute);video.removeEventListener('rikimusicfy:play-visual', gesture);video.pause(); };
  }, [source.url]);
  return <div className="music-video" data-visual-playback="muted" data-source={source.kind === 'youtube' ? 'youtube' : 'personal'}><video ref={ref} src={source.url} poster={artwork} muted playsInline preload="auto" controls={false} disablePictureInPicture disableRemotePlayback aria-label="Video visual tanpa suara; suara dari audio lagu" />{!ready && <span className="music-video__loading" role="status"><Loader2 size={15} className="is-spinning" />Menyiapkan visual…</span>}{blocked && <button className="visual-start" type="button" onClick={() => ref.current?.dispatchEvent(new Event('rikimusicfy:play-visual'))}><Play size={18} />Jalankan visual</button>}</div>;
}
