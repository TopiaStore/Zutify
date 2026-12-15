import { appStorage, accountKey } from './accountStorage.js';
import { compactTrack } from './collections.js';
export const DOWNLOAD_MANIFEST = 'rikimusicfy-download-manifest-v1';
export function readDownloadManifest() {
  try { const value = JSON.parse(appStorage.getItem(DOWNLOAD_MANIFEST));return Array.isArray(value) ? value.map(compactTrack).filter(Boolean) : []; } catch { return []; }
}
export function rememberDownload(value) {
  const track = compactTrack({ ...value, artwork: value.artworkUrl || value.artwork });if (!track) return;
  appStorage.setItem(DOWNLOAD_MANIFEST, JSON.stringify([track, ...readDownloadManifest().filter(t => t.id !== track.id)]));
  window.dispatchEvent(new Event('rikimusicfy:download-manifest'));
}
export function forgetDownload(id) {
  appStorage.setItem(DOWNLOAD_MANIFEST, JSON.stringify(readDownloadManifest().filter(t => t.id !== id)));
  window.dispatchEvent(new Event('rikimusicfy:download-manifest'));
}
export function onDownloadManifest(listener) {
  const storage = event => { if (event.key === accountKey(DOWNLOAD_MANIFEST)) listener(); };
  window.addEventListener('rikimusicfy:download-manifest', listener);window.addEventListener('storage', storage);window.addEventListener('rikimusicfy:cloud-applied', listener);
  return () => { window.removeEventListener('rikimusicfy:download-manifest', listener);window.removeEventListener('storage', storage);window.removeEventListener('rikimusicfy:cloud-applied', listener); };
}
