import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  FolderPlus,
  ImagePlus,
  ListMusic,
  Loader2,
  Music2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  Trash2,
  X
} from 'lucide-react';
import FeatureDialog from './FeatureDialog.jsx';
import PlaylistOptions from './PlaylistOptions.jsx';
import CompactPlaylistPlayer from './CompactPlaylistPlayer.jsx';
import ArtworkImage from './ArtworkImage.jsx';
import SongActionsMenu from './SongActionsMenu.jsx';
import { usePlayer } from './PlayerContext.jsx';
import useCollections from '../hooks/useCollections.js';
import {
  appendCollection,
  createCollection,
  moveCollectionTrack,
  preparePlaylistCover,
  removeCollection,
  removeCollectionTrack,
  shuffleCollectionTracks,
  shuffleSongsArray,
  updateCollection
} from '../lib/collections.js';
import { getApi } from '../lib/api.js';
import { friendlyError } from '../lib/friendlyError.js';

function PlaylistThumb({ playlist, className = '' }) {
  if (playlist.cover) {
    return (
      <span className={`playlist-cover-box is-single ${className}`}>
        <ArtworkImage src={playlist.cover} alt="" />
      </span>
    );
  }
  if (playlist.songs?.length > 0) {
    return (
      <span className={`playlist-cover-box ${playlist.songs.length === 1 ? 'is-single' : 'is-mosaic'} ${className}`}>
        {playlist.songs.slice(0, 4).map(t => (
          <ArtworkImage key={t.id} src={t.artwork} alt="" />
        ))}
      </span>
    );
  }
  return (
    <span className={`playlist-cover-box is-empty ${className}`}>
      <Music2 size={26} />
    </span>
  );
}

export function PlaylistChooser({ track, onClose, onNotify }) {
  const collections = useCollections();
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const add = id => {
    try {
      const added = appendCollection(id, track);
      onNotify(added ? 'Lagu ditambahkan ke playlist.' : 'Lagu sudah ada di playlist.');
      onClose();
    } catch (e) {
      setError(friendlyError(e, 'Lagu belum dapat ditambahkan ke playlist.'));
    }
  };

  return (
    <FeatureDialog title={track ? 'Tambahkan ke Playlist' : 'Buat Playlist'} onClose={onClose}>
      <p className="feature-muted">
        {track
          ? `${track.title} — ${track.artist}`
          : 'Buat koleksi pribadi, lalu tambahkan lagu melalui menu titik tiga.'}
      </p>
      <form
        className="feature-inline-form"
        onSubmit={e => {
          e.preventDefault();
          try {
            createCollection(name, track ? [track] : []);
            onNotify(track ? 'Playlist dibuat dan lagu ditambahkan.' : 'Playlist dibuat.');
            onClose();
          } catch (err) {
            setError(friendlyError(err, 'Playlist belum dapat dibuat. Silakan coba lagi.'));
          }
        }}
      >
        <label className="sr-only" htmlFor="new-playlist-name">Nama playlist</label>
        <input
          id="new-playlist-name"
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="Nama playlist baru"
          maxLength={80}
          required
        />
        <button className="feature-primary" type="submit">
          <Plus size={17} /> Buat
        </button>
      </form>
      {error && <p role="alert" className="feature-error">{error}</p>}
      <div className="feature-list">
        {track && collections.map(p => (
          <button key={p.id} type="button" onClick={() => add(p.id)}>
            {p.cover ? (
              <span className="feature-list__icon playlist-chooser__thumb">
                <ArtworkImage src={p.cover} alt="" />
              </span>
            ) : (
              <span className="feature-list__icon">
                <FolderPlus size={22} />
              </span>
            )}
            <span>
              <strong>{p.name}</strong>
              <small>{p.songs.length} lagu</small>
            </span>
            {p.songs.some(t => t.id === track.id) && <Check size={18} />}
          </button>
        ))}
      </div>
      {!collections.length && <p className="feature-empty">Belum ada playlist pribadi. Buat yang pertama di atas.</p>}
    </FeatureDialog>
  );
}

