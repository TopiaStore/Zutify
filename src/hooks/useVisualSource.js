import { useEffect, useState } from 'react';
import { readVisual } from '../lib/visualSources.js';
export default function useVisualSource(track) {
  const [revision, setRevision] = useState(0), [source, setSource] = useState(null);
  const id = String(track?.id || '');
  useEffect(() => { const change = event => { if (event.detail?.id === id) setRevision(n => n + 1); };window.addEventListener('rikimusicfy:visual', change);return () => window.removeEventListener('rikimusicfy:visual', change); }, [id]);
  useEffect(() => {
    let alive = true, blobUrl = '';setSource(null);
    if (id) readVisual(id).then(record => { if (!alive || !record) return;if (record.blob) blobUrl = URL.createObjectURL(record.blob);setSource({ id, url: blobUrl || record.url, label: record.label, revision }); }).catch(() => {});
    return () => { alive = false;if (blobUrl) URL.revokeObjectURL(blobUrl); };
  }, [id, revision]);
  return source?.id === id ? source : null;
}
