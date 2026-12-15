import { proofHeaders, devicePublicKey, deviceKeySupported, syncDeviceClock, resyncDeviceClock } from '../lib/deviceKey.js';

export async function authRequest(route, { body, csrfToken, signal } = {}, attempt = 0) {
  // Don't create a needless failed network request (or console error) when
  // the browser already knows it is offline. Session policy is handled below.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Tidak ada internet. Sambungkan kembali untuk memeriksa login.');
  if (!['bootstrap', 'login', 'register', 'google', 'password', 'logout'].includes(route)) throw new Error('Invalid auth route');
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 35000);
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    // Login/daftar/Google mendaftarkan kunci publik perangkat ke sesi baru.
    let payload = body;
    // Browser tanpa WebCrypto/IndexedDB mengirim apa adanya; server yang
    // menolak dengan pesan AUTH_DEVICE_REQUIRED.
    if (body && ['login', 'register', 'google'].includes(route) && deviceKeySupported()) {
      try { payload = { ...body, deviceKey: await devicePublicKey() }; } catch { payload = body; }
    }
    const serialized = payload ? JSON.stringify(payload) : undefined;
    const path = `/api/auth/${route}`;
    const proof = await proofHeaders(payload ? 'POST' : 'GET', path, serialized);
    // public/boot.js may already be fetching bootstrap in parallel with the
    // bundle download (LCP win on mobile). It is unproven (no device header),
    // so it is used only once, only for the first plain bootstrap, and only
    // when this device sends no proof anyway.
    let preflight = null;
    if (typeof window !== 'undefined' && window.__rmBootFetch) {
      preflight = window.__rmBootFetch;
      delete window.__rmBootFetch;
    }
    const canUsePreflight = preflight && route === 'bootstrap' && !payload && !signal && attempt === 0 && !proof['X-RM-Proof'];
    let response = null;
    if (canUsePreflight) {
      try { response = await preflight; } catch { response = null; }
    }
    if (!response) response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
      headers: { Accept: 'application/json', ...proof, ...(payload ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken || '' } : {}) },
      ...(payload ? { method: 'POST', body: serialized } : {}),
    });
    const data = await response.json().catch(() => null);
    syncDeviceClock(data?.now);
    // Jam perangkat meleset pada bootstrap (HTTP 200 authenticated:false) atau
    // rute terproteksi (HTTP 401): selaraskan jam server lalu ulangi sekali
    // agar sesi aktif tidak pernah dianggap keluar.
    if (attempt === 0 && !signal?.aborted && (
      data?.code === 'AUTH_DEVICE_PROOF_STALE' ||
      (route === 'bootstrap' && data?.code === 'AUTH_DEVICE_PROOF_REQUIRED' && !proof['X-RM-Proof'] && deviceKeySupported())
    )) {
      if (!Number.isFinite(data?.now) && data?.code === 'AUTH_DEVICE_PROOF_STALE') await resyncDeviceClock();
      return await authRequest(route, { body, csrfToken, signal }, 1);
    }
    if (!response.ok || data?.status !== true) {
      const error = new Error(data?.message || 'Layanan masuk belum dapat dijangkau. Coba lagi.');
      error.code = data?.code;throw error;
    }
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Pemeriksaan login terlalu lama. Periksa internet lalu coba lagi.');
    throw error;
  } finally { clearTimeout(timer);signal?.removeEventListener('abort', abort); }
}
