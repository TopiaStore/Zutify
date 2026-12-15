// Geometry and glass pixels adapted from the owner's uploads/button.html.
// Pure helpers: no DOM, timers, navigation, external requests or auto-demo.
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
export type LiquidRect = { left: number; top: number; width: number; height: number };
export function liquidGeometry(width: number, height: number, padding: number, count: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 60 || height < 20 || !Number.isInteger(count) || count < 1) return null;
  const inset = 4, pad = clamp(padding, 0, width / 4), slot = (width - 2 * pad) / count;
  // Fit the full lens at every tab centre, including the first and last.
  // The original oversized (+10px) lens cannot satisfy strict containment.
  const maxWidth = Math.max(1, Math.floor(Math.min(width - 2 * inset, slot + 2 * pad - 2 * inset)));
  const lensHeight = Math.max(1, Math.floor(Math.min(height - 2 * inset, maxWidth)));
  const lensWidth = Math.max(lensHeight, Math.min(maxWidth, Math.round(slot * 1.45)));
  const origin = pad + slot / 2;
  return { pad, slot, inset, lensHeight, lensWidth, minX: inset + lensWidth / 2 - origin, maxX: width - inset - lensWidth / 2 - origin, maxY: (height - 2 * inset - lensHeight) / 2, lastTabX: (count - 1) * slot };
}
export type LiquidGeometry = NonNullable<ReturnType<typeof liquidGeometry>>;
export function tabAt(clientX: number, left: number, pad: number, slot: number, count: number) {
  return clamp(Math.floor((clientX - left - pad) / Math.max(1, slot)), 0, Math.max(0, count - 1));
}
export function pointerPosition(clientX: number, clientY: number, rect: LiquidRect, geometry: LiquidGeometry) {
  return { x: clamp(clientX - rect.left - geometry.pad - geometry.slot / 2, geometry.minX, geometry.maxX), y: geometry.maxY === 0 ? 0 : clamp(clientY - rect.top - rect.height / 2, -geometry.maxY, geometry.maxY) };
}
export function insideCapsule(clientX: number, clientY: number, rect: LiquidRect) {
  if (![clientX, clientY, rect.left, rect.top, rect.width, rect.height].every(Number.isFinite) || rect.width <= 0 || rect.height <= 0) return false;
  const x = clientX - rect.left, y = clientY - rect.top;
  if (x < 0 || y < 0 || x > rect.width || y > rect.height) return false;
  const r = Math.min(rect.width, rect.height) / 2;
  const dx = x - clamp(x, r, rect.width - r), dy = y - clamp(y, r, rect.height - r);
  return dx * dx + dy * dy <= r * r + 1e-6;
}
// Monotonic decorative glide: no overshoot and no delayed navigation.
export function glidePosition(from: number, to: number, elapsed: number, duration = 260) {
  const t = clamp(elapsed / Math.max(1, duration), 0, 1);
  return from + (to - from) * (1 - (1 - t) ** 3);
}
export function tabTint(x: number, slot: number, index: number) {
  const distance = Math.abs(x - index * slot) / Math.max(1, slot);
  const t = clamp((.78 - distance) / (.78 - .22), 0, 1);
  return t * t * (3 - 2 * t);
}
// Capsule-normal displacement map from the supplied design. Only generated
// on first interaction, at a bounded DPR, when refraction can actually run.
export function displacementPixels(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 1024 || height > 512) throw new Error('Invalid liquid map dimensions');
  const data = new Uint8ClampedArray(width * height * 4);
  const radius = Math.min(width, height) / 2, band = Math.max(2, radius * .55);
  const cx = width / 2, cy = height / 2, hw = Math.max(1, cx), hh = Math.max(1, cy);
  for (let y = 0; y < height; y++) {
    for (let col = 0; col < width; col++) {
      const px = col + .5, py = y + .5;
      const qx = Math.min(Math.max(px, radius), Math.max(radius, width - radius));
      let vx = px - qx, vy = py - radius, distance = Math.hypot(vx, vy);
      if (distance < 1e-6) { vx = 0;vy = -1;distance = 1; }
      const edge = Math.max(0, radius - distance), crown = Math.pow(clamp(1 - edge / band, 0, 1), 2.4);
      const dx = clamp(-vx / distance * crown * .95 - (px - cx) / hw * .06, -1, 1);
      const dy = clamp(-vy / distance * crown * .95 - (py - cy) / hh * .06, -1, 1);
      const at = (y * width + col) * 4;
      data[at] = (128 + 127 * dx) | 0;data[at + 1] = (128 + 127 * dy) | 0;data[at + 2] = 128;data[at + 3] = 255;
    }
  }
  return data;
}
