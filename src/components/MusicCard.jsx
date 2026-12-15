import { useRef } from 'react';
import { tintFromLoadedImage } from '../lib/palette.js';
import { artworkUrl } from '../lib/cover.js';
import ArtworkImage from './ArtworkImage.jsx';
import { Heart, Play } from 'lucide-react';
import SongActionsMenu from './SongActionsMenu.jsx';
import { usePlayer } from './PlayerContext.jsx';

// Kartu musik bergaya "Now Playing" (kaca putih–biru):
// sampul membulat + chip kecil di atasnya, judul tebal navy, artis abu-biru,
// tombol bulat kaca untuk suka/opsi, dan tombol putar navy.
export default function MusicCard({
  track,
  badge = '',
  subtitle = '',
  actions = null,
  showPlay = true,
  queueTracks,
  className = '',
  onToggleLike,
  liked = false,
  showActions = false,
  onPlay,
}) {
  const { playTrack, currentId, isPlaying } = usePlayer();
  const cardRef = useRef(null);
  // Ketuk kartu (termasuk di ponsel) = putar lagu. Tombol di dalam kartu tetap
  // menjalankan aksinya sendiri, jadi klik dari tombol tidak dihentikan di sini.
  const play = () => {
    if (onPlay) { onPlay(track); return; }
    playTrack(track, true, queueTracks);
  };
  const onCardClick = (event) => {
    if (event.target.closest('button, a, input')) return;
    play();
  };
  if (!track) return null;
  const active = currentId === track.id && isPlaying;
  const artwork = artworkUrl(track.artwork || track.thumbnail || '/assets/music-cover.svg');
  const sub = subtitle || [track.artist, track.album].filter(Boolean).join(' · ');
  return (
    <article ref={cardRef}
      className={`music-card ${active ? 'is-playing' : ''} ${className}`}
      onClick={onCardClick}
      onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); play(); } }}
      role="button"
      tabIndex={0}
      aria-label={`Putar ${track.title}`}
    >
      <div className="music-card__cover">
        <ArtworkImage className="music-card__art" src={artwork} alt="" loading="lazy" onLoad={(event) => cardRef.current?.style.setProperty('--card-tint', tintFromLoadedImage(event.currentTarget).tint)} />
        {badge && <span className="music-card__chip"><i aria-hidden="true">▮▮</i>{badge}</span>}
      </div>
      <div className="music-card__body">
        <strong className="music-card__title" title={track.title}>{track.title}</strong>
        <small className="music-card__sub" title={sub}>{sub}</small>
        {actions && <div className="music-card__actions">{actions}</div>}
      </div>
      <div className="music-card__aside">
        {onToggleLike && (
          <button type="button" className={`music-card__icon ${liked ? 'is-liked' : ''}`} onClick={() => onToggleLike(track.id, track)} aria-label={liked ? `Hapus ${track.title} dari disukai` : `Sukai ${track.title}`} aria-pressed={liked}>
            <Heart size={16} strokeWidth={2} fill={liked ? 'currentColor' : 'none'} />
          </button>
        )}
        {showActions && <SongActionsMenu track={track} triggerClassName="music-card__icon" label={`Opsi lain untuk ${track.title}`} />}
        {showPlay && (
          <button className="music-card__play" type="button" onClick={play} aria-label={`Putar ${track.title}`}>
            <Play size={15} fill="currentColor" strokeWidth={0} />
          </button>
        )}
      </div>
    </article>
  );
}
