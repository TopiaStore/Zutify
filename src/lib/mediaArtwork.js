import { artworkUrl } from './cover.js';

// Android notification surfaces may contain rectangular covers instead of
// applying object-fit: cover. Send real, square pixels, not a false size label.
export function squareCrop(width, height) {
  if (!(width > 0 && height > 0)) throw new Error('INVALID_ARTWORK_SIZE');
  const size = Math.min(width, height);
  return { x: (width - size) / 2, y: (height - size) / 2, size };
}
// The OS controls the notification layout. Give it actual current-song pixels:
// a sharp thumbnail on a blurred version of the same cover, never the app logo.
export function drawMediaArtwork(ctx, image, size) {
  const crop = squareCrop(image.naturalWidth, image.naturalHeight);
  const overscan = Math.round(size * .1), inset = Math.round(size * .08);
  ctx.save();
  ctx.fillStyle = '#17171b';ctx.fillRect(0, 0, size, size);
  ctx.filter = `blur(${Math.round(size * .045)}px) saturate(1.2)`;
  ctx.drawImage(image, crop.x, crop.y, crop.size, crop.size, -overscan, -overscan, size + 2 * overscan, size + 2 * overscan);
  ctx.filter = 'none';
  ctx.fillStyle = 'rgba(0,0,0,.24)';ctx.fillRect(0, 0, size, size);
  ctx.shadowColor = 'rgba(0,0,0,.35)';ctx.shadowBlur = Math.round(size * .04);
  ctx.drawImage(image, crop.x, crop.y, crop.size, crop.size, inset, inset, size - 2 * inset, size - 2 * inset);
  ctx.restore();
}
const cache = new Map();
export async function mediaArtwork(source, size = 800) {
  const src = artworkUrl(source || '/assets/music-cover.svg');
  const key = `${src}|${size}`;
  if (cache.has(key)) return cache.get(key);
  const job = new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const timeout = setTimeout(() => reject(new Error('ARTWORK_TIMEOUT')), 9000);
    image.onload = () => {
      clearTimeout(timeout);
      try {
        const canvas = document.createElement('canvas');canvas.width = size;canvas.height = size;
        const ctx = canvas.getContext('2d');if (!ctx) throw new Error('CANVAS_UNAVAILABLE');
        drawMediaArtwork(ctx, image, size);
        resolve([{ src: canvas.toDataURL('image/jpeg', .94), sizes: `${size}x${size}`, type: 'image/jpeg' }]);
      } catch (error) { reject(error); }
    };
    image.onerror = () => { clearTimeout(timeout);reject(new Error('ARTWORK_UNAVAILABLE')); };
    image.src = src;
  });
  cache.set(key, job);
  if (cache.size > 8) cache.delete(cache.keys().next().value);
  try { return await job; } catch (error) { cache.delete(key);throw error; }
}
