import { friendlyError } from './friendlyError.js';

// DOMException.code is NOT MediaError.code: NotSupportedError is code 9.
// Classify by name first and never treat a superseded play() as autoplay denial.
export function playbackFailure(error) {
  const name = String(error?.name || '');
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'blocked';
  if (name === 'AbortError' || (!name && error?.code === 1)) return 'cancelled';
  if (['NotSupportedError', 'NetworkError', 'EncodingError'].includes(name) || [2, 3, 4].includes(error?.code)) return 'source';
  return 'unknown';
}

export function playAudio(audio) {
  // Call synchronously: a cached source can play within the original tap.
  try {
    return Promise.resolve(audio.play()).then(() => ({ ok: true }), error => ({ ok: false, kind: playbackFailure(error), error }));
  } catch (error) {
    return Promise.resolve({ ok: false, kind: playbackFailure(error), error });
  }
}

export function audioTicketExpired(source, now = Date.now()) {
  try {
    const exp = new URL(source, 'https://app.invalid').searchParams.get('exp');
    // Old/offline fixtures may omit exp; production still validates its ticket.
    return exp !== null && (!Number.isFinite(Number(exp)) || Number(exp) * 1000 <= now + 15000);
  } catch { return true; }
}

export function playbackMessage(error, online = true) {
  if (!online || error?.code === 'OFFLINE') return 'Tidak ada internet. Unduh lagu ini dulu agar bisa diputar offline.';
  if (error?.status === 401 || ['AUTH_REQUIRED', 'AUTH_EXPIRED'].includes(error?.code) || String(error?.code || '').startsWith('AUTH_DEVICE_')) return 'Sesi masuk berakhir. Masuk lagi untuk memutar musik.';
  if (error?.status === 429 || ['RATE_LIMITED', 'APPLE_RATE_LIMITED', 'PROVIDER_LIMITED'].includes(error?.code)) return 'Sumber musik sedang sibuk. Tunggu sebentar, lalu coba lagi.';
  if (playbackFailure(error) === 'blocked') return 'Ketuk Putar sekali lagi untuk mulai memutar lagu.';
  if (error?.name === 'ApiError') return friendlyError(error, 'Lagu belum dapat diputar sekarang. Coba lagi atau pilih lagu berikutnya.');
  return 'Lagu belum dapat diputar sekarang. Coba lagi atau pilih lagu berikutnya.';
}

// Coalesce bursts of new streaming selections before creating network work.
// Cached/offline playback bypasses this and still runs in the tap gesture.
export function waitForPlayIntent(signal, delay = 180) {
  return new Promise((resolve, reject) => {
    const cancel = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancel); reject(new DOMException('Selection superseded', 'AbortError')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); }, delay);
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort', cancel, { once: true });
  });
}
