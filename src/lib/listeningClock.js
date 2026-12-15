// Count wall-clock seconds actually advanced by the persistent audio clock.
// Samples also run at pause/mute/private/seek boundaries, not just on a timer.
// No seeking time, waiting time or playback-rate multiplier becomes listening.
export function createListeningClock(emit) {
  let previous = null;
  let session = { id: '', heard: 0, started: false, counted: false };
  function sample(next) {
    const before = previous;
    previous = next;
    const id = next.track?.id;
    if (session.id !== id) session = { id: id || '', heard: 0, started: false, counted: false };
    if (!id || !before?.eligible || before.track?.id !== id || next.seeking) return;
    const wall = next.wall - before.wall;
    const media = next.media - before.media;
    const rate = Number.isFinite(before.rate) && before.rate > 0 ? before.rate : 1;
    if (!Number.isFinite(wall) || !Number.isFinite(media) || wall <= 0 || media <= 0 || media > wall * rate + .5) return;
    let seconds = Math.min(wall, media / rate);
    const threshold = Math.min(30, Number.isFinite(next.duration) && next.duration > 0 ? next.duration * .5 : 30);
    // recordActivity bounds a single write at30s. Split background samples to
    // preserve actual elapsed listening rather than silently truncating them.
    while (seconds > .00001) {
      const part = Math.min(30, seconds);
      session.heard += part;
      const start = !session.started;
      const counted = !session.counted && session.heard >= threshold;
      session.started = true;
      if (counted) session.counted = true;
      emit({ track: next.track, seconds: part, start, counted });
      seconds -= part;
    }
  }
  return {
    sample,
    reset() { previous = null;session = { id: '', heard: 0, started: false, counted: false }; },
  };
}
