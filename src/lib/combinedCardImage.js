import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';
import { canvasOf, cover, loadArtwork, toPng, wrapText } from './shareImage.js';

const artworkPromiseCache = new Map();
const artworkResolvedCache = new Map();
const paletteWeakCache = new WeakMap();
const blurredCoverWeakCache = new WeakMap();

let brandLogoPromise = null;
let brandLogoResolved = null;

function loadRawImage(url) {
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 5000);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = url;
  });
}

export function getCachedArtworkSync(src) {
  if (!src) return null;
  return artworkResolvedCache.get(String(src)) ?? undefined;
}

export function loadCachedArtwork(src) {
  if (!src) return Promise.resolve(null);
  const key = String(src);
  if (artworkResolvedCache.has(key)) {
    return Promise.resolve(artworkResolvedCache.get(key));
  }
  if (artworkPromiseCache.has(key)) return artworkPromiseCache.get(key);

  const promise = loadArtwork(key).then(img => {
    artworkPromiseCache.delete(key);
    if (img) {
      if (artworkResolvedCache.size > 24) {
        const oldest = artworkResolvedCache.keys().next().value;
        artworkResolvedCache.delete(oldest);
      }
      artworkResolvedCache.set(key, img);
    }
    return img || null;
  });
  artworkPromiseCache.set(key, promise);
  return promise;
}

export function getBrandLogoSync() {
  return brandLogoResolved;
}

export function loadBrandLogo() {
  if (brandLogoResolved) return Promise.resolve(brandLogoResolved);
  if (!brandLogoPromise) {
    brandLogoPromise = (async () => {
      for (const candidate of [
        '/assets/brand/zutify-v1.webp',
        '/icons/zutify-v1-192.png',
        '/icons/zutify-logo.png'
      ]) {
        const img = await loadRawImage(candidate);
        if (img) {
          brandLogoResolved = img;
          return img;
        }
      }
      return null;
    })();
  }
  return brandLogoPromise;
}

export const CARD_SIZES = {
  story: { label: 'Portrait 9:16', sub: 'Story / Reels', width: 1080, height: 1920 },
  landscape: { label: 'Landscape 16:9', sub: 'Wide / Desktop', width: 1920, height: 1080 },
  square: { label: 'Square 1:1', sub: 'Feed / Post', width: 1080, height: 1080 }
};

export const VINYL_THEMES = {
  auto: { id: 'auto', label: 'Otomatis Cover', swatch: 'conic-gradient(from 45deg, #7a9626, #eef497, #2568a8, #c86d25, #7a9626)' },
  matcha: { id: 'matcha', label: 'Matcha Forest', bg: '#171a0d', vinyl: '#7a9626', accent: '#eef497', lyric: '#c8ccb8', sub: '#8d927b', swatch: '#7a9626' },
  amber: { id: 'amber', label: 'Amber Espresso', bg: '#1b110b', vinyl: '#c86d25', accent: '#ffd89b', lyric: '#e2d2c4', sub: '#9c8676', swatch: '#c86d25' },
  ocean: { id: 'ocean', label: 'Midnight Cobalt', bg: '#0b1420', vinyl: '#2568a8', accent: '#a3dcff', lyric: '#c6d6e6', sub: '#7d93a8', swatch: '#2568a8' },
  rose: { id: 'rose', label: 'Velvet Rose', bg: '#1c0d14', vinyl: '#a63458', accent: '#ffb8cf', lyric: '#e2c7d0', sub: '#9c7a86', swatch: '#a63458' },
  lavender: { id: 'lavender', label: 'Cosmic Violet', bg: '#130f21', vinyl: '#6d47b8', accent: '#d8c2ff', lyric: '#d1cae0', sub: '#8c83a3', swatch: '#6d47b8' },
  classic: { id: 'classic', label: 'Classic Black', bg: '#101114', vinyl: '#22242a', accent: '#f3e3b3', lyric: '#d3d5dc', sub: '#878b95', swatch: '#22242a' },
  cream: { id: 'cream', label: 'Warm Ivory', bg: '#f3efe6', vinyl: '#426149', accent: '#203626', lyric: '#3b453d', sub: '#727c74', swatch: '#e5dec9', light: true }
};

export const TONEARM_COLORS = {
  white: { label: 'Putih Klasik', base: '#f7f8f4', shade: '#cfd3c8', tip: '#ffffff' },
  silver: { label: 'Perak Studio', base: '#d9dde3', shade: '#99a1ad', tip: '#eef1f5' },
  gold: { label: 'Emas Hangat', base: '#ebd49c', shade: '#b59654', tip: '#f8e9c2' },
  black: { label: 'Hitam Matte', base: '#2c2f36', shade: '#14161a', tip: '#3c4049' }
};

