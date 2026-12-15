// Account namespaces prevent accidental cross-account display on a shared
// browser. This is local storage separation, NOT encryption or cloud sync.
// The owner may explicitly COPY legacy device data; originals are never deleted.
let account = '';
const legacyPrefixes = ['soft-sound-'];
const legacyKeys = new Set(['rikimusicfy-features', 'rikimusicfy-listening-v1', 'rikimusicfy-collections-v1', 'rikimusicfy-download-manifest-v1', 'rikimusicfy-profile-v1']);
const marker = '__account-initialized';
function storage() {
  const value = globalThis.localStorage || globalThis.window?.localStorage;
  if (!value) throw new Error('Penyimpanan perangkat tidak tersedia.');
  return value;
}
export function configureAccountStorage(uid = '') {
  if (typeof uid !== 'string' || uid.length > 128) throw new Error('Identitas akun tidak valid.');
  // Call only before App mounts; on account change/logout the whole page is
  // reloaded, draining the former audio/history scope before changing it.
  account = uid;
}
export const accountPrefix = () => account ? `rikimusicfy-user:${encodeURIComponent(account)}:` : '';
export const accountKey = key => `${accountPrefix()}${key}`;
export const accountDatabase = name => account ? `${name}--user-${encodeURIComponent(account)}` : name;
function changed(key) {
  if (typeof globalThis.window?.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') window.dispatchEvent(new CustomEvent('rikimusicfy:account-storage', { detail: { key } }));
}
export const appStorage = {
  getItem: key => storage().getItem(accountKey(key)),
  setItem: (key, value) => { const target = accountKey(key), data = String(value), old = storage().getItem(target);storage().setItem(target, data);if (old !== data) changed(key); },
  removeItem: key => { const target = accountKey(key), old = storage().getItem(target);storage().removeItem(target);if (old !== null) changed(key); },
};
export function clearAccountKeys(prefix) {
  const target = accountKey(prefix), value = storage();
  for (let i = value.length - 1; i >= 0; i--) {
    const key = value.key(i);
    if (key?.startsWith(target)) value.removeItem(key);
  }
}
export const isLegacyKey = key => legacyKeys.has(key) || legacyPrefixes.some(prefix => key.startsWith(prefix));
function legacyEntries() {
  const value = storage(), entries = [];
  for (let index = 0; index < value.length; index++) {
    const key = value.key(index);
    if (key && isLegacyKey(key)) entries.push([key, value.getItem(key)]);
  }
  return entries;
}
function openDatabase(name, create = false, store = 'tracks') {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { resolve(null);return; }
    let absent = false;
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      if (!create) { absent = true;request.transaction.abort(); }
      else if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store, { keyPath: store === 'state' ? 'key' : 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => absent ? resolve(null) : reject(new Error('Data lama belum bisa dibaca. Tutup tab lama lalu coba lagi.'));
    request.onblocked = () => reject(new Error('Tutup tab Zutify lain sebelum menghubungkan data lama.'));
  });
}
async function readAll(name, store) {
  const db = await openDatabase(name);
  if (!db) return [];
  try {
    if (!db.objectStoreNames.contains(store)) return [];
    return await new Promise((resolve, reject) => {
      const request = db.transaction(store).objectStore(store).getAll();
      request.onsuccess = () => resolve(request.result);request.onerror = () => reject(new Error('Data lama belum dapat dibaca.'));
    });
  } finally { db.close(); }
}
async function registry(uid, claim = false, done = false) {
  const db = await openDatabase('rikimusicfy-account-import', true, 'state');
  if (!db) {
    if (claim) throw new Error('Impor data lama memerlukan IndexedDB. Data asli tetap aman; Anda bisa mulai tanpa impor.');
    return null;
  }
  try {
    return await new Promise((resolve, reject) => {
      let owner = null;
      const transaction = db.transaction('state', claim ? 'readwrite' : 'readonly'), store = transaction.objectStore('state');
      const request = store.get('legacy-owner');
      request.onsuccess = () => {
        owner = request.result || null;
        if (claim && (!owner || owner.uid === uid)) {
          owner = { key: 'legacy-owner', uid, done };store.put(owner);
        }
      };
      transaction.oncomplete = () => resolve(owner);
      transaction.onabort = transaction.onerror = () => reject(new Error('Data lama belum bisa dihubungkan. Coba lagi.'));
    });
  } finally { db.close(); }
}
function assertScope(uid) {
  if (!uid || uid !== account) throw new Error('Akun berubah. Muat ulang sebelum melanjutkan.');
}
export async function needsLegacyChoice(uid) {
  assertScope(uid);
  if (appStorage.getItem(marker) === '1') return false;
  const owner = await registry(uid);
  if (owner && owner.uid !== uid) { appStorage.setItem(marker, '1');return false; }
  const found = legacyEntries().length > 0 ||
    (await readAll('rikimusicfy-offline', 'tracks')).length > 0 ||
    (await readAll('rikimusicfy-personal-visuals', 'videos')).length > 0;
  if (!found) appStorage.setItem(marker, '1');
  return found;
}
export function skipLegacyCopy(uid) { assertScope(uid);appStorage.setItem(marker, '1'); }
async function copyDatabase(source, store) {
  const records = await readAll(source, store);
  if (!records.length) return 0;
  const target = await openDatabase(accountDatabase(source), true, store);
  if (!target) throw new Error('Penyimpanan akun belum tersedia. Data asli tidak dihapus.');
  try {
    await new Promise((resolve, reject) => {
      const transaction = target.transaction(store, 'readwrite'), object = transaction.objectStore(store);
      for (const record of records) {
        const request = object.get(record.id);
        request.onsuccess = () => { if (!request.result) object.put(record); };
      }
      transaction.oncomplete = resolve;
      transaction.onerror = transaction.onabort = () => reject(new Error('Ruang perangkat tidak cukup untuk menyalin data. Data asli tetap aman.'));
    });
  } finally { target.close(); }
  return records.length;
}
export async function copyLegacyToAccount(uid) {
  assertScope(uid);
  const owner = await registry(uid, true);
  if (owner.uid !== uid) throw new Error('Data lama sudah dihubungkan ke akun lain di perangkat ini.');
  const entries = legacyEntries();
  for (const [key, value] of entries) if (appStorage.getItem(key) === null) appStorage.setItem(key, value);
  const audio = await copyDatabase('rikimusicfy-offline', 'tracks');
  const videos = await copyDatabase('rikimusicfy-personal-visuals', 'videos');
  await registry(uid, true, true);appStorage.setItem(marker, '1');
  return { keys: entries.length, audio, videos };
}
