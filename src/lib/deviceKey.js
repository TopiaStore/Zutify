// Kunci perangkat (anti-scraping).
//
// Browser membuat pasangan kunci ECDSA P-256 yang tidak bisa diekspor
// (`extractable: false`) dan menyimpannya di IndexedDB. Kunci publik dikirim
// saat login dan diikat ke sesi di server; setiap permintaan API membawa
// header `X-RM-Proof` (JWS ES256 atas metode + path/query + waktu + nonce +
// hash isi). Cookie sesi yang disalin keluar dari browser ini tidak bisa
// dipakai karena kunci privatnya tidak pernah bisa dibaca skrip mana pun.
const DB_NAME = 'rikimusicfy-device';
const STORE = 'keys';
const RECORD = 'primary';
let pairPromise = null;

const subtle = () => (typeof crypto !== 'undefined' && crypto.subtle) || null;
export function deviceKeySupported() {
  return Boolean(subtle()) && typeof indexedDB !== 'undefined' && (typeof isSecureContext === 'undefined' || isSecureContext);
}
function openDb() {
  return new Promise((resolve, reject) => {
    let request;
    try { request = indexedDB.open(DB_NAME, 1); } catch (error) { reject(error); return; }
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('indexeddb'));
    request.onblocked = () => reject(new Error('indexeddb-blocked'));
  });
}
async function withStore(mode, work) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode), store = tx.objectStore(STORE);
      let result;
      try { result = work(store); } catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
      tx.onerror = () => reject(tx.error || new Error('indexeddb-tx'));
      tx.onabort = () => reject(tx.error || new Error('indexeddb-abort'));
    });
  } finally { db.close(); }
}
const validPair = (value) => Boolean(value && value.privateKey && value.publicKey && value.privateKey.type === 'private' && value.privateKey.extractable === false);
async function generate() {
  return subtle().generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
}
                                                                   
export function deviceKeyPair() {
  if (!deviceKeySupported()) return Promise.reject(new Error('DEVICE_KEY_UNSUPPORTED'));
  pairPromise ||= (async () => {
    let stored = null;
    try { stored = await withStore('readonly', (store) => store.get(RECORD)); } catch { stored = null; }
    if (validPair(stored)) return stored;
    const pair = await generate();
    try { await withStore('readwrite', (store) => store.put(pair, RECORD)); } catch {                                                           }
    return pair;
  })().catch((error) => { pairPromise = null; throw error; });
  return pairPromise;
}
                                                   
export async function devicePublicKey() {
  const { publicKey } = await deviceKeyPair();
  const jwk = await subtle().exportKey('jwk', publicKey);
  return { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
}
const encoder = new TextEncoder();
function b64url(input) {
  const bytes = typeof input === 'string' ? encoder.encode(input) : new Uint8Array(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
                                                                        
export function canonicalTarget(input) {
  const url = new URL(String(input || '/'), typeof location !== 'undefined' ? location.origin : 'http://rm.local');
  const pairs = [...url.searchParams.entries()].filter(([key]) => key !== 'path').sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  const query = pairs.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
  return url.pathname + (query ? `?${query}` : '');
}
// Jam perangkat bisa meleset; bukti memakai jam server (offset dari bootstrap)
// dan disimpan agar muat ulang halaman langsung memakai jam yang selaras.
const CLOCK_KEY = 'rikimusicfy-device-clock';
const MAX_CLOCK_OFFSET = 365 * 24 * 60 * 60 * 1000;
function readStoredOffset() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CLOCK_KEY) : null;
    const parsed = raw === null ? NaN : Number(raw);
    return Number.isFinite(parsed) && Math.abs(parsed) <= MAX_CLOCK_OFFSET ? parsed : 0;
  } catch { return 0; }
}
let clockOffset = readStoredOffset();
export function syncDeviceClock(serverNow) {
  if (Number.isFinite(serverNow) && serverNow > 0) {
    const next = Math.round(serverNow - Date.now());
    if (Math.abs(next) <= MAX_CLOCK_OFFSET) {
      clockOffset = next;
      try { if (typeof localStorage !== 'undefined') localStorage.setItem(CLOCK_KEY, String(next)); } catch {                            }
    }
  }
}
export async function resyncDeviceClock() {
  try { const r = await fetch('/api/auth/bootstrap', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }); const d = await r.json(); syncDeviceClock(d?.now); } catch {                           }
}
                                                     
export async function deviceProof(method, url, body) {
  const { privateKey } = await deviceKeyPair();
  const header = b64url(JSON.stringify({ alg: 'ES256', typ: 'rm-proof+jwt' }));
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const payload = { htm: String(method || 'GET').toUpperCase(), htu: canonicalTarget(url), iat: Math.floor((Date.now() + clockOffset) / 1000), jti: nonce };
  if (typeof body === 'string' && body.length) payload.bh = b64url(await subtle().digest('SHA-256', encoder.encode(body)));
  const signingInput = `${header}.${b64url(JSON.stringify(payload))}`;
  const signature = await subtle().sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, encoder.encode(signingInput));
  return `${signingInput}.${b64url(signature)}`;
}
                                                                               
export async function proofHeaders(method, url, body) {
  if (!deviceKeySupported()) return {};
  try { return { 'X-RM-Proof': await deviceProof(method, url, body) }; }
  catch {
    try { return { 'X-RM-Proof': await deviceProof(method, url, body) }; } catch { return {}; }
  }
}
