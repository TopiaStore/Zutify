import { useEffect, useState } from 'react';
import { Bookmark, BookmarkCheck, Download, FileText, FolderPlus, Heart, Import, ListMusic, Music2, Play } from 'lucide-react';
import PlaylistMosaic from '../components/PlaylistMosaic.jsx';
import SectionShell from '../components/SectionShell.jsx';
import TrackRow from '../components/TrackRow.jsx';
import { usePlayer } from '../components/PlayerContext.jsx';
import { artists, playlists, trackById } from '../data/music.js';
import useCollections from '../hooks/useCollections.js';
import ArtworkImage from '../components/ArtworkImage.jsx';
import useOfflineLibrary from '../hooks/useOfflineLibrary.js';
import { getOfflineArtwork, initOffline } from '../lib/offline.js';
import OfflineButton from '../components/OfflineButton.jsx';
import SongActionsMenu from '../components/SongActionsMenu.jsx';

const categories = [{ id: 'Playlists', label: 'Playlist' }, { id: 'Liked', label: 'Disukai' }, { id: 'Downloads', label: 'Unduhan' }, { id: 'Artists', label: 'Artis' }, { id: 'Albums', label: 'Album' }];
const albumIds = ['worry', 'antihero', 'bandpractice', 'afterhours', 'golden', 'snooze'];

function PlaylistRow({ playlist, downloaded, onDownload, onPlay }) {
  return <div className="playlist-row"><button type="button" className="playlist-row__main" onClick={() => onPlay(playlist.track)} aria-label={`Play ${playlist.name}`}><PlaylistMosaic covers={playlist.covers} /><span><strong>{playlist.name}</strong><small>{playlist.subtitle}</small></span></button><button type="button" className={`playlist-row__download ${downloaded ? 'is-downloaded' : ''}`} onClick={() => onDownload(playlist.id)} aria-label={downloaded ? `Hapus kurasi ${playlist.name} dari simpanan` : `Simpan kurasi ${playlist.name}`} title={downloaded ? 'Kurasi tersimpan, bukan audio offline' : 'Simpan rekomendasi, bukan unduh audio'}>{downloaded ? <BookmarkCheck size={16} strokeWidth={2} /> : <Bookmark size={16} strokeWidth={2} />}</button></div>;
}

function MusicCard({ track, liked, onLike, onPlay, onOpenLyrics }) {
  return <article className="library-music-card">
    <div className="library-music-card__image">
      <button className="library-music-card__cover" type="button" onClick={() => onPlay(track.id)} aria-label={`Putar ${track.title}`}><img src={track.artwork} alt="" loading="lazy" onError={(event) => { event.currentTarget.src = '/assets/music-cover.svg'; }} /></button>
      <span className="library-music-card__scrim" aria-hidden="true" />
      <button className="library-music-card__play" type="button" onClick={() => onPlay(track.id)} aria-label={`Putar ${track.title}`}><Play size={16} fill="currentColor" /></button>
      {onOpenLyrics && <button className="library-music-card__lyrics" type="button" onClick={() => onOpenLyrics({ ...track })} aria-label={`Lirik ${track.title}`}><FileText size={15} /></button>}
      <SongActionsMenu track={track} className="song-menu--library song-menu--on-dark" triggerClassName="library-music-card__more" vertical />
    </div>
    <div className="library-music-card__info"><button className="library-music-card__text" type="button" onClick={() => onPlay(track.id)}><strong>{track.title}</strong><span>{track.artist}</span></button><button type="button" className={`icon-button like-button ${liked ? 'is-liked' : ''}`} onClick={() => onLike(track.id)} aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}><Heart size={18} strokeWidth={1.6} fill={liked ? 'currentColor' : 'none'} /></button></div>
  </article>;
}

function OfflineLibraryCover({ item }) {
  const [src, setSrc] = useState(trackById[item.id]?.artwork || '');
  useEffect(() => { let alive = true;if (!trackById[item.id]) getOfflineArtwork(item.id).then(url => { if (alive) setSrc(url); });return () => { alive = false; }; }, [item.id]);
  return <ArtworkImage src={src || '/assets/music-cover.svg'} alt="" />;
}

