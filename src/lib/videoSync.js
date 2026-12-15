const seconds = (value) => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
// A newly cued official player may stay -1/5 when paused before its first play.
const PLAYING = [1, 3], STOPPED = [-1, 0, 2, 5];

// A single elapsed-seconds timeline across Audio ↔ the official video player.
// URL ?start= is only a hint: the IFrame API must receive an explicit seek once
// ready. Until that seek is acknowledged, its provisional 0 is NOT a valid
// position to send back to audio (e.g. a quick Video → Audio switch).
export function createVideoSync({ time = 0, playing = true, now = Date.now } = {}) {
  let player = null, pendingSeek = seconds(time), appliedAt = -Infinity;
  let playbackIntent = Boolean(playing);
  const last = { time: pendingSeek, playing: Boolean(playing) };

  const targetTime = (value) => {
    let duration = 0;
    try { duration = Number(player?.getDuration?.()); } catch {                               }
    return duration > 0 && Number.isFinite(duration) ? Math.min(seconds(value), Math.max(0, duration - .05)) : seconds(value);
  };
  const read = () => {
    if (!player) return { ...last };
    let time, state;
    try { time = Number(player.getCurrentTime?.()); state = player.getPlayerState?.(); } catch { return { ...last }; }
    if (pendingSeek !== null) {
      pendingSeek = targetTime(pendingSeek); last.time = pendingSeek;
      // YouTube can echo the URL start while still unstarted, then briefly
      // report zero during media initialization. For a playing handoff, wait
      // for an actual playing/paused/ended clock, not that preliminary echo.
      const settled = last.playing ? [0, 1, 2].includes(state) : STOPPED.includes(state);
      if (settled && appliedAt !== -Infinity && Number.isFinite(time) && Math.abs(time - pendingSeek) <= 1.25) {
        pendingSeek = null;
        last.time = Math.max(0, time);
      }
    } else if (Number.isFinite(time) && [0, 1, 2].includes(state)) {
      // Buffering/unstarted/cued clocks are not authoritative. In particular,
      // a runtime error's reset to zero must not wipe the last good position.
      last.time = Math.max(0, time);
    }
    if (pendingSeek === null) {
      const actual = PLAYING.includes(state) ? true : STOPPED.includes(state) ? false : null;
      if (playbackIntent !== null && actual === playbackIntent) playbackIntent = null;
      if (playbackIntent === null && actual !== null) last.playing = actual;
    }
    return { ...last };
  };
  const applySeek = (force = false) => {
    if (player && pendingSeek !== null && (force || now() - appliedAt >= 600)) {
      pendingSeek = targetTime(pendingSeek); last.time = pendingSeek;
      appliedAt = now(); player.seekTo?.(pendingSeek, true);
    }
    return read();
  };
  const setPlaying = (value) => {
    playbackIntent = Boolean(value); last.playing = playbackIntent;
    if (player) {
      if (playbackIntent) player.playVideo?.(); else player.pauseVideo?.();
    }
  };
  return {
    ready(api) {
      player = api;
      const playing = last.playing;
      applySeek(true); // exact, fractional position; never duration-ratio mapping
      setPlaying(playing);
      return read();
    },
    seek(value) { pendingSeek = seconds(value); last.time = pendingSeek; appliedAt = -Infinity; return applySeek(true); },
    play() { setPlaying(true); },
    pause() { setPlaying(false); },
    toggle() { setPlaying(!read().playing); },
    snapshot: read,
    tick() { read(); return applySeek(); },
    synchronized() { read(); return Boolean(player && pendingSeek === null); },
  };
}
