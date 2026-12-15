import { artworkUrl } from '../lib/cover.js';
import SongActionsMenu from './SongActionsMenu.jsx';
import { usePlayer } from './PlayerContext.jsx';

export default function TrackRow({ track, index, showActions = true, size = 'normal', className = '', queueTracks }) {
  const { playTrack, currentId, isPlaying } = usePlayer();
  if (!track) return null;
  const active = currentId === track.id && isPlaying;
  return (
    <div data-track-id={track.id} className={`track-row track-row--${size} ${className} ${active ? 'track-row--playing' : ''}`}>
      {index != null && <span className="track-row__index">{index}</span>}
      <button className="track-row__main" type="button" onClick={() => playTrack(track, true, queueTracks)} aria-label={`Play ${track.title} by ${track.artist}`}>
        <img src={artworkUrl(track.artwork || '/assets/music-cover.svg')} alt="" loading="lazy" onError={(event) => { event.currentTarget.src = '/assets/music-cover.svg'; }} />
        <span className="track-row__text">
          <span className="track-row__title">{track.title}</span>
          <span className="track-row__artist">{track.artist}</span>
        </span>
        {active && <span className="equalizer" aria-label="Now playing"><i /><i /><i /></span>}
      </button>
      {showActions && <SongActionsMenu track={track} triggerClassName="icon-button track-row__more" label={`More options for ${track.title}`} />}
    </div>
  );
}
