import { useEffect, useRef, useState } from 'react';
import { usePlayer } from '../components/PlayerContext.jsx';
import { addActivity, flushActivity, getActivity, getActivityError, onActivity } from '../lib/listening.js';
import { createListeningClock } from '../lib/listeningClock.js';

export function useActivity() {
  const [value, setValue] = useState(() => ({ data: getActivity(), error: getActivityError() }));
  useEffect(() => {
    const update = () => setValue({ data: getActivity(), error: getActivityError() });
    const unsubscribe = onActivity(update);
    // Catch an audio event between the first render and subscription.
    update();
    return unsubscribe;
  }, []);
  return value;
}

export function useListeningRecorder(privateSession) {
  const { track, audioElement, getAudioTrack } = usePlayer();
  const privateRef = useRef(privateSession), boundaryRef = useRef(null);
  privateRef.current = privateSession;

  useEffect(() => {
    const audio = audioElement;
    if (!audio) return undefined;
    const clock = createListeningClock(addActivity);
    const sample = () => clock.sample({
      // Selection can change while a source request is still pending. Record
      // the song actually loaded into this audio element, not the selected UI.
      track: getAudioTrack(), wall: performance.now() / 1000, media: audio.currentTime,
      rate: audio.playbackRate, duration: audio.duration, seeking: audio.seeking,
      // HAVE_CURRENT_DATA is enough when the real media clock advances.
      // The clock itself excludes stalled time and discontinuous seek jumps.
      eligible: !privateRef.current && !audio.paused && !audio.ended && !audio.seeking && audio.readyState >= 2 && !audio.muted && audio.volume > 0,
    });
    const boundary = () => { sample();flushActivity(); };
    boundaryRef.current = boundary;
    const events = ['timeupdate', 'seeking', 'seeked', 'play', 'playing', 'canplay', 'waiting', 'ratechange', 'volumechange'];
    events.forEach(name => audio.addEventListener(name, sample));
    const reset = () => { clock.reset();sample(); };
    const ended = () => { boundary();clock.reset(); };
    audio.addEventListener('emptied', reset);
    audio.addEventListener('ended', ended);
    audio.addEventListener('pause', boundary);
    audio.addEventListener('rikimusicfy:before-source-change', boundary);
    window.addEventListener('pagehide', boundary);
    document.addEventListener('visibilitychange', boundary);
    sample();
    // Fallback for browsers which throttle timeupdate; not the sole history trigger.
    const interval = window.setInterval(sample, 1000);
    return () => {
      window.clearInterval(interval);boundaryRef.current = null;
      events.forEach(name => audio.removeEventListener(name, sample));
      audio.removeEventListener('emptied', reset);
      audio.removeEventListener('ended', ended);
      audio.removeEventListener('pause', boundary);
      audio.removeEventListener('rikimusicfy:before-source-change', boundary);
      window.removeEventListener('pagehide', boundary);
      document.removeEventListener('visibilitychange', boundary);
      boundary();
    };
  }, [audioElement, getAudioTrack]);

  // Flush privacy/selection boundaries without treating taps as a heard play.
  useEffect(() => { boundaryRef.current?.(); }, [privateSession, track?.id]);
}