export default function LibraryPanel({ activeSection, onNavigate, tab, onTabChange, downloadedIds, downloadedTrackIds, onToggleDownload, likedIds, likedTracks = [], onPlayQueue, onToggleLike, likedArtist, onToggleArtistLike, onArtistOpen, onOpenLyrics, onCreate, onImport, onOpenCollection, onPlayOffline, onNotify }) {
  const collections = useCollections();
  const offline = useOfflineLibrary();
  const { playTrack } = usePlayer();

  return (
    <SectionShell id="library" title="Koleksi musikmu" activeSection={activeSection}>
      <div className="page-intro"><span className="page-eyebrow">Semuanya, di satu tempat</span><h1 className="page-title library-title" tabIndex={-1}>Koleksi musikmu</h1><p>Playlist buatanmu, lagu favorit, dan musik yang siap dibawa.</p></div>
      <div className="library-filters scroll-rail" role="group" aria-label="Kategori koleksi">{categories.map(({ id, label }) => <button type="button" key={id} className={`filter-pill ${tab === id ? 'filter-pill--active' : ''}`} onClick={() => onTabChange(id)} aria-pressed={tab === id}>{label}</button>)}</div>

      {tab === 'Playlists' && <>
        <div className="library-new-actions"><button type="button" onClick={onCreate}><FolderPlus size={20} />Buat playlist</button><button type="button" onClick={onImport}><Import size={20} />Impor Spotify</button></div>
        {collections.length > 0 && <section className="personal-playlists" aria-label="Playlist pribadi">{collections.map(p => <button type="button" key={p.id} onClick={() => onOpenCollection(p.id)}><span className="personal-playlists__covers">{p.cover ? <ArtworkImage src={p.cover} alt="" loading="lazy" /> : <>{p.songs.slice(0, 4).map(t => <ArtworkImage key={t.id} src={t.artwork} alt="" loading="lazy" />)}{!p.songs.length && <Music2 />}</>}</span><span><strong>{p.name}</strong><small>{p.songs.length} lagu · {p.source === 'spotify' ? 'Impor Spotify' : 'Playlist pribadi'}</small></span></button>)}</section>}
        {!collections.length && <div className="collection-empty"><ListMusic size={24} /><div><strong>Playlist pertamamu dimulai di sini</strong><p>Buat playlist atau impor dari Spotify, lalu tambahkan lagu favoritmu.</p></div></div>}
        <div className="section-header library-curated-heading"><h2>Kurasi pilihan</h2></div>
        <section className="playlist-list" aria-label="Kurasi playlist pilihan">{playlists.map((playlist) => <PlaylistRow key={playlist.id} playlist={playlist} downloaded={downloadedIds.includes(playlist.id)} onDownload={onToggleDownload} onPlay={playTrack} />)}</section>
        <div className="artist-strip scroll-rail" aria-label="Artists in your library">{artists.map((artist) => <button key={artist.name} type="button" onClick={() => onArtistOpen(artist)} aria-label={`View ${artist.name}`} title={artist.name}><img src={artist.photo} alt="" loading="lazy" /></button>)}</div>
        <div className="liked-artist-line"><div><h4>Artis Favorit</h4><p>{artists[0].name}</p></div><button className={`icon-button like-button ${likedArtist ? 'is-liked' : ''}`} type="button" onClick={onToggleArtistLike} aria-label={likedArtist ? `Hapus ${artists[0].name} dari artis favorit` : `Sukai ${artists[0].name}`}><Heart size={21} strokeWidth={1.65} fill={likedArtist ? 'currentColor' : 'none'} /></button></div>
        <div className="library-music-grid">{['worry', 'antihero', 'bandpractice', 'worst'].map((id) => <MusicCard key={id} track={trackById[id]} liked={likedIds.includes(id)} onLike={onToggleLike} onPlay={playTrack} onOpenLyrics={onOpenLyrics} />)}</div>
      </>}

      {tab === 'Liked' && <section className="library-tab-content library-liked" aria-label="Lagu disukai">
        {likedTracks.length ? <><div className="library-liked__heading"><div><strong>{likedTracks.length} lagu disukai</strong></div><button type="button" onClick={() => onPlayQueue(likedTracks, 0)}><Play size={14} fill="currentColor" /> Putar semua</button></div><div className="library-liked__list">{likedTracks.map((track) => <div className="library-liked__row" key={track.id}><TrackRow track={track} queueTracks={likedTracks} size="compact" /><button className="icon-button like-button is-liked" type="button" onClick={() => onToggleLike(track.id)} aria-label={`Unlike ${track.title}`}><Heart size={17} fill="currentColor" /></button></div>)}</div></> : <div className="downloads-empty"><span className="downloads-empty__icon"><Heart size={25} /></span><strong>Belum ada lagu disukai</strong><p>Ketuk ikon hati di lagu favoritmu untuk menyimpannya di sini.</p><button type="button" onClick={() => onTabChange('Playlists')}>Jelajahi koleksi</button></div>}
      </section>}

      {tab === 'Artists' && <section className="library-tab-content" aria-label="Artis pilihan">{artists.map((artist) => <button key={artist.name} type="button" className="artist-list-row" onClick={() => onArtistOpen(artist)}><img src={artist.photo} alt="" loading="lazy" /><span><strong>{artist.name}</strong><small>Artist</small></span><Music2 size={17} /></button>)}</section>}

      {tab === 'Albums' && <section className="library-tab-content" aria-label="Album pilihan"><div className="album-grid">{albumIds.map((id) => { const track = trackById[id]; return <button key={id} type="button" className="album-tile" onClick={() => playTrack(id)} aria-label={`Play ${track.title}`}><img src={track.artwork} alt="" loading="lazy" /><strong>{track.title}</strong><small>{track.artist}</small></button>; })}</div></section>}

      {tab === 'Downloads' && <section className="library-tab-content library-offline" aria-label="Unduhan audio offline">
        <div className="library-tab-caption">{offline.ready ? `${offline.count} lagu audio tersimpan di perangkat` : 'Membaca penyimpanan…'}</div>
        {offline.error && <p role="alert">{offline.error}<button type="button" onClick={() => initOffline({ retry: true })}>Coba lagi</button></p>}
        {offline.items.map(item => <article className="library-offline__row" key={item.id}><button type="button" onClick={() => onPlayOffline?.(item)} aria-label={`Putar ${item.title} offline`}><OfflineLibraryCover item={item} /><span><strong>{item.title}</strong><small>{item.artist}</small></span><Play size={18} /></button><OfflineButton track={{ ...item, artwork: item.artworkUrl, isRemote: true }} variant="icon" onNotify={onNotify} /></article>)}
        {offline.ready && !offline.items.length && !offline.error && <div className="downloads-empty"><span className="downloads-empty__icon"><Download size={27} /></span><strong>Belum ada audio offline</strong><p>Buka menu titik tiga lagu → Simpan ke Offline. Playlist tersimpan atau hasil impor belum otomatis mengunduh audio.</p><button type="button" onClick={() => onTabChange('Playlists')}>Buka playlist</button></div>}
      </section>}

    </SectionShell>
  );
}
