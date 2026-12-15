import { artworkUrl } from './cover.js';

// Warna UI mengikuti sampul (thumbnail) lagu — seperti YouTube Music.
// Sampul digambar ke canvas kecil lalu dirata-rata untuk mendapat tint,
// sehingga latar pemutar & halaman artis terasa menyatu dengan gambarnya.
const cache = new Map();

function hashTint(seed) {
  const text = String(seed || 'rikimusicfy');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % 360;
  }
  return { h: hash, s: 34, l: 30 };
}

function rgbToHsl(r, g, b) {
  const rn = r / 255; const gn = g / 255; const bn = b / 255;
  const max = Math.max(rn, gn, bn); const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0; let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function tintFromHsl({ h, s, l }) {
  // Dipakai sebagai variabel CSS: --tint (warna utama) dan --tint-deep.
  const sat = Math.min(80, Math.max(18, s));
  const light = Math.min(58, Math.max(22, l));
  return {
    tint: `hsl(${h} ${sat}% ${light}%)`,
    tintSoft: `hsl(${h} ${Math.min(70, sat + 8)}% ${Math.min(72, light + 22)}%)`,
    tintDeep: `hsl(${h} ${Math.max(20, sat - 6)}% ${Math.max(10, Math.round(light * 0.45))}%)`,
    raw: { h, s, l },
  };
}

export function tintFromString(seed) {
  return tintFromHsl(hashTint(seed));
}

// Reuse decoded image pixels for compact cards: no extra fetch, no eager load
// of off-screen covers, and no continuous animation after an image is ready.
export function tintFromLoadedImage(image) {
  const key = image?.getAttribute?.('src') || image?.src || '';
  if (cache.has(key)) return cache.get(key);
  const fallback = tintFromString(key);
  try {
    const size = 20;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    let r = 0; let g = 0; let b = 0; let weight = 0;
    for (let index = 0; index < data.length; index += 4) {
      const alpha = data[index + 3] / 255;
      if (alpha < 0.5) continue;
      const max = Math.max(data[index], data[index + 1], data[index + 2]);
      const min = Math.min(data[index], data[index + 1], data[index + 2]);
      const saturation = max === 0 ? 0 : (max - min) / max;
      // Piksel berwarna (bukan hitam/putih) diberi bobot lebih.
      const w = 0.35 + saturation;
      r += data[index] * w; g += data[index + 1] * w; b += data[index + 2] * w; weight += w;
    }
    if (!weight) return fallback;
    const hsl = rgbToHsl(r / weight, g / weight, b / weight);
    const tint = tintFromHsl(hsl);
    cache.set(key, tint);
    return tint;
  } catch { return fallback; }
}

                                                                          
export function tintFromImage(url) {
  const key = String(url || '');
  if (!key) return Promise.resolve(tintFromString('rikimusicfy'));
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  return new Promise((resolve) => {
    const fallback = tintFromString(key);
    const finish = (value) => { cache.set(key, value); resolve(value); };
    if (typeof document === 'undefined') { finish(fallback); return; }
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => finish(tintFromLoadedImage(image));
    image.onerror = () => finish(fallback);
    image.src = artworkUrl(key);
  });
}

                                                                    
export function applyTint(element, tint) {
  if (!element || !tint) return;
  element.style.setProperty('--tint', tint.tint);
  element.style.setProperty('--tint-soft', tint.tintSoft);
  element.style.setProperty('--tint-deep', tint.tintDeep);
}
