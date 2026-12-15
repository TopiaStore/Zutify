import { trackById } from '../data/music.js';

export default function PlaylistMosaic({ covers }) {
  return <span className="playlist-mosaic" aria-hidden="true">{covers.map((id, index) => <img key={`${id}-${index}`} src={trackById[id].artwork} alt="" loading="lazy" onError={(event) => { event.currentTarget.src = '/assets/music-cover.svg'; }} />)}</span>;
}
