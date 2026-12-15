// Jembatan kecil ke aplikasi Android (APK).
//
// Web tetap berjalan normal di browser: semua fungsi di sini hanya mengirim
// data ke `window.RikiNative` yang disuntikkan oleh aplikasi Android. Kalau
// tidak ada (browser biasa), fungsi menjadi no-op — tidak ada API key, token,
// atau alamat server yang pernah ditulis di sini.
//
// Kontrak dengan plugin Android `NativePlayer` (NativePlayerPlugin.java):
//   pushLyrics({ json })            // {title, artist, artwork, lines, type, duration}
//   pushState({ json })             // {isPlaying, isBuffering, position, duration}
//   setOverlay({ enabled })         // lirik layar mati on/off
//   overlayAllowed() / requestOverlayPermission() / clear()
// Tidak ada API key atau token yang pernah lewat sini.
const plugin = () => {
  if (typeof window === 'undefined') return null;
  const capacitor = window.Capacitor;
  if (!capacitor?.isNativePlatform?.()) return null;
  const native = capacitor.Plugins?.NativePlayer;
  return native && typeof native.pushLyrics === 'function' ? native : null;
};

export function nativeBridgeAvailable() {
  return Boolean(plugin());
}

export function isNativeApp() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.Capacitor?.isNativePlatform?.());
}

function send(method, payload) {
  const api = plugin();
  if (!api || typeof api[method] !== 'function') return false;
  try {
    const result = api[method]({ json: JSON.stringify(payload || {}) });
    if (result && typeof result.catch === 'function') result.catch(() => {});
    return true;
  } catch { return false; }
}

                                                                                     
export async function setNativeLyricsOverlay(enabled) {
  const api = plugin();
  if (!api) return null;
  try { return await api.setOverlay({ enabled: Boolean(enabled) }); } catch { return null; }
}

export async function nativeOverlayAllowed() {
  const api = plugin();
  if (!api) return null;
  try { return Boolean((await api.overlayAllowed())?.allowed); } catch { return null; }
}

export async function requestNativeOverlayPermission() {
  const api = plugin();
  if (!api) return false;
  try { await api.requestOverlayPermission(); return true; } catch { return false; }
}

export async function setNativeLyricsIsland(enabled) {
  const api = plugin();
  if (!api) return false;
  try {
    if (!enabled) await api.clear();
    return true;
  } catch { return false; }
}

   
                                                            
                                                                       
   
export function pushNativeLyrics({ track, lines, type, duration }) {
  if (!lines || !lines.length) return false;
  return send('pushLyrics', {
    title: String(track?.title || ''),
    artist: String(track?.artist || ''),
    artwork: String(track?.artwork || track?.thumbnail || ''),
    duration: Number(duration) || Number(track?.duration) || 0,
    type: type || 'plain',
    lines: lines.slice(0, 400).map((line) => ({
      time: Number.isFinite(Number(line?.time)) ? Number(line.time) : null,
      text: String(line?.text || ''),
    })),
  });
}

                                                                              
export function pushNativeState({ isPlaying, isBuffering, position, duration }) {
  return send('pushState', {
    isPlaying: Boolean(isPlaying),
    isBuffering: Boolean(isBuffering),
    position: Number(position) || 0,
    duration: Number(duration) || 0,
  });
}

                                                                                           
export function onNativeAction(handler) {
  if (typeof window === 'undefined') return () => {};
  const listener = (event) => { try { handler(String(event?.detail || '')); } catch {                        } };
  window.addEventListener('rikimusicfy:native-action', listener);
  return () => window.removeEventListener('rikimusicfy:native-action', listener);
}

                                                                  
export function onNativeToast(handler) {
  if (typeof window === 'undefined') return () => {};
  const listener = (event) => { try { handler(String(event?.detail || '')); } catch {                    } };
  window.addEventListener('rikimusicfy:native-toast', listener);
  return () => window.removeEventListener('rikimusicfy:native-toast', listener);
}

export function notifyNativeReady() {
  return Boolean(plugin());
}