export const CARD_FONTS = {
  Poppins: 'Poppins, Inter, system-ui, sans-serif',
  Inter: 'Inter, system-ui, sans-serif',
  Serif: 'Georgia, "Times New Roman", serif',
  Mono: 'ui-monospace, SFMono-Regular, Menlo, monospace'
};

export const DEFAULT_VINYL_CONFIG = {
  size: 'story',
  mode: 'lyrics', // 'lyrics' | 'song'
  landscapeCrop: true,
  theme: 'auto',
  bgStyle: 'matte', // 'matte' | 'glow' | 'blur'
  customColors: null, // { bg, vinyl, accent, lyric }
  showTonearm: true,
  tonearmColor: 'white',
  showSpindle: false,
  coverScale: 0.565,
  coverRotation: 0,
  font: 'Poppins',
  lyricAlign: 'left',
  lyricScale: 1,
  highlightIndex: -1,
  showControls: true,
  liked: false,
  playing: true,
  showProgress: false,
  progressRatio: 0.38
};

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      default: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }
  return [h * 360, s * 100, l * 100];
}

function hslToHex(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 100) / 100;
  const lig = clamp(l, 0, 100) / 100;
  const a = sat * Math.min(lig, 1 - lig);
  const f = n => {
    const k = (n + hue / 30) % 12;
    const c = lig - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * c).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0
    ];
  }
  const n = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(n)) return [122, 150, 38];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function extractCoverPalette(image) {
  if (!image) return VINYL_THEMES.matcha;
  if (typeof image === 'object' && paletteWeakCache.has(image)) {
    return paletteWeakCache.get(image);
  }
  try {
    const sample = document.createElement('canvas');
    sample.width = 48;
    sample.height = 48;
    const sctx = sample.getContext('2d', { willReadFrequently: true });
    if (!sctx) return VINYL_THEMES.matcha;
    sctx.drawImage(image, 0, 0, 48, 48);
    const { data } = sctx.getImageData(0, 0, 48, 48);

    let sinSum = 0, cosSum = 0, satWeighted = 0, totalWeight = 0;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 128) continue;
      const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
      const midBias = 1 - Math.abs(l - 50) / 55;
      if (midBias <= 0.08) continue;
      const weight = (0.18 + (s / 100) * 1.4) * midBias;
      const rad = (h * Math.PI) / 180;
      cosSum += Math.cos(rad) * weight;
      sinSum += Math.sin(rad) * weight;
      satWeighted += s * weight;
      totalWeight += weight;
    }

    let result = VINYL_THEMES.classic;
    if (totalWeight >= 0.5) {
      const meanSat = satWeighted / totalWeight;
      if (meanSat >= 9) {
        let hue = (Math.atan2(sinSum, cosSum) * 180) / Math.PI;
        if (hue < 0) hue += 360;

        const vinylSat = clamp(meanSat * 1.18 + 18, 34, 68);
        const vinylLight = hue > 42 && hue < 165 ? 36 : 39;
        const accentHue = (hue + (hue > 55 && hue < 155 ? -16 : 8) + 360) % 360;

        result = {
          id: 'auto',
          label: 'Otomatis Cover',
          bg: hslToHex(hue, clamp(vinylSat * 0.62, 22, 42), 8.5),
          vinyl: hslToHex(hue, vinylSat, vinylLight),
          accent: hslToHex(accentHue, clamp(vinylSat * 1.15 + 16, 52, 82), 80),
          lyric: hslToHex(hue, 18, 78),
          sub: hslToHex(hue, 14, 55)
        };
      }
    }

    if (typeof image === 'object') paletteWeakCache.set(image, result);
    return result;
  } catch {
    return VINYL_THEMES.matcha;
  }
}

export function resolvePalette(config, image) {
  const themeKey = config?.theme || 'auto';
  const base = themeKey === 'auto'
    ? extractCoverPalette(image)
    : (VINYL_THEMES[themeKey] || VINYL_THEMES.matcha);
  const custom = config?.customColors || {};
  const bg = custom.bg || base.bg;
  const vinyl = custom.vinyl || base.vinyl;
  const accent = custom.accent || base.accent;
  const lyric = custom.lyric || base.lyric;
  const isLight = luminance(bg) > 0.42;
  const sub = custom.lyric
    ? rgba(custom.lyric, 0.66)
    : (base.sub || (isLight ? '#6c756e' : '#8d927b'));
  return { bg, vinyl, accent, lyric, sub, isLight };
}

   
                                                                            
                                                                                
   
