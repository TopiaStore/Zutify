import { Check, CloudOff, Download, Loader2 } from 'lucide-react';
import useOfflineAction from '../hooks/useOfflineAction.js';

// Tombol unduh offline per lagu: mengunduh berkas audio ke perangkat lalu
// menandainya sebagai "tersedia offline" (diputar tanpa internet).
export default function OfflineButton({ track, onNotify, variant = 'row', size = 17, labelIdle = 'Unduh untuk offline', labelSaved = 'Tersedia offline' }) {
  const { supported, ready, saved, busy, progress, run } = useOfflineAction(track, onNotify);
  const state = busy ? 'busy' : saved ? 'saved' : 'idle';
  if (!supported) return null;

  const label = state === 'saved' ? labelSaved : state === 'busy' ? `Mengunduh ${Math.round(progress * 100)}%` : labelIdle;
  const icon = state === 'saved' ? <Check size={size} strokeWidth={2.4} />
    : state === 'busy' ? <Loader2 size={size} className="is-spinning" />
      : <Download size={size} strokeWidth={1.9} />;

  if (variant === 'icon') {
    return (
      <button
        type="button"
        className={`offline-icon ${state === 'saved' ? 'is-saved' : ''} ${state === 'busy' ? 'is-busy' : ''}`}
        onClick={run}
        disabled={busy || !ready}
        aria-busy={busy}
        aria-label={label}
        title={label}
        aria-pressed={state === 'saved'}
      >
        {icon}
        {state === 'busy' ? <i className="offline-icon__ring" style={{ '--p': `${Math.max(4, Math.round(progress * 100))}%` }} aria-hidden="true" /> : null}
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`offline-row ${state === 'saved' ? 'is-saved' : ''}`}
      onClick={run}
      disabled={busy || !ready}
      aria-busy={busy}
      aria-pressed={state === 'saved'}
    >
      {icon}
      <span>{label}</span>
      {state === 'busy' ? <i className="offline-row__bar" style={{ '--p': `${Math.max(3, Math.round(progress * 100))}%` }} aria-hidden="true" /> : null}
      {state === 'saved' ? <CloudOff size={13} aria-hidden="true" /> : null}
    </button>
  );
}