export function CollectionDetails({ id, onClose, onNotify }) {
  const collections = useCollections();
  const playlist = collections.find(p => p.id === id);
  const { playQueue } = usePlayer();

  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [compact, setCompact] = useState(false);

  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftCover, setDraftCover] = useState('');
  const [uploadingCover, setUploadingCover] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!playlist) return;
    setDraftName(playlist.name);
    setDraftCover(playlist.cover || '');
  }, [playlist?.id, playlist?.name, playlist?.cover]);

  if (!playlist) {
    return (
      <FeatureDialog title="Playlist" onClose={onClose}>
        <p>Playlist tidak ditemukan pada perangkat ini.</p>
      </FeatureDialog>
    );
  }

  if (compact && playlist.songs.length) {
    return (
      <CompactPlaylistPlayer
        name={playlist.name}
        cover={playlist.cover || ''}
        songs={playlist.songs}
        onClose={() => setCompact(false)}
      />
    );
  }

  const openEditor = () => {
    setDraftName(playlist.name);
    setDraftCover(playlist.cover || '');
    setError('');
    setNotice('');
    setEditing(true);
  };

  const handleCoverFile = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingCover(true);
    setError('');
    setNotice('');
    try {
      const dataUrl = await preparePlaylistCover(file);
      if (editing) {
        setDraftCover(dataUrl);
      } else {
        updateCollection(id, { cover: dataUrl });
        setDraftCover(dataUrl);
        setNotice('Foto profil playlist diperbarui.');
        onNotify?.('Foto profil playlist diperbarui.');
      }
    } catch (err) {
      setError(friendlyError(err, 'Foto sampul playlist belum dapat diproses.'));
    } finally {
      setUploadingCover(false);
    }
  };

  const saveEdits = e => {
    e?.preventDefault?.();
    setError('');
    setNotice('');
    try {
      updateCollection(id, { name: draftName, cover: draftCover });
      setEditing(false);
      setNotice('Perubahan playlist disimpan.');
      onNotify?.('Playlist diperbarui.');
    } catch (err) {
      setError(friendlyError(err, 'Playlist belum dapat diperbarui.'));
    }
  };

  const handleShuffleOrder = () => {
    setError('');
    setNotice('');
    try {
      if (playlist.songs.length < 2) {
        setNotice('Tambahkan minimal 2 lagu untuk mengacak urutan.');
        return;
      }
      shuffleCollectionTracks(id);
      setNotice('Urutan lagu berhasil diacak.');
      onNotify?.('Urutan lagu playlist diacak.');
    } catch (err) {
      setError(friendlyError(err, 'Urutan lagu belum dapat diacak.'));
    }
  };

  const handlePlayShuffled = () => {
    if (!playlist.songs.length) return;
    const randomized = shuffleSongsArray(playlist.songs);
    playQueue(randomized, 0);
    onClose();
  };

  const handleMoveTrack = (fromIdx, toIdx) => {
    setError('');
    try {
      moveCollectionTrack(id, fromIdx, toIdx);
    } catch (err) {
      setError(friendlyError(err, 'Posisi lagu belum dapat dipindahkan.'));
    }
  };

  const uniqueSongCovers = [...new Set(playlist.songs.map(s => s.artwork).filter(Boolean))].slice(0, 6);

  return (
    <FeatureDialog title={playlist.name} onClose={onClose} className="playlist-details-dialog">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label="Pilih foto sampul playlist"
        onChange={handleCoverFile}
      />

      {                          }
      <div className="playlist-hero">
        <button
          type="button"
          className="playlist-hero__avatar"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploadingCover}
          aria-label="Ubah foto sampul playlist"
          title="Ketuk untuk ganti foto sampul (PP) playlist"
        >
          <PlaylistThumb
            playlist={editing ? { ...playlist, cover: draftCover } : playlist}
            className="playlist-hero__thumb"
          />
          <span className="playlist-hero__camera" aria-hidden="true">
            {uploadingCover ? <Loader2 size={14} className="is-spinning" /> : <Camera size={14} />}
          </span>
        </button>

        <div className="playlist-hero__meta">
          <span className="playlist-hero__badge">
            {playlist.source === 'spotify' ? 'Impor Spotify' : 'Koleksi Pribadi'}
          </span>
          <strong className="playlist-hero__title">{playlist.name}</strong>
          <small className="playlist-hero__count">{playlist.songs.length} lagu tersimpan</small>
        </div>

        <button
          type="button"
          className={`playlist-edit-toggle ${editing ? 'is-active' : ''}`}
          onClick={() => (editing ? setEditing(false) : openEditor())}
          aria-expanded={editing}
        >
          {editing ? <X size={15} /> : <Pencil size={15} />}
          <span>{editing ? 'Tutup Edit' : 'Edit'}</span>
        </button>
      </div>

      {                                        }
      {editing && (
        <form className="playlist-editor" onSubmit={saveEdits}>
          <div className="playlist-editor__field">
            <label htmlFor="edit-playlist-name">Nama playlist</label>
            <input
              id="edit-playlist-name"
              type="text"
              value={draftName}
              onChange={e => setDraftName(e.target.value)}
              maxLength={80}
              placeholder="Nama playlist"
              required
            />
          </div>

          <div className="playlist-editor__field">
            <span>Foto sampul playlist (PP)</span>
            <div className="playlist-editor__pp-actions">
              <button
                type="button"
                className="playlist-pp-btn"
                disabled={uploadingCover}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploadingCover ? <Loader2 size={15} className="is-spinning" /> : <ImagePlus size={15} />}
                <span>Upload Foto PP</span>
              </button>
              {draftCover && (
                <button
                  type="button"
                  className="playlist-pp-btn is-subtle"
                  onClick={() => setDraftCover('')}
                >
                  <RotateCcw size={14} />
                  <span>Reset ke Mosaik</span>
                </button>
              )}
            </div>

            {uniqueSongCovers.length > 0 && (
              <div className="playlist-editor__cover-picks" aria-label="Pilih dari sampul lagu">
                <small>Atau pakai cover lagu:</small>
                <div className="playlist-editor__cover-row">
                  {uniqueSongCovers.map(src => (
                    <button
                      key={src}
                      type="button"
                      className={`playlist-cover-pick ${draftCover === src ? 'is-selected' : ''}`}
                      onClick={() => setDraftCover(src)}
                      aria-label="Gunakan sampul lagu ini"
                    >
                      <ArtworkImage src={src} alt="" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="playlist-editor__footer">
            <button type="button" className="feature-secondary" onClick={() => setEditing(false)}>
              Batal
            </button>
            <button type="submit" className="feature-primary" disabled={!draftName.trim() || uploadingCover}>
              <Check size={16} />
              <span>Simpan playlist</span>
            </button>
          </div>
        </form>
      )}

      {                    }
      <div className="feature-toolbar playlist-toolbar">
        <div className="playlist-toolbar__primary">
          <button
            className="feature-primary"
            type="button"
            disabled={!playlist.songs.length}
            onClick={() => {
              playQueue(playlist.songs, 0);
              onClose();
            }}
          >
            <Play size={17} fill="currentColor" />
            <span>Putar semua</span>
          </button>
          <button
            className="feature-secondary playlist-shuffle-btn"
            type="button"
            disabled={playlist.songs.length < 2}
            onClick={handleShuffleOrder}
            title="Acak dan simpan urutan lagu di playlist ini"
          >
            <Shuffle size={16} />
            <span>Acak urutan</span>
          </button>
          {playlist.songs.length >= 2 && (
            <button
              className="feature-secondary playlist-shuffle-play-btn"
              type="button"
              onClick={handlePlayShuffled}
              title="Putar playlist secara acak sekarang"
            >
              <Play size={15} />
              <span>Putar acak</span>
            </button>
          )}
        </div>

        <PlaylistOptions
          disabled={!playlist.songs.length}
          shuffleDisabled={playlist.songs.length < 2}
          onEdit={openEditor}
          onShuffle={handleShuffleOrder}
          onCompact={() => {
            playQueue(playlist.songs, 0);
            setCompact(true);
          }}
        />
      </div>

      {notice && <p role="status" className="feature-notice">{notice}</p>}
      {error && <p role="alert" className="feature-error">{error}</p>}

      <ol className="feature-tracks playlist-tracks">
        {playlist.songs.map((t, i) => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => {
                playQueue(playlist.songs, i);
                onClose();
              }}
              aria-label={`Putar ${t.title}`}
            >
              <ArtworkImage src={t.artwork} alt="" />
              <span>
                <strong>{t.title}</strong>
                <small>{t.artist}</small>
              </span>
            </button>

            {playlist.songs.length > 1 && (
              <div className="playlist-track-reorder" role="group" aria-label={`Urutan ${t.title}`}>
                <button
                  type="button"
                  className="playlist-reorder-btn"
                  disabled={i === 0}
                  onClick={() => handleMoveTrack(i, i - 1)}
                  aria-label={`Geser ${t.title} naik`}
                  title="Geser naik"
                >
                  <ArrowUp size={15} />
                </button>
                <button
                  type="button"
                  className="playlist-reorder-btn"
                  disabled={i === playlist.songs.length - 1}
                  onClick={() => handleMoveTrack(i, i + 1)}
                  aria-label={`Geser ${t.title} turun`}
                  title="Geser turun"
                >
                  <ArrowDown size={15} />
                </button>
              </div>
            )}

            <SongActionsMenu track={t} triggerClassName="feature-icon" className="song-menu--on-dark" />
            <button
              className="feature-icon"
              type="button"
              onClick={() => {
                try {
                  removeCollectionTrack(id, t.id);
                } catch (e) {
                  setError(friendlyError(e, 'Lagu belum dapat dihapus dari playlist.'));
                }
              }}
              aria-label={`Hapus ${t.title} dari playlist`}
            >
              <Trash2 size={18} />
            </button>
          </li>
        ))}
      </ol>

      {!playlist.songs.length && (
        <p className="feature-empty">Playlist kosong. Tambahkan lagu lewat menu titik tiga.</p>
      )}

      <button
        className="feature-secondary"
        type="button"
        onClick={() => {
          if (!confirm) {
            setConfirm(true);
            return;
          }
          try {
            removeCollection(id);
            onNotify('Playlist dihapus. Lagu offline tidak ikut dihapus.');
            onClose();
          } catch (e) {
            setError(friendlyError(e, 'Playlist belum dapat dihapus.'));
          }
        }}
      >
        {confirm ? 'Ya, hapus playlist ini' : 'Hapus playlist'}
      </button>
    </FeatureDialog>
  );
}

