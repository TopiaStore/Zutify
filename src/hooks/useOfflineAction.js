import { useEffect, useRef, useState } from 'react';
import { isOfflineSupported, removeTrackOffline, saveTrackOffline } from '../lib/offline.js';
import { friendlyError } from '../lib/friendlyError.js';
import useOfflineLibrary from './useOfflineLibrary.js';

                                                                                
export default function useOfflineAction(track, onNotify) {
  const library = useOfflineLibrary();
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(0);
  const generation = useRef(0), running = useRef(false);
  const id = String(track?.id || '');
  const saved = library.ids.includes(id);
  useEffect(() => {
    generation.current += 1; running.current = false; setBusy(false); setProgress(0);
    return () => { generation.current += 1; };
  }, [id]);
  const run = async event => {
    event?.stopPropagation?.();
    if (running.current || !library.ready || !id) return;
    const current = generation.current;
    running.current = true; setBusy(true); setProgress(.02);
    try {
      if (saved) { await removeTrackOffline(id); onNotify?.('Unduhan offline dihapus.'); }
      else {
        const result = await saveTrackOffline(track, { onProgress: ratio => { if (generation.current === current) setProgress(ratio); } });
        onNotify?.(`${track.title} tersimpan offline (${(result.size / 1048576).toFixed(1)} MB).`);
      }
    } catch (error) { onNotify?.(friendlyError(error, 'Perubahan unduhan belum berhasil. Silakan coba lagi.')); }
    finally { if (generation.current === current) { running.current = false; setBusy(false); setProgress(0); } }
  };
  return { supported: isOfflineSupported(), ready: library.ready, saved, busy, progress, run };
}