function getBlurredCoverCanvas(image) {
  if (!image) return null;
  if (typeof image === 'object' && blurredCoverWeakCache.has(image)) {
    return blurredCoverWeakCache.get(image);
  }
  try {
    const stepA = document.createElement('canvas');
    stepA.width = 48;
    stepA.height = 48;
    const ctxA = stepA.getContext('2d');
    ctxA.imageSmoothingEnabled = true;
    cover(ctxA, image, 0, 0, 48, 48);

    const stepB = document.createElement('canvas');
    stepB.width = 16;
    stepB.height = 16;
    const ctxB = stepB.getContext('2d');
    ctxB.imageSmoothingEnabled = true;
    ctxB.drawImage(stepA, 0, 0, 16, 16);

    const out = document.createElement('canvas');
    out.width = 64;
    out.height = 64;
    const ctxOut = out.getContext('2d');
    ctxOut.imageSmoothingEnabled = true;
    ctxOut.drawImage(stepB, 0, 0, 64, 64);

    if (typeof image === 'object') blurredCoverWeakCache.set(image, out);
    return out;
  } catch {
    return null;
  }
}

function drawBackdrop(ctx, w, h, image, palette, bgStyle, vinylCx, vinylCy, vinylR) {
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, w, h);

  if (bgStyle === 'blur' && image) {
    const blurred = getBlurredCoverCanvas(image);
    if (blurred) {
      ctx.save();
      ctx.globalAlpha = palette.isLight ? 0.24 : 0.36;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(blurred, -40, -40, w + 80, h + 80);
      ctx.restore();
      ctx.fillStyle = rgba(palette.bg, palette.isLight ? 0.70 : 0.66);
      ctx.fillRect(0, 0, w, h);
    }
  }

  if (bgStyle === 'glow' || bgStyle === 'blur') {
    const glow = ctx.createRadialGradient(vinylCx, vinylCy, vinylR * 0.25, vinylCx, vinylCy, vinylR * 1.85);
    glow.addColorStop(0, rgba(palette.vinyl, palette.isLight ? 0.22 : 0.28));
    glow.addColorStop(0.55, rgba(palette.vinyl, 0.08));
    glow.addColorStop(1, rgba(palette.bg, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  } else {
    const studio = ctx.createRadialGradient(vinylCx, vinylCy, vinylR * 0.4, vinylCx, vinylCy, Math.max(w, h) * 0.95);
    studio.addColorStop(0, rgba(palette.vinyl, palette.isLight ? 0.06 : 0.09));
    studio.addColorStop(0.45, rgba(palette.bg, 0));
    studio.addColorStop(1, 'rgba(0, 0, 0, 0.26)');
    ctx.fillStyle = studio;
    ctx.fillRect(0, 0, w, h);
  }
}

function drawVinylRecord(ctx, cx, cy, R, image, palette, config) {
  const coverRatio = clamp(Number(config.coverScale) || 0.565, 0.36, 0.68);
  const innerR = R * coverRatio;

  // Soft radial drop shadow (replaces expensive CPU shadowBlur on 1180px Landscape disc)
  ctx.save();
  const shadowCy = cy + R * 0.048;
  const shadowOuterR = R * 1.16;
  const shadowGrad = ctx.createRadialGradient(cx, shadowCy, R * 0.84, cx, shadowCy, shadowOuterR);
  shadowGrad.addColorStop(0, palette.isLight ? 'rgba(15, 22, 18, 0.28)' : 'rgba(0, 0, 0, 0.56)');
  shadowGrad.addColorStop(0.52, palette.isLight ? 'rgba(15, 22, 18, 0.12)' : 'rgba(0, 0, 0, 0.25)');
  shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.arc(cx, shadowCy, shadowOuterR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Vinyl body + grooves
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = palette.vinyl;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  if (typeof ctx.createConicGradient === 'function') {
    const sheen = ctx.createConicGradient(-Math.PI * 0.72, cx, cy);
    sheen.addColorStop(0.00, 'rgba(255, 255, 255, 0.20)');
    sheen.addColorStop(0.08, 'rgba(255, 255, 255, 0.04)');
    sheen.addColorStop(0.24, 'rgba(0, 0, 0, 0.14)');
    sheen.addColorStop(0.42, 'rgba(255, 255, 255, 0.03)');
    sheen.addColorStop(0.50, 'rgba(255, 255, 255, 0.18)');
    sheen.addColorStop(0.58, 'rgba(255, 255, 255, 0.04)');
    sheen.addColorStop(0.75, 'rgba(0, 0, 0, 0.15)');
    sheen.addColorStop(0.92, 'rgba(255, 255, 255, 0.04)');
    sheen.addColorStop(1.00, 'rgba(255, 255, 255, 0.20)');
    ctx.fillStyle = sheen;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  }

  ctx.beginPath();
  ctx.arc(cx, cy, R - Math.max(1.5, R * 0.006), 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = Math.max(2, R * 0.008);
  ctx.stroke();

  const grooveStart = innerR + R * 0.028;
  const grooveEnd = R - R * 0.026;
  const grooveCount = 28;
  for (let i = 0; i <= grooveCount; i++) {
    const t = i / grooveCount;
    const gr = grooveStart + (grooveEnd - grooveStart) * t;
    const isTrackGap = i === 9 || i === 19;
    ctx.beginPath();
    ctx.arc(cx, cy, gr, 0, Math.PI * 2);
    if (isTrackGap) {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
      ctx.lineWidth = Math.max(2, R * 0.0065);
    } else {
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(0, 0, 0, 0.11)' : 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = Math.max(1.1, R * 0.0032);
    }
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, innerR + R * 0.01, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.lineWidth = Math.max(2, R * 0.008);
  ctx.stroke();

  ctx.restore();

  // Center circular album artwork
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.clip();

  const rotDeg = Number(config.coverRotation) || 0;
  ctx.translate(cx, cy);
  if (rotDeg) ctx.rotate((rotDeg * Math.PI) / 180);

  if (image) {
    cover(ctx, image, -innerR, -innerR, innerR * 2, innerR * 2);
  } else {
    const g = ctx.createLinearGradient(-innerR, -innerR, innerR, innerR);
    g.addColorStop(0, palette.accent);
    g.addColorStop(1, palette.vinyl);
    ctx.fillStyle = g;
    ctx.fillRect(-innerR, -innerR, innerR * 2, innerR * 2);
  }
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.24)';
  ctx.lineWidth = Math.max(2, R * 0.007);
  ctx.stroke();
  ctx.restore();

  if (config.showSpindle) {
    const holeR = Math.max(10, R * 0.036);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, holeR + R * 0.012, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, holeR, 0, Math.PI * 2);
    ctx.fillStyle = palette.bg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
}

function traceTonearmCurve(ctx, startX, startY, elbowX, elbowY, headX, headY, R) {
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.bezierCurveTo(
    startX + R * 0.06,
    startY + (elbowY - startY) * 0.55,
    elbowX + R * 0.02,
    elbowY - R * 0.24,
    elbowX,
    elbowY
  );
  ctx.quadraticCurveTo(
    elbowX - R * 0.008,
    elbowY + (headY - elbowY) * 0.56,
    headX,
    headY
  );
}

function drawTonearm(ctx, cx, cy, R, config) {
  if (config.showTonearm === false) return;
  const armPalette = TONEARM_COLORS[config.tonearmColor] || TONEARM_COLORS.white;
  const coverRatio = clamp(Number(config.coverScale) || 0.565, 0.36, 0.68);
  const grooveMidRatio = coverRatio + (1 - coverRatio) * 0.52;

  const startX = cx + R * 0.72;
  const startY = Math.min(-28, cy - R * 1.42);
  const elbowX = cx + R * Math.min(0.86, grooveMidRatio + 0.06);
  const elbowY = cy - R * 0.06;
  const headX = cx + R * grooveMidRatio;
  const headY = cy + R * 0.25;

  const armWidth = Math.max(10, R * 0.043);
  const offX = -R * 0.016;
  const offY = R * 0.028;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Fast layered soft shadow strokes (replaces GPU-stalling shadowBlur)
  ctx.save();
  ctx.translate(offX, offY);
  traceTonearmCurve(ctx, startX, startY, elbowX, elbowY, headX, headY, R);
  ctx.lineWidth = armWidth * 1.85;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
  ctx.stroke();
  ctx.lineWidth = armWidth * 1.22;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.stroke();
  ctx.restore();

  // Main tonearm tube + highlight
  traceTonearmCurve(ctx, startX, startY, elbowX, elbowY, headX, headY, R);
  ctx.lineWidth = armWidth;
  ctx.strokeStyle = armPalette.base;
  ctx.stroke();

  ctx.lineWidth = armWidth * 0.36;
  ctx.strokeStyle = armPalette.tip;
  ctx.stroke();

  // Headshell capsule + layered soft shadow
  const headAngle = 0.24;
  const capW = armWidth * 2.35;
  const capH = armWidth * 4.55;
  const capRadius = capW * 0.48;

  ctx.translate(headX, headY);
  ctx.rotate(headAngle);

  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.beginPath();
  ctx.roundRect(-capW * 0.56 - R * 0.012, -capH * 0.32 + R * 0.018, capW * 1.12, capH * 1.06, capRadius * 1.1);
  ctx.fill();

  const grad = ctx.createLinearGradient(-capW / 2, 0, capW / 2, 0);
  grad.addColorStop(0, armPalette.tip);
  grad.addColorStop(0.65, armPalette.base);
  grad.addColorStop(1, armPalette.shade);

  ctx.beginPath();
  ctx.roundRect(-capW / 2, -capH * 0.35, capW, capH, capRadius);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
}

function drawHeartIcon(ctx, cx, cy, size, color, filled) {
  ctx.save();
  ctx.translate(cx, cy);
  const s = size / 24;
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(0, 8.6);
  ctx.bezierCurveTo(-1.8, 7.0, -10.5, 1.2, -10.5, -4.6);
  ctx.bezierCurveTo(-10.5, -8.5, -7.4, -11.2, -3.8, -11.2);
  ctx.bezierCurveTo(-1.6, -11.2, -0.3, -10.1, 0, -8.6);
  ctx.bezierCurveTo(0.3, -10.1, 1.6, -11.2, 3.8, -11.2);
  ctx.bezierCurveTo(7.4, -11.2, 10.5, -8.5, 10.5, -4.6);
  ctx.bezierCurveTo(10.5, 1.2, 1.8, 7.0, 0, 8.6);
  ctx.closePath();
  if (filled) {
    ctx.fillStyle = color;
    ctx.fill();
  } else {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.25;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

function drawRoundedTriangle(ctx, cx, cy, w, h, dir, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(dir, 1);
  const xTip = w * 0.52;
  const xBack = -w * 0.48;
  const yTop = -h * 0.5;
  const yBot = h * 0.5;
  const r = Math.min(w, h) * 0.16;

  ctx.beginPath();
  ctx.moveTo(xBack, yTop + r);
  ctx.quadraticCurveTo(xBack, yTop, xBack + r * 0.9, yTop + r * 0.45);
  ctx.lineTo(xTip - r * 0.9, -r * 0.48);
  ctx.quadraticCurveTo(xTip + r * 0.25, 0, xTip - r * 0.9, r * 0.48);
  ctx.lineTo(xBack + r * 0.9, yBot - r * 0.45);
  ctx.quadraticCurveTo(xBack, yBot, xBack, yBot - r);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawDoubleSeekIcon(ctx, cx, cy, size, dir, color) {
  const triW = size * 0.52;
  const triH = size * 0.62;
  const offset = size * 0.24;
  drawRoundedTriangle(ctx, cx - offset * dir, cy, triW, triH, dir, color);
  drawRoundedTriangle(ctx, cx + offset * dir, cy, triW, triH, dir, color);
}

function drawCenterPlayPause(ctx, cx, cy, size, playing, color) {
  ctx.save();
  if (playing) {
    const barW = size * 0.23;
    const barH = size * 0.86;
    const gap = size * 0.20;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(cx - gap / 2 - barW, cy - barH / 2, barW, barH, barW / 2);
    ctx.roundRect(cx + gap / 2, cy - barH / 2, barW, barH, barW / 2);
    ctx.fill();
  } else {
    drawRoundedTriangle(ctx, cx + size * 0.05, cy, size * 0.78, size * 0.88, 1, color);
  }
  ctx.restore();
}

function drawQueueListIcon(ctx, cx, cy, size, color) {
  ctx.save();
  ctx.fillStyle = color;
  const totalW = size * 0.86;
  const startX = cx - totalW / 2;
  const dotR = size * 0.068;
  const barH = size * 0.11;
  const barX = startX + dotR * 3.4;
  const barW = totalW - dotR * 3.4;
  const rowGap = size * 0.26;

  for (const row of [-1, 0, 1]) {
    const y = cy + row * rowGap;
    ctx.beginPath();
    ctx.arc(startX + dotR, y, dotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(barX, y - barH / 2, barW, barH, barH / 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPlayerBar(ctx, leftX, rightX, y, scale, palette, config, durationSec) {
  if (config.showControls === false) return;
  const span = rightX - leftX;
  const midX = leftX + span / 2;

  if (config.showProgress) {
    const barY = y - 54 * scale;
    const barH = Math.max(4, 6 * scale);
    const ratio = clamp(Number(config.progressRatio) || 0.38, 0.05, 0.95);
    ctx.save();
    ctx.fillStyle = rgba(palette.lyric, 0.2);
    ctx.beginPath();
    ctx.roundRect(leftX, barY, span, barH, barH / 2);
    ctx.fill();

    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.roundRect(leftX, barY, span * ratio, barH, barH / 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(leftX + span * ratio, barY + barH / 2, barH * 1.35, 0, Math.PI * 2);
    ctx.fill();

    const total = Number(durationSec) > 0 ? Number(durationSec) : 214;
    const cur = Math.round(total * ratio);
    const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    ctx.font = `500 ${Math.round(20 * scale)}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = palette.sub;
    ctx.textAlign = 'left';
    ctx.fillText(fmt(cur), leftX, barY + 28 * scale);
    ctx.textAlign = 'right';
    ctx.fillText(fmt(total), rightX, barY + 28 * scale);
    ctx.restore();
  }

  const heartX = leftX + 26 * scale;
  const queueX = rightX - 26 * scale;
  const prevX = midX - Math.min(190 * scale, span * 0.235);
  const nextX = midX + Math.min(190 * scale, span * 0.235);

  drawHeartIcon(
    ctx,
    heartX,
    y,
    56 * scale,
    config.liked ? palette.accent : palette.sub,
    Boolean(config.liked)
  );
  drawDoubleSeekIcon(ctx, prevX, y, 68 * scale, -1, palette.accent);
  drawCenterPlayPause(ctx, midX, y, 82 * scale, config.playing !== false, palette.accent);
  drawDoubleSeekIcon(ctx, nextX, y, 68 * scale, 1, palette.accent);
  drawQueueListIcon(ctx, queueX, y, 54 * scale, palette.accent);
}

   
                                                      
                                                
   
function drawMandatoryBrand(ctx, centerX, centerY, scale, palette, brandLogo) {
  ctx.save();
  const label = 'Zutify';
  const fontSize = Math.round(24 * scale);
  const logoH = Math.round(32 * scale);
  const logoRatio = brandLogo && brandLogo.naturalHeight > 0
    ? clamp(brandLogo.naturalWidth / brandLogo.naturalHeight, 0.8, 1.8)
    : 1.35;
  const logoW = Math.round(logoH * logoRatio);
  const gap = Math.round(11 * scale);

  ctx.font = `700 ${fontSize}px Poppins, Inter, system-ui, sans-serif`;
  const textWidth = ctx.measureText(label).width;
  const contentWidth = (brandLogo ? logoW + gap : 0) + textWidth;
  const padX = Math.round(20 * scale);
  const pillH = Math.round(52 * scale);
  const pillW = contentWidth + padX * 2;
  const pillX = centerX - pillW / 2;
  const pillY = centerY - pillH / 2;

  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
  ctx.fillStyle = palette.isLight ? 'rgba(18, 28, 22, 0.08)' : 'rgba(255, 255, 255, 0.07)';
  ctx.fill();
  ctx.strokeStyle = palette.isLight ? 'rgba(18, 28, 22, 0.14)' : 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = Math.max(1.2, 1.5 * scale);
  ctx.stroke();

  let cursorX = centerX - contentWidth / 2;
  if (brandLogo) {
    if (palette.isLight) {
      ctx.beginPath();
      ctx.roundRect(cursorX - 6 * scale, centerY - logoH * 0.62, logoW + 12 * scale, logoH * 1.24, logoH * 0.62);
      ctx.fillStyle = '#0f1726';
      ctx.fill();
    }
    ctx.drawImage(brandLogo, cursorX, centerY - logoH / 2, logoW, logoH);
    cursorX += logoW + gap;
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.isLight ? palette.accent : rgba(palette.lyric, 0.94);
  ctx.fillText(label, cursorX, centerY + 1 * scale);
  ctx.restore();
}

function normalizeLyricEntries(lines) {
  if (!Array.isArray(lines)) return [];
  const cleaned = lines.map(l => String(l ?? '').trim());
  while (cleaned.length && !cleaned[0]) cleaned.shift();
  while (cleaned.length && !cleaned[cleaned.length - 1]) cleaned.pop();
  const collapsed = [];
  for (const item of cleaned) {
    if (!item && collapsed[collapsed.length - 1] === '') continue;
    collapsed.push(item);
  }
  return collapsed.slice(0, 9);
}

function drawLyricsBlock(ctx, entries, box, palette, config, family) {
  const nonEmptyCount = entries.filter(Boolean).length;
  if (!nonEmptyCount) return;

  const userScale = clamp(Number(config.lyricScale) || 1, 0.8, 1.25);
  let baseSize = Math.round(box.defaultSize * userScale);
  const minSize = Math.round(box.minSize * 0.85);

  let layout = [];
  let totalHeight = 0;

  while (baseSize >= minSize) {
    ctx.font = `600 ${baseSize}px ${family}`;
    const lineStep = baseSize * 1.44;
    const stanzaGap = baseSize * 0.72;
    layout = [];
    let yCursor = 0;
    let lyricIndex = 0;

    for (const raw of entries) {
      if (!raw) {
        yCursor += stanzaGap;
        continue;
      }
      const wrapped = wrapText(ctx, raw.slice(0, 220), box.width).slice(0, 3);
      layout.push({ rows: wrapped, yStart: yCursor, lyricIndex });
      yCursor += wrapped.length * lineStep;
      lyricIndex += 1;
    }
    totalHeight = yCursor - baseSize * 0.32;
    if (totalHeight <= box.height) break;
    baseSize -= 2;
  }

  const lineStep = baseSize * 1.44;
  const startY = box.verticalCenter
    ? box.y + Math.max(0, (box.height - totalHeight) / 2) + baseSize * 0.84
    : box.y + baseSize * 0.88;

  const align = config.lyricAlign === 'center' ? 'center' : 'left';
  const anchorX = align === 'center' ? box.x + box.width / 2 : box.x;
  const highlightIdx = Number.isInteger(config.highlightIndex) ? config.highlightIndex : -1;

  ctx.save();
  ctx.textAlign = align;
  for (const item of layout) {
    const isHighlighted = highlightIdx >= 0 && item.lyricIndex === highlightIdx;
    ctx.font = `${isHighlighted ? 700 : 600} ${baseSize}px ${family}`;
    ctx.fillStyle = isHighlighted
      ? palette.accent
      : (highlightIdx >= 0 ? rgba(palette.lyric, 0.58) : palette.lyric);
    item.rows.forEach((row, idx) => {
      ctx.fillText(row, anchorX, startY + item.yStart + idx * lineStep);
    });
  }
  ctx.restore();
}

function drawTitleAndArtist(ctx, title, artist, opts) {
  const { x, y, maxWidth, align, titleSize, artistSize, family, bodyFamily = family, palette, maxTitleRows = 2 } = opts;
  ctx.save();
  ctx.textAlign = align;

  let tSize = titleSize;
  let titleRows = [];
  while (tSize >= Math.round(titleSize * 0.68)) {
    ctx.font = `700 ${tSize}px ${family}`;
    titleRows = wrapText(ctx, title, maxWidth);
    if (titleRows.length <= maxTitleRows) break;
    tSize -= 3;
  }
  titleRows = titleRows.slice(0, maxTitleRows);

  ctx.font = `700 ${tSize}px ${family}`;
  ctx.fillStyle = palette.accent;
  const titleStep = tSize * 1.2;
  titleRows.forEach((row, i) => {
    ctx.fillText(row, x, y + i * titleStep);
  });

  const artistY = y + (titleRows.length - 1) * titleStep + Math.round(tSize * 0.92 + artistSize * 0.45);
  ctx.font = `400 ${artistSize}px ${bodyFamily}`;
  ctx.fillStyle = palette.sub;
  const artistRows = wrapText(ctx, artist, maxWidth).slice(0, 1);
  if (artistRows[0]) ctx.fillText(artistRows[0], x, artistY);

  ctx.restore();
  return artistY;
}

   
                                                                           
                                                                        
   
export function paintCombinedCardCanvas(
  canvas,
  {
    track,
    lines = [],
    size = 'story',
    config: rawConfig = {},
    image = null,
    brandLogo = null,
    renderScale = 1
  }
) {
  if (!canvas) return;
  const config = { ...DEFAULT_VINYL_CONFIG, ...rawConfig, size: rawConfig.size || size || 'story' };
  const preset = CARD_SIZES[config.size] || CARD_SIZES.story;
  const targetW = Math.round(preset.width * renderScale);
  const targetH = Math.round(preset.height * renderScale);

  if (canvas.width !== targetW) canvas.width = targetW;
  if (canvas.height !== targetH) canvas.height = targetH;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
  ctx.imageSmoothingEnabled = true;

  const palette = resolvePalette(config, image);
  const family = CARD_FONTS[config.font] || CARD_FONTS.Poppins;
  const bodyFamily = config.font === 'Poppins' ? CARD_FONTS.Inter : family;

  const displayTitle = String(config.customTitle ?? track?.title ?? 'Tanpa Judul').trim() || 'Tanpa Judul';
  const displayArtist = String(config.customArtist ?? track?.artist ?? 'Artis').trim() || 'Artis';
  const lyricEntries = config.mode === 'song' ? [] : normalizeLyricEntries(lines);
  const hasLyrics = lyricEntries.some(Boolean);

  if (config.size === 'landscape') {
    const cropped = config.landscapeCrop !== false;
    const vinylCx = cropped ? 225 : 455;
    const vinylCy = cropped ? 495 : 540;
    const vinylR = cropped ? 590 : 375;

    drawBackdrop(ctx, preset.width, preset.height, image, palette, config.bgStyle, vinylCx, vinylCy, vinylR);
    drawVinylRecord(ctx, vinylCx, vinylCy, vinylR, image, palette, config);
    drawTonearm(ctx, vinylCx, vinylCy, vinylR, config);

    const rightX = cropped ? 985 : 945;
    const rightEnd = preset.width - 120;
    const rightWidth = rightEnd - rightX;

    if (hasLyrics) {
      const artistBottom = drawTitleAndArtist(ctx, displayTitle, displayArtist, {
        x: rightX,
        y: 175,
        maxWidth: rightWidth,
        align: 'left',
        titleSize: 62,
        artistSize: 33,
        family,
        bodyFamily,
        palette,
        maxTitleRows: 2
      });

      const controlsReserve = config.showControls === false ? 125 : (config.showProgress ? 285 : 235);
      const lyricTop = artistBottom + 44;
      const lyricHeight = Math.max(210, preset.height - lyricTop - controlsReserve);

      drawLyricsBlock(ctx, lyricEntries, {
        x: rightX,
        y: lyricTop,
        width: rightWidth,
        height: lyricHeight,
        defaultSize: 37,
        minSize: 23,
        verticalCenter: true
      }, palette, config, bodyFamily);
    } else {
      drawTitleAndArtist(ctx, displayTitle, displayArtist, {
        x: rightX,
        y: config.showControls === false ? 465 : 395,
        maxWidth: rightWidth,
        align: 'left',
        titleSize: 76,
        artistSize: 39,
        family,
        bodyFamily,
        palette,
        maxTitleRows: 3
      });
    }

    drawPlayerBar(ctx, rightX, rightEnd, 888, 0.94, palette, config, track?.duration);
    drawMandatoryBrand(ctx, rightX + rightWidth / 2, 1008, 0.92, palette, brandLogo);
  } else if (config.size === 'square') {
    const vinylCx = 540;
    const vinylCy = hasLyrics ? 268 : 350;
    const vinylR = hasLyrics ? 212 : 272;

    drawBackdrop(ctx, preset.width, preset.height, image, palette, config.bgStyle, vinylCx, vinylCy, vinylR);
    drawVinylRecord(ctx, vinylCx, vinylCy, vinylR, image, palette, config);
    drawTonearm(ctx, vinylCx, vinylCy, vinylR, config);

    const artistBottom = drawTitleAndArtist(ctx, displayTitle, displayArtist, {
      x: 540,
      y: hasLyrics ? 548 : 715,
      maxWidth: 860,
      align: 'center',
      titleSize: hasLyrics ? 44 : 54,
      artistSize: hasLyrics ? 27 : 32,
      family,
      bodyFamily,
      palette,
      maxTitleRows: 2
    });

    if (hasLyrics) {
      const controlsReserve = config.showControls === false ? 95 : (config.showProgress ? 215 : 175);
      const lyricTop = artistBottom + 22;
      const lyricHeight = Math.max(130, preset.height - lyricTop - controlsReserve);
      drawLyricsBlock(ctx, lyricEntries, {
        x: 150,
        y: lyricTop,
        width: 780,
        height: lyricHeight,
        defaultSize: 30,
        minSize: 20,
        verticalCenter: true
      }, palette, config, bodyFamily);
    }

    drawPlayerBar(ctx, 165, 915, hasLyrics ? 936 : 916, 0.82, palette, config, track?.duration);
    drawMandatoryBrand(ctx, 540, 1030, 0.84, palette, brandLogo);
  } else {
    const vinylCx = 540;
    const vinylCy = hasLyrics ? 508 : 635;
    const vinylR = hasLyrics ? 392 : 418;

    drawBackdrop(ctx, preset.width, preset.height, image, palette, config.bgStyle, vinylCx, vinylCy, vinylR);
    drawVinylRecord(ctx, vinylCx, vinylCy, vinylR, image, palette, config);
    drawTonearm(ctx, vinylCx, vinylCy, vinylR, config);

    const artistBottom = drawTitleAndArtist(ctx, displayTitle, displayArtist, {
      x: 540,
      y: hasLyrics ? 1022 : 1215,
      maxWidth: 880,
      align: 'center',
      titleSize: hasLyrics ? 54 : 64,
      artistSize: hasLyrics ? 34 : 38,
      family,
      bodyFamily,
      palette,
      maxTitleRows: 2
    });

    if (hasLyrics) {
      const controlsReserve = config.showControls === false ? 155 : (config.showProgress ? 335 : 275);
      const lyricTop = artistBottom + 48;
      const lyricHeight = Math.max(250, preset.height - lyricTop - controlsReserve);

      drawLyricsBlock(ctx, lyricEntries, {
        x: 162,
        y: lyricTop,
        width: 756,
        height: lyricHeight,
        defaultSize: 40,
        minSize: 25,
        verticalCenter: true
      }, palette, config, bodyFamily);
    }

    drawPlayerBar(ctx, 162, 918, hasLyrics ? 1712 : 1625, 1.0, palette, config, track?.duration);
    drawMandatoryBrand(ctx, 540, 1844, 1.0, palette, brandLogo);
  }

  ctx.restore();
}

export async function renderCombinedCardImage({
  track,
  lines = [],
  size = 'story',
  config: rawConfig = {},
  preloadedCover = undefined
}) {
  await document.fonts?.ready;
  const config = { ...DEFAULT_VINYL_CONFIG, ...rawConfig, size: rawConfig.size || size || 'story' };
  const preset = CARD_SIZES[config.size] || CARD_SIZES.story;
  const { canvas } = canvasOf(preset.width, preset.height);

  const [image, brandLogo] = await Promise.all([
    preloadedCover !== undefined ? Promise.resolve(preloadedCover) : loadCachedArtwork(track?.artwork || track?.thumbnail),
    loadBrandLogo()
  ]);

  paintCombinedCardCanvas(canvas, {
    track,
    lines,
    size: config.size,
    config,
    image,
    brandLogo,
    renderScale: 1
  });

  return toPng(canvas);
}
