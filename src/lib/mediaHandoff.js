// One audible owner at a time. The persistent audio element is never replaced.
// A lease belongs to one track; a late close/error from an old video cannot
// seek or resume the next track. Kept DOM/React-independent for regression tests.
export function createMediaHandoff({ getAudio, getTrackId, onPosition = () => {}, onResumeError = () => {} }) {
  let active = null;
  const stop = () => {
    const previous = active;
    active = null;
    if (previous) previous.controller.stop?.();
  };
  return {
    current: () => active?.controller || null,
    stop,
    acquire(controller) {
      stop();
      const audio = getAudio();
      const lease = { controller, trackId: getTrackId(), startTime: Number(audio?.currentTime) || 0, wasPlaying: Boolean(audio && !audio.paused) };
      active = lease;
      audio?.pause();
      return {
        trackId: lease.trackId,
        startTime: lease.startTime,
        wasPlaying: lease.wasPlaying,
        release(options = {}) {
          if (active !== lease) return false;
          const snapshot = controller.snapshot?.() || {};
          const position = Number.isFinite(options.time) ? options.time : Number.isFinite(snapshot.time) ? snapshot.time : lease.startTime;
          const resume = typeof options.resume === 'boolean' ? options.resume : typeof snapshot.playing === 'boolean' ? snapshot.playing : lease.wasPlaying;
          stop(); // Stop the iframe BEFORE the audio element can resume.
          const currentAudio = getAudio();
          if (getTrackId() !== lease.trackId || !currentAudio) return false;
          const max = Number.isFinite(currentAudio.duration) && currentAudio.duration > 0 ? currentAudio.duration : Infinity;
          try { currentAudio.currentTime = Math.max(0, Math.min(position, max)); onPosition(currentAudio.currentTime); } catch {                                 }
          if (resume) {
            try { Promise.resolve(currentAudio.play()).catch(onResumeError); } catch (error) { onResumeError(error); }
          } else currentAudio.pause();
          return true;
        },
      };
    },
  };
}
