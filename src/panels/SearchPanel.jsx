import { useMemo, useState } from 'react';
import { Clock3, Trash2, X } from 'lucide-react';
import SectionShell from '../components/SectionShell.jsx';
import TrackRow from '../components/TrackRow.jsx';
import LiveDiscovery from '../components/LiveDiscovery.jsx';
import LiveChart from '../components/LiveChart.jsx';
import LiveConcerts from '../components/LiveConcerts.jsx';
import { usePlayer } from '../components/PlayerContext.jsx';
import { recommendedIds, trackById, tracks } from '../data/music.js';

const genres = [
  { name: 'Pop Indonesia', key: 'Pop Indonesia', style: 'pop' },
  { name: 'Indie Pop', key: 'Indie Pop', style: 'indie' },
  { name: 'Pop Rock', key: 'Pop Rock Indonesia', style: 'rock' },
  { name: 'Akustik', key: 'Akustik Pop', style: 'chill' },
];
const defaultTop = ['getup', 'lizzo', 'antihero', 'flowers', 'golden'];
const searchTypes = [{ id: 'songs', label: 'Musik' }, { id: 'playlists', label: 'Playlist' }, { id: 'artists', label: 'Artis' }];

export default function SearchPanel({ activeSection, query, onQueryChange, history, onHistoryPick, onHistoryRemove, onHistoryClear, onFocusSearch, onOpenPlayer, onOpenLyrics, onOpenCatalog, onOpenArtist, onNotify }) {
  const [type, setType] = useState('songs');
  const { playTrack } = usePlayer();
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return tracks.filter(track => !term || `${track.title} ${track.artist} ${track.genre}`.toLowerCase().includes(term));
  }, [query]);
  const searching = Boolean(query.trim());
  const topTracks = searching ? filtered.slice(0, 7) : defaultTop.map(id => trackById[id]);
  const recommendations = searching ? filtered.slice(0, 8) : recommendedIds.map(id => trackById[id]);
  const clear = () => { onQueryChange(''); onFocusSearch(); };

  return <SectionShell id="search" title="Pencarian" activeSection={activeSection}>
    <div className="page-intro"><span className="page-eyebrow">Temukan suara berikutnya</span><h1 className="page-title" tabIndex={-1}>Cari musik</h1><p>{searching ? `Hasil untuk “${query.trim()}”` : 'Lagu, artis, atau playlist. Mulai dari bilah pencarian di bawah.'}</p></div>

    {!searching && history.length > 0 && <section className="search-history" aria-label="Riwayat pencarian">
      <div className="search-history__heading"><h2><Clock3 size={17} />Pencarian terakhir</h2><button type="button" onClick={onHistoryClear} aria-label="Hapus semua riwayat pencarian"><Trash2 size={15} />Hapus</button></div>
      <div className="search-history__chips">{history.map(term => <span className="search-history__chip" key={term}><button type="button" onClick={() => onHistoryPick(term)}>{term}</button><button className="search-history__remove" type="button" onClick={() => onHistoryRemove(term)} aria-label={`Hapus ${term} dari riwayat`}><X size={14} /></button></span>)}</div>
    </section>}

    <div className="live-search-types" role="group" aria-label="Jenis hasil katalog live">{searchTypes.map(item => <button type="button" key={item.id} onClick={() => setType(item.id)} className={type === item.id ? 'is-active' : ''} aria-pressed={type === item.id}>{item.label}</button>)}</div>
    {activeSection === 'search' && <LiveDiscovery query={query} type={type} onOpenPlayer={onOpenPlayer} onOpenLyrics={onOpenLyrics} onOpenCatalog={onOpenCatalog} onOpenArtist={onOpenArtist} onNotify={onNotify} />}

    {!searching && <section className="search-section search-section--genres" aria-labelledby="genres-heading"><div className="section-header"><h2 id="genres-heading">Jelajahi genre</h2></div><div className="genre-grid">{genres.map(item => <button type="button" key={item.name} className={`genre-card genre-card--${item.style}`} onClick={() => onHistoryPick(item.key)}><span className="genre-card__mosaic" aria-hidden="true"><i /><i /><i /><i /></span><span>{item.name}</span></button>)}</div></section>}

    {(!searching || topTracks.length > 0) && <section className="search-section search-section--top" aria-labelledby="top-results-heading">
      <div className="section-header"><h2 id="top-results-heading">{searching ? 'Dari katalog pilihan' : 'Pilihan untukmu'}</h2></div>
      <div className="top-results-rail scroll-rail">{topTracks.map(track => <button type="button" className="top-result" key={track.id} onClick={() => playTrack(track.id, true, topTracks.map(item => item.id))} aria-label={`Putar ${track.title} oleh ${track.artist}`}><img src={track.artwork} alt="" loading="lazy" onError={event => { event.currentTarget.src = '/assets/music-cover.svg'; }} /><span className="top-result__title">{track.title}</span><span className="top-result__artist">{track.artist}</span></button>)}</div>
    </section>}

    {!searching && <section className="search-section search-section--recommended" aria-labelledby="recommended-heading"><div className="section-header"><h2 id="recommended-heading">Rekomendasi untukmu</h2></div><div className="recommended-list">{recommendations.map(track => <TrackRow key={track.id} track={track} queueTracks={recommendations} size="compact" />)}</div></section>}
    {searching && <button className="search-reset" type="button" onClick={clear}><X size={17} />Mulai pencarian baru</button>}
    {!searching && activeSection === 'search' && <div className="discovery-extras"><LiveChart /><LiveConcerts /></div>}
  </SectionShell>;
}
