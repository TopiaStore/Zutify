// Pendaftaran service worker + tombol "Pasang aplikasi".
// Di dev (vite) service worker tidak didaftarkan supaya hot reload tetap bersih.
const SW_URL = '/sw.js';

export function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let refreshing = false;
  let waitingForPause = false;
  const reloadWhenIdle = () => {
    if (!hadController || refreshing) return;
    // Personal video never owns sound. The persistent audio is the single
    // source of truth for safe update/idle detection, in both player modes.
    const audio = document.querySelector('audio[data-rikimusicfy-player="audio"]');
    if (audio && !audio.paused && !audio.ended) {
      // Do not interrupt a playing song to apply an appearance update.
      if (!waitingForPause) {
        waitingForPause = true;
        audio.addEventListener('pause', () => { waitingForPause = false; reloadWhenIdle(); }, { once: true });
      }
      return;
    }
    refreshing = true;
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', reloadWhenIdle);
  const start = async () => {
    try {
      // Never serve the worker script from the browser's HTTP cache.
      const registration = await navigator.serviceWorker.register(SW_URL, { scope: '/', updateViaCache: 'none' });
      const activateWaiting = () => registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
      activateWaiting();
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => { if (worker.state === 'installed') activateWaiting(); });
      });
      let checkedAt = 0;
      const check = () => {
        if (document.hidden || Date.now() - checkedAt < 60000) return;
        checkedAt = Date.now();
        registration.update().catch(() => {});
      };
      document.addEventListener('visibilitychange', check);
      check();
    } catch {                                                               }
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

let deferredPrompt = null;
const listeners = new Set();

function emit() {
  listeners.forEach((fn) => fn(deferredPrompt));
}

export function onInstallAvailability(callback) {
  listeners.add(callback);
  callback(deferredPrompt);
  return () => listeners.delete(callback);
}

export function setupInstallPrompt() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    emit();
  });
}

export async function promptInstall() {
  if (!deferredPrompt) return { installed: false, reason: 'unsupported' };
  const event = deferredPrompt;
  deferredPrompt = null;
  emit();
  try {
    event.prompt();
    const choice = await event.userChoice;
    return { installed: choice?.outcome === 'accepted', reason: choice?.outcome || 'dismissed' };
  } catch (error) {
    return { installed: false, reason: error?.message || 'failed' };
  }
}

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}
