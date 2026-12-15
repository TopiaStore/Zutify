import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Download, FolderPlus, Heart, Info, ListPlus, Loader2, MoreHorizontal, MoreVertical, Play, Share2, SkipForward, Trash2 } from 'lucide-react';
import { ButtonGroup } from '@/components/ui/button-group';
import ArtworkImage from './ArtworkImage.jsx';
import { usePlayer } from './PlayerContext.jsx';
import useOfflineAction from '../hooks/useOfflineAction.js';
import { shareTrack } from '../lib/shareTrack.js';

const ActionsContext = createContext(null);

export function SongActionsProvider({ children, navigationKey, isLiked, onLike, onNotify, onPlaylist, onInfo }) {
  const [openId, setOpenId] = useState(null);
  useEffect(() => { setOpenId(null); }, [navigationKey]);
  const value = useMemo(() => ({ openId, setOpenId, isLiked, onLike, onNotify, onPlaylist, onInfo }), [openId, isLiked, onLike, onNotify, onPlaylist, onInfo]);
  return <ActionsContext.Provider value={value}>{children}</ActionsContext.Provider>;
}

                                                                            
export default function SongActionsMenu({ track, label, className = '', triggerClassName = '', vertical = false, extraItems = [] }) {
  const actions = useContext(ActionsContext);
  if (!actions) return null;
  return <SongMenu key={track.id} track={track} label={label} className={className} triggerClassName={triggerClassName} vertical={vertical} actions={actions} extraItems={extraItems} />;
}

function SongMenu({ track, label, className, triggerClassName, vertical, actions, extraItems = [] }) {
  const { openId, setOpenId, isLiked, onLike, onNotify, onPlaylist, onInfo } = actions;
  const { playTrack, playNext, addToQueue } = usePlayer();
  const offline = useOfflineAction(track, onNotify);
  const id = useId(), open = openId === id;
  const [shared, setShared] = useState(false), [sharing, setSharing] = useState(false);
  const alive = useRef(true), reset = useRef(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(reset.current); }; }, []);
  const liked = isLiked(track.id);
  const share = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const message = await shareTrack(track);
      if (message) onNotify(message);
      if (!alive.current) return;
      if (!message) { setOpenId(null); return; }
      setShared(true); clearTimeout(reset.current);
      reset.current = setTimeout(() => { if (alive.current) setShared(false); }, 1800);
    } catch (error) {
      if (error.name !== 'AbortError') onNotify(error.message || 'Tautan lagu belum bisa dibagikan langsung dari browser ini.');
    } finally { if (alive.current) setSharing(false); }
  };
  const items = [
    { id: 'play', label: 'Putar Sekarang', icon: <Play />, onSelect: () => playTrack(track, true) },
    { id: 'next', label: 'Putar Berikutnya', icon: <SkipForward />, onSelect: () => { playNext(track); onNotify('Lagu akan diputar berikutnya.'); } },
    { id: 'queue', label: 'Tambahkan ke Antrean', icon: <ListPlus />, onSelect: () => { addToQueue(track); onNotify('Ditambahkan ke Antrean.'); } },
    { id: 'playlist', label: 'Tambahkan ke Playlist', icon: <FolderPlus />, afterClose: true, onSelect: () => onPlaylist(track) },
    ...(offline.supported ? [{ id: 'offline', label: offline.busy ? `Mengunduh ${Math.round(offline.progress * 100)}%` : offline.saved ? 'Hapus dari Offline' : 'Simpan ke Offline', reserve: ['Simpan ke Offline', 'Hapus dari Offline', 'Mengunduh 100%'], icon: offline.busy ? <Loader2 className="is-spinning" /> : offline.saved ? <Trash2 /> : <Download />, disabled: offline.busy || !offline.ready, busy: offline.busy, destructive: offline.saved, keepOpen: true, onSelect: offline.run }] : []),
    { id: 'like', label: liked ? 'Hapus dari Disukai' : 'Tambahkan ke Disukai', icon: <Heart fill={liked ? 'currentColor' : 'none'} />, onSelect: () => { onLike(track.id, track); onNotify(liked ? 'Dihapus dari Disukai.' : 'Ditambahkan ke Disukai.'); } },
    { id: 'share', label: shared ? 'Tautan tersalin' : 'Bagikan', reserve: ['Bagikan', 'Tautan tersalin'], icon: shared ? <Check /> : <Share2 />, onSelect: share, disabled: sharing, keepOpen: true },
    { id: 'info', label: 'Info Lagu', icon: <Info />, afterClose: true, onSelect: () => onInfo(track) },
    // Item tambahan dari pemanggil (mis. pemutar: Kecepatan, Info Artis).
    ...extraItems.filter(Boolean),
  ];
  return <ButtonGroup items={[]} label={`Aksi lagu ${track.title}`} className={`song-menu ${className}`} menu={{
    label: label || `Opsi ${track.title}`,
    icon: vertical ? <MoreVertical aria-hidden="true" /> : <MoreHorizontal aria-hidden="true" />,
    triggerClassName, className: 'song-menu__dropdown', open,
    onOpenChange: value => { setOpenId(current => value ? id : current === id ? null : current); },
    heading: <span className="song-menu__track"><ArtworkImage src={track.artwork || track.thumbnail} alt="" /><span><strong>{track.title}</strong><small>{track.artist}</small></span></span>,
    items,
  }} />;
}
