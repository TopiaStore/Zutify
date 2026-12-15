import { useRef } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import { usePlayer, usePlayerPosition } from './PlayerContext.jsx';
import ArtworkImage from './ArtworkImage.jsx';

export default function MiniPlayer({ onOpen }) {
  const { track, isPlaying, isBuffering, togglePlayback, next, previous } = usePlayer();
  const { currentTime, duration } = usePlayerPosition();
  const pointerStart = useRef(null);
  const percentage = duration > 0 ? Math.min(100, currentTime / duration * 100) : 0;

  function startGesture(event) {
    if (event.pointerType !== 'touch') return;
    pointerStart.current = { x: event.clientX, y: event.clientY };
  }

  function endGesture(event) {
    if (event.pointerType !== 'touch' || !pointerStart.current) return;
    const dx = event.clientX - pointerStart.current.x;
    const dy = event.clientY - pointerStart.current.y;
    pointerStart.current = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      event.preventDefault();
      if (dx < 0) next(); else previous();
    } else if (dy < -45) {
      event.preventDefault();
      onOpen();
    }
  }

  return (
    <div className="mini-player" aria-label="Mini music player" onPointerDown={startGesture} onPointerUp={endGesture} onPointerCancel={() => { pointerStart.current = null; }}>
      <button className="mini-player__details" type="button" onClick={onOpen} aria-label={`Open player for ${track.title}`}>
        <ArtworkImage src={track.artwork || track.thumbnail} alt="" />
        <span className="mini-player__copy"><strong>{track.title}</strong><span>{track.artist}</span></span>
      </button>
      <button className="mini-player__play" type="button" onClick={togglePlayback} aria-busy={isBuffering} aria-label={isBuffering ? 'Memuat musik' : isPlaying ? 'Pause music' : 'Play music'}>{isBuffering ? <Loader2 size={18} className="is-spinning" /> : isPlaying ? <Pause size={19} fill="currentColor" strokeWidth={1.5} /> : <Play size={19} fill="currentColor" strokeWidth={1.5} />}</button>
      <span className="mini-player__progress" aria-hidden="true"><span style={{ width: `${percentage}%` }} /></span>
    </div>
  );
}
