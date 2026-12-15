const TECHNICAL_LEAK_RE = /\b(?:GEMINI_API_KEY|DEEPL_API_KEY|ASSEMBLYAI_API_KEY|YOUTUBE_COOKIES|YT_COOKIE|AUDIO_EXTRACTOR_URL|AUDIO_EXTRACTOR_INSECURE|AUDIO_SAVETUBE|SERVER_APP_SECRET|FIREBASE_[A-Z_]+|TURNSTILE_[A-Z_]+|SyntaxError|TypeError|ReferenceError|RangeError|URIError|DOMException|AbortError|QuotaExceededError|NetworkError|Unexpected token|not valid JSON|JSON\.parse|Cannot read propert|undefined is not|null is not|ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|ERR_[A-Z_]+|Savetube|InnerTube|AssemblyAI|DeepL|Cloudflare|Firebase|WebCrypto|IndexedDB|ECDSA|JWK|CSRF|CORS|iframe|endpoint|deployment|payload|upstream)\b/i;

const HTTP_CODE_RE = /\bHTTP\s*\d{3}\b|\(\s*(?:4\d\d|5\d\d)\s*\)|\bstatus(?:\s+code)?\s+(?:4\d\d|5\d\d)\b/i;

const NETWORK_FAIL_RE = /failed to fetch|load failed|network\s*error|network request failed|fetch failed|err_internet_disconnected|err_network|socket hang up/i;

const TIMEOUT_RE = /\b(?:timed?\s*out|timeout|aborted|abort|batas waktu|terlalu lama)\b/i;

const QUOTA_RE = /\bquota\b|quotaexceeded|storage full|ns_error_dom_quota_reached/i;

const STORAGE_BLOCKED_RE = /securityerror|access is denied|storage.*disabled|indexeddb.*blocked/i;

const SERVER_JARGON_MAP = [
  [/Layanan sumber belum dapat merespons/i, 'Layanan musik sedang sibuk sebentar. Silakan coba lagi.'],
  [/Penyedia untuk fitur ini belum dikonfigurasi/i, 'Fitur ini sedang disiapkan dan belum tersedia sekarang.'],
  [/API belum dipasang pada deployment ini/i, 'Fitur ini sedang tidak tersedia untuk sementara. Coba lagi nanti.'],
  [/Respons API tidak valid/i, 'Data belum berhasil dimuat. Silakan coba lagi sebentar.'],
  [/Gunakan metode (?:POST|GET)/i, 'Permintaan belum berhasil diproses. Muat ulang halaman lalu coba lagi.'],
  [/Gunakan permintaan JSON/i, 'Permintaan belum berhasil diproses. Muat ulang halaman lalu coba lagi.'],
  [/Method not allowed/i, 'Permintaan belum berhasil diproses. Muat ulang halaman lalu coba lagi.'],
  [/Parameter \w+ (?:wajib diisi|diperlukan)/i, 'Data pencarian atau lagu belum lengkap. Silakan coba lagi.'],
  [/Tiket audio tidak sah atau sudah kedaluwarsa/i, 'Sesi putar lagu sudah habis. Ketuk Putar sekali lagi untuk melanjutkan.'],
  [/Sumber audio belum dikonfigurasi/i, 'Layanan pemutar online sedang disiapkan. Lagu koleksi bawaan tetap bisa diputar.'],
  [/Browser memblokir jendela|pop-?up/i, 'Jendela masuk tertahan oleh browser. Izinkan pop-up lalu coba lagi, atau masuk memakai email.'],
];

   
                                                                              
                                                               
   
export function friendlyError(error, fallback = 'Terjadi kendala sebentar. Silakan coba lagi.') {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Tidak ada internet. Periksa sambungan lalu coba lagi.';
  }
  if (!error) return fallback;

  const raw = typeof error === 'string'
    ? error.trim()
    : String(error?.message || error?.error || '').trim();
  const code = typeof error === 'object' && error ? String(error.code || '') : '';
  const name = typeof error === 'object' && error ? String(error.name || '') : '';
  const status = typeof error === 'object' && error ? Number(error.status) || 0 : 0;

  // Pertahankan string pengujian eksplisit bila diawali penanda Fixture:
  if (/^Fixture:/i.test(raw)) return raw;

  if (code === 'OFFLINE' || (!status && NETWORK_FAIL_RE.test(raw)) || name === 'TypeError' && /fetch|network|load/i.test(raw)) {
    return 'Koneksi internet sedang tidak stabil. Periksa jaringanmu lalu coba lagi.';
  }

  if (name === 'QuotaExceededError' || QUOTA_RE.test(raw)) {
    return 'Ruang penyimpanan di perangkatmu penuh. Kosongkan sedikit ruang lalu coba lagi.';
  }

  if (name === 'SecurityError' || STORAGE_BLOCKED_RE.test(raw)) {
    return 'Pengaturan privasi browser membatasi penyimpanan. Coba buka di jendela browser biasa.';
  }

  if (code === 'AUTH_REQUIRED' || status === 401 && !raw) {
    return 'Sesi masukmu sudah berakhir. Silakan masuk lagi untuk melanjutkan.';
  }

  if (/^AUTH_DEVICE_/.test(code)) {
    return 'Demi keamanan akunmu, silakan masuk sekali lagi di perangkat ini.';
  }

  if (code === 'AUTH_CSRF_FAILED') {
    return 'Sesi formulir berubah karena halaman terlalu lama dibuka. Silakan coba sekali lagi.';
  }

  if (code === 'AUTH_ORIGIN_DENIED' || code === 'CROSS_ORIGIN_DENIED') {
    return 'Alamat halaman berubah. Silakan muat ulang halaman lalu coba lagi.';
  }

  if (status === 429 || /(?:RATE_LIMITED|PROVIDER_LIMITED)/.test(code)) {
    return 'Terlalu banyak permintaan dalam waktu singkat. Tunggu sebentar lalu coba lagi.';
  }

  if (name === 'AbortError' || code === 'TIMEOUT' || code === 'DEADLINE_EXCEEDED' || code === 'UPSTREAM_TIMEOUT') {
    if (raw && !TECHNICAL_LEAK_RE.test(raw) && !HTTP_CODE_RE.test(raw) && !/^[A-Za-z0-9_.:/\s-]+$/.test(raw)) {
      return raw;
    }
    return 'Waktu tunggu habis karena koneksi atau layanan sedang lambat. Silakan coba lagi.';
  }

  for (const [pattern, replacement] of SERVER_JARGON_MAP) {
    if (pattern.test(raw)) return replacement;
  }

  if (!raw || raw === 'no' || raw === 'no canvas' || raw === '[object Object]') {
    return fallback;
  }

  // Jika pesan masih mengandung istilah kode/server/HTTP/bahasa Inggris teknis murni:
  if (TECHNICAL_LEAK_RE.test(raw) || HTTP_CODE_RE.test(raw)) {
    if (TIMEOUT_RE.test(raw)) {
      return 'Waktu tunggu habis karena layanan sedang sibuk. Silakan coba lagi sebentar.';
    }
    if (status === 404) return fallback;
    if (status >= 500) return 'Layanan sedang sibuk sebentar. Tunggu beberapa saat lalu coba lagi.';
    return fallback;
  }

  // Deteksi pesan exception bahasa Inggris mentah dari runtime JS/browser
  if (/^(?:Error|Failed|Cannot|Unable|Invalid|Unexpected|Request|Response|Upstream|Timeout|Method not allowed|Internal Server Error)\b/i.test(raw)) {
    return fallback;
  }

  return raw;
}

export default friendlyError;
