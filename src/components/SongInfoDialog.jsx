import { Disc3, Film } from 'lucide-react';
import FeatureDialog from './FeatureDialog.jsx';
import ArtworkImage from './ArtworkImage.jsx';
import { formatTime } from './PlayerContext.jsx';

                                                                                 
export default function SongInfoDialog({ track, onClose, onVideo, onCard }) {
  return <FeatureDialog title="Info Lagu" onClose={onClose} className="song-actions">
    <div className="song-actions__track"><ArtworkImage src={track.artwork || track.thumbnail} alt="" /><span><strong>{track.title}</strong><small>{track.artist}</small></span></div>
    <dl className="song-info">
      <div><dt>Judul</dt><dd>{track.title}</dd></div>
      <div><dt>Artis</dt><dd>{track.artist}</dd></div>
      <div><dt>Album</dt><dd>{track.album || 'Tidak disediakan sumber'}</dd></div>
      <div><dt>Genre</dt><dd>{track.genre || 'Tidak disediakan sumber'}</dd></div>
      <div><dt>Durasi</dt><dd>{typeof track.duration === 'number' ? formatTime(track.duration) : track.duration || 'Diketahui saat diputar'}</dd></div>
      <div><dt>Sumber suara</dt><dd>Audio lagu · video pribadi selalu tanpa suara</dd></div>
    </dl>
    <button className="feature-primary" type="button" onClick={() => onVideo(track)}><Film size={19} />Kelola video pribadi</button>
    {onCard && <button className="feature-secondary" type="button" onClick={() => onCard(track)}><Disc3 size={19} />Bagikan Card Lagu / Lirik</button>}
  </FeatureDialog>;
}