export function SpotifyImport({ onClose, onNotify, onSaved }) {
  const [url, setUrl] = useState('');
  const [state, setState] = useState({ phase: 'idle', metadata: null, result: null, error: '' });
  const request = useRef(null), generation = useRef(0), existing = useCollections();

  useEffect(() => () => {
    generation.current += 1;
    request.current?.abort();
  }, []);

  const load = async event => {
    event.preventDefault();
    request.current?.abort();
    const controller = new AbortController(), turn = ++generation.current;
    request.current = controller;
    setState({ phase: 'metadata', metadata: null, result: null, error: '' });
    const timeout = window.setTimeout(() => controller.abort('timeout'), 85000);
    try {
      const meta = await getApi('spotify-playlist', { url: url.trim(), resolve: '0', limit: '100' }, { signal: controller.signal });
      if (turn !== generation.current) return;
      setState({ phase: 'matching', metadata: meta.result, result: null, error: '' });
      const data = await getApi('spotify-playlist', { id: meta.result.id, resolve: '1', limit: '100' }, { signal: controller.signal });
      if (turn !== generation.current) return;
      setState({ phase: 'done', metadata: meta.result, result: data.result, error: '' });
    } catch (error) {
      if (turn === generation.current) {
        setState(s => ({
          ...s,
          phase: 'error',
          error: controller.signal.aborted
            ? 'Impor dihentikan atau melewati batas waktu. Playlist belum disimpan; kamu dapat mencoba lagi.'
            : friendlyError(error, 'Playlist belum dapat dibaca sekarang. Pastikan tautannya publik lalu coba lagi.')
        }));
      }
    } finally {
      window.clearTimeout(timeout);
    }
  };

  const busy = ['metadata', 'matching'].includes(state.phase);
  const result = state.result;
  const duplicate = result && existing.some(p => p.source === 'spotify' && p.sourceId === result.id);

  const save = () => {
    try {
      const songs = result.songs
        .filter(t => /^[A-Za-z0-9_-]{11}$/.test(t.videoId || ''))
        .map(t => ({
          id: `live:${t.videoId}`,
          videoId: t.videoId,
          title: t.title,
          artist: t.artist,
          artwork: t.cover,
          album: t.album,
          duration: t.duration,
          isRemote: true
        }));
      if (!songs.length) throw new Error('Belum ada lagu yang cocok untuk disimpan.');
      const p = createCollection(result.name, songs, { type: 'spotify', id: result.id });
      onNotify(`${p.songs.length} lagu disimpan ke ${p.name}.`);
      onSaved?.(p);
      onClose();
    } catch (error) {
      setState(s => ({ ...s, error: friendlyError(error, 'Playlist belum dapat disimpan. Silakan coba lagi.') }));
    }
  };

  return (
    <FeatureDialog title="Impor Playlist Spotify" onClose={onClose} className="spotify-import">
      <div className="feature-intro">
        <span className="feature-list__icon"><ListMusic size={26} /></span>
        <h3>Playlist kamu, tetap dekat.</h3>
        <p>Tempel tautan playlist publik. Hingga <strong>100 lagu pertama</strong> dibaca lalu dicocokkan ke katalog audio. Playlist pribadi atau yang dibatasi penyedia mungkin tidak terbaca.</p>
      </div>
      <form onSubmit={load} className="feature-form">
        <label htmlFor="spotify-playlist-url">Tautan playlist Spotify</label>
        <input
          id="spotify-playlist-url"
          type="text"
          inputMode="url"
          value={url}
          onChange={e => setUrl(e.target.value)}
          maxLength={1200}
          required
          disabled={busy}
          placeholder="https://open.spotify.com/playlist/…"
        />
        <button className="feature-primary" type="submit" disabled={busy}>
          {busy ? <Loader2 className="is-spinning" size={19} /> : <Plus size={19} />}
          {busy ? (state.phase === 'metadata' ? 'Membaca playlist…' : 'Mencocokkan lagu…') : 'Baca playlist'}
        </button>
      </form>
      {busy && (
        <button className="feature-secondary" type="button" onClick={() => request.current?.abort()}>
          Batalkan impor
        </button>
      )}
      {state.metadata && (
        <div className="spotify-import__metadata">
          <strong>{state.metadata.name}</strong>
          <span>{state.metadata.owner} · {state.metadata.declaredTotalTracks} lagu di sumber</span>
          <small>Diproses: maksimal 100 posisi pertama. Lagu duplikat/entri kosong dapat dikurangi oleh sumber.</small>
        </div>
      )}
      {state.error && <p className="feature-error" role="alert">{state.error}</p>}
      {result && (
        <>
          <div className="spotify-import__summary" role="status">
            <strong>{result.songs.length} cocok</strong>
            <span>{result.unmatched.length} belum cocok</span>
          </div>
          <p className="feature-muted">Periksa hasilnya sebelum disimpan. Ini mengimpor daftar lagu, bukan berkas audio dari Spotify. Unduhan offline dilakukan terpisah.</p>
          <ol className="feature-tracks">
            {result.songs.map((t, i) => (
              <li key={`${t.videoId}-${i}`}>
                <span className="feature-track-number">{i + 1}</span>
                <ArtworkImage src={t.cover} alt="" />
                <span>
                  <strong>{t.title}</strong>
                  <small>{t.artist}</small>
                </span>
                <Check size={16} />
              </li>
            ))}
          </ol>
          {result.unmatched.length > 0 && (
            <details>
              <summary>Lagu yang belum cocok ({result.unmatched.length})</summary>
              <ul>
                {result.unmatched.map((t, i) => (
                  <li key={i}>{t.name || t.title} — {t.artist || 'Artis tidak diketahui'}</li>
                ))}
              </ul>
            </details>
          )}
          <button type="button" className="feature-primary" onClick={save} disabled={!result.songs.length || duplicate}>
            {duplicate ? 'Playlist sudah diimpor' : 'Simpan ke Koleksi musikmu'}
          </button>
        </>
      )}
      <p className="feature-footnote">Gratis · Daftar disimpan di perangkat ini · Tidak perlu memberikan akun atau kata sandi Spotify.</p>
    </FeatureDialog>
  );
}
