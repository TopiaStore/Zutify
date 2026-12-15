// Only same-origin requests. The client never stores or sends provider keys.
import { proofHeaders, resyncDeviceClock, syncDeviceClock } from './deviceKey.js';

const DEVICE_CODES = new Set(['AUTH_REQUIRED', 'AUTH_DEVICE_REQUIRED', 'AUTH_DEVICE_PROOF_REQUIRED', 'AUTH_DEVICE_PROOF_INVALID', 'AUTH_DEVICE_PROOF_STALE']);
export class ApiError extends Error {
  constructor(message, { status = 0, code = '', retryable = false, retryAfter = 0 } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.retryAfter = retryAfter;
  }
}
async function request(path, init = {}, attempt = 0) {
  // These APIs are network-only. Fail predictably when the browser already
  // knows it is offline; downloaded audio and the app shell are stored locally.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError('Tidak ada internet. Musik yang sudah diunduh tetap bisa diputar.', { code: 'OFFLINE' });
  }
  const checkCancelled = () => { if (init.signal?.aborted) throw new DOMException('Request cancelled', 'AbortError'); };
  checkCancelled();
  // Setiap permintaan ditandatangani kunci perangkat (lihat deviceKey.js).
  const proof = await proofHeaders(init.method || 'GET', path, typeof init.body === 'string' ? init.body : undefined);
  checkCancelled();
  const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...init, headers: { Accept: 'application/json', ...(init.headers || {}), ...proof } });
  const data = await response.json().catch(() => null);
  syncDeviceClock(data?.now);
  checkCancelled();
  if (!response.ok || data?.status === false) {
    // Jam perangkat meleset → samakan dengan jam server lalu ulangi sekali.
    if (data?.code === 'AUTH_DEVICE_PROOF_STALE' && attempt === 0) { if (!Number.isFinite(data?.now)) await resyncDeviceClock(); return request(path, init, 1); }
    if (DEVICE_CODES.has(data?.code) && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('rikimusicfy:auth-required'));
    }
    const fallbackMessage = response.status === 404 && !data
      ? 'Fitur ini sedang tidak tersedia sementara. Coba lagi nanti.'
      : response.status === 429
        ? 'Terlalu banyak percobaan dalam waktu singkat. Tunggu sebentar lalu coba lagi.'
        : response.status >= 500
          ? 'Layanan sedang sibuk sebentar. Silakan coba lagi.'
          : 'Permintaan belum berhasil diproses. Periksa koneksi internetmu lalu coba lagi.';
    const message = data?.message || data?.error || fallbackMessage;
    const retryHeader = response.headers?.get('Retry-After');
    const retryNumber = Number(retryHeader);
    const retryDate = retryHeader && Number.isNaN(retryNumber) ? Date.parse(retryHeader) : NaN;
    const retryAfter = retryHeader ? (Number.isFinite(retryNumber) ? retryNumber : Number.isFinite(retryDate) ? Math.max(0, (retryDate - Date.now()) / 1000) : 0) : 0;
    throw new ApiError(message, { status: response.status, code: data?.code || '', retryable: data?.retryable === true, retryAfter });
  }
  if (!data) throw new ApiError('Data belum berhasil dimuat. Silakan coba lagi sebentar.', { status: response.status, code: 'INVALID_RESPONSE' });
  return data;
}

function assertRoute(route) {
  if (!/^[a-z0-9-]+$/.test(route)) throw new Error('Invalid API route');
}

export async function getApi(route, params = {}, { signal } = {}) {
  assertRoute(route);
  // Some mobile browsers implement URLSearchParams but not its newer `size`
  // getter. Checking that getter silently dropped v/query/id on those phones,
  // causing /ytplay to return BAD_QUERY. Serialize first; strings work there.
  const query = new URLSearchParams(params).toString();
  return request(`/api/${route}${query ? `?${query}` : ''}`, { signal });
}

export async function postApi(route, body = {}, { signal } = {}) {
  assertRoute(route);
  return request(`/api/${route}`, {
    signal,
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}
