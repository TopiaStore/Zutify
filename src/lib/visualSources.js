import { accountDatabase } from './accountStorage.js';
const DB = 'rikimusicfy-personal-visuals', STORE = 'videos';
export const MAX_VISUAL_BYTES = 200 * 1024 * 1024;
export function validateVisualUrl(value, origin = typeof location === 'undefined' ? 'https://zutify-pi.vercel.app' : location.origin) {
  const text = String(value || '').trim();let url;try { url = new URL(text, origin); } catch { throw new Error('Masukkan URL file video yang valid.'); }
  const localPreview = url.protocol === 'http:' && url.origin === origin && ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !localPreview && !(text.startsWith('/') && !text.startsWith('//') && url.origin === origin)) || url.username || url.password || /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(url.hostname)) throw new Error('Gunakan tautan HTTPS langsung ke video milik sendiri/berlisensi, bukan halaman YouTube.');
  if (!/\.(mp4|webm|ogv)$/i.test(url.pathname)) throw new Error('Tautan harus langsung ke file .mp4, .webm, atau .ogv yang didukung browser.');
  return url.href;
}
export function validateVisualFile(file) {
  if (!file || !/^(video\/(mp4|webm|ogg))$/.test(file.type) || !file.size) throw new Error('Pilih file MP4, WebM, atau Ogg video yang valid.');
  if (file.size > MAX_VISUAL_BYTES) throw new Error('Ukuran video maksimal 200 MB. Gunakan video yang lebih ringan.');return file;
}
function open() { return new Promise((resolve, reject) => { if (!globalThis.indexedDB) { reject(new Error('Penyimpanan video tidak tersedia di browser ini.'));return; }const request = indexedDB.open(accountDatabase(DB), 1);request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });request.onsuccess = () => resolve(request.result);request.onerror = () => reject(new Error('Penyimpanan video tidak dapat dibuka.'));request.onblocked = () => reject(new Error('Tutup tab lama lalu coba lagi.')); }); }
async function operation(mode, run) { const db = await open();try { return await new Promise((resolve, reject) => { const tx = db.transaction(STORE, mode);let value;const req = run(tx.objectStore(STORE));if (req) req.onsuccess = () => { value = req.result; };tx.oncomplete = () => resolve(value);tx.onabort = tx.onerror = () => reject(new Error('Video belum tersimpan. Penyimpanan penuh atau diblokir.')); }); } finally { db.close(); } }
export const readVisual = id => operation('readonly', store => store.get(String(id)));
export async function saveVisual(id, { file, url, label }) {
  if (!id) throw new Error('Lagu tidak ditemukan.');
  const record = { id: String(id), addedAt: Date.now(), label: String(label || file?.name || 'Video pribadi').slice(0, 120) };
  if (file) { validateVisualFile(file);record.blob = file; } else record.url = validateVisualUrl(url);
  await operation('readwrite', store => store.put(record));window.dispatchEvent(new CustomEvent('rikimusicfy:visual', { detail: { id: String(id) } }));return record;
}
export async function removeVisual(id) { await operation('readwrite', store => store.delete(String(id)));window.dispatchEvent(new CustomEvent('rikimusicfy:visual', { detail: { id: String(id) } })); }
