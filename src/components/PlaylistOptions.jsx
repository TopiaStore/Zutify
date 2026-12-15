import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, PanelsTopLeft, Pencil, Shuffle } from 'lucide-react';
import './playlistOptions.css';

export default function PlaylistOptions({
  disabled,
  onCompact,
  onEdit,
  onShuffle,
  shuffleDisabled = false
}) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = e => { if (!root.current?.contains(e.target)) setOpen(false); };
    const key = e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setOpen(false);
        root.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', close);
    window.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);

  return (
    <div className="playlist-options" ref={root} data-button-group-menu>
      <button
        type="button"
        className="playlist-options__trigger"
        aria-label="Opsi playlist"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
      >
        <MoreHorizontal size={21} />
      </button>
      {open && (
        <div className="playlist-options__menu" role="menu">
          {onEdit && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onEdit();
              }}
            >
              <Pencil size={17} />
              <span>Edit PP &amp; nama</span>
            </button>
          )}
          {onShuffle && (
            <button
              type="button"
              role="menuitem"
              disabled={shuffleDisabled}
              onClick={() => {
                setOpen(false);
                onShuffle();
              }}
            >
              <Shuffle size={17} />
              <span>Acak urutan lagu</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              onCompact();
            }}
          >
            <PanelsTopLeft size={17} />
            <span>Putar kecil</span>
          </button>
          {disabled && <small>Playlist belum berisi lagu.</small>}
        </div>
      )}
    </div>
  );
}
