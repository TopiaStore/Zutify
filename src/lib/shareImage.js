import { artworkUrl } from './cover.js';
const loadImage = url => new Promise(resolve => { const image = new Image();image.crossOrigin = 'anonymous';const timer = setTimeout(() => resolve(null), 6000);image.onload = () => { clearTimeout(timer);resolve(image); };image.onerror = () => { clearTimeout(timer);resolve(null); };image.src = url; });
export function loadArtwork(artwork) { return artwork ? loadImage(artworkUrl(artwork)) : Promise.resolve(null); }
export function canvasOf(width, height) { const canvas = document.createElement('canvas');canvas.width = width;canvas.height = height;const ctx = canvas.getContext('2d');if (!ctx) throw new Error('Browser ini belum mendukung ekspor gambar.');return { canvas, ctx }; }
export function cover(ctx, image, x, y, w, h) { if (!image) return;const ratio = Math.max(w / image.naturalWidth, h / image.naturalHeight), sw = w / ratio, sh = h / ratio;ctx.drawImage(image, (image.naturalWidth - sw) / 2, (image.naturalHeight - sh) / 2, sw, sh, x, y, w, h); }
export function wrapText(ctx, text, width) {
  const rows = [];let line = '';
  for (const word of String(text).split(/\s+/)) { const next = line ? line + ' ' + word : word;if (ctx.measureText(next).width <= width) line = next;else { if (line) rows.push(line);line = '';for (const letter of word) { if (line && ctx.measureText(line + letter).width > width) { rows.push(line);line = letter; } else line += letter; } } }
  if (line) rows.push(line);return rows;
}
function text(ctx, value, x, y, width, { size = 35, color = '#fff', weight = 500, family = 'Inter', align = 'left', max = 3 } = {}) { ctx.font = `${weight} ${size}px ${family}`;ctx.fillStyle = color;ctx.textAlign = align;const rows = wrapText(ctx, value, width).slice(0, max);rows.forEach((line, index) => ctx.fillText(line, x, y + index * size * 1.28));return rows.length * size * 1.28; }
const blobOf = canvas => new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Gambar belum dapat dibuat.')), 'image/png'));
export const toPng = blobOf;
async function base(size, style, artwork, blur = false) {
  const canvas = document.createElement('canvas');canvas.width = 1080;canvas.height = size === 'story' ? 1920 : 1080;const ctx = canvas.getContext('2d');if (!ctx) throw new Error('Browser ini belum mendukung ekspor gambar.');
  const image = artwork ? await loadImage(artworkUrl(artwork)) : null, h = canvas.height;
  if (style === 'cover' && image) {
    if (blur) { ctx.save(); ctx.filter = 'blur(22px) brightness(0.85)'; cover(ctx, image, 0, 0, 1080, h); ctx.restore(); }
    else { cover(ctx, image, 0, 0, 1080, h); }
    ctx.fillStyle = blur ? 'rgba(5,9,18,.62)' : 'rgba(5,9,18,.74)';ctx.fillRect(0, 0, 1080, h);
  }
  else { const g = ctx.createLinearGradient(0, 0, 1080, h);g.addColorStop(0, style === 'paper' ? '#f3f4ed' : style === 'midnight' ? '#14171d' : style === 'midnight' ? '#14171d' : '#173850');g.addColorStop(1, style === 'paper' ? '#d9e5e6' : style === 'midnight' ? '#06080e' : '#1a2744');ctx.fillStyle = g;ctx.fillRect(0, 0, 1080, h); }
  return { canvas, ctx, image, height: h };
}
export async function renderLyricImage({ track, lines, size = 'square', style = 'cover', font = 'Inter', weight = 700, align = 'left', color = '#ffffff', blur = false }) {
  if (!lines.length) throw new Error('Pilih setidaknya satu baris lirik.');
  await document.fonts?.ready;
  const { canvas, ctx, image, height: h } = await base(size, style, track.artwork, blur), margin = 88, width = 904;
  const ink = color;
  const family = {
    Inter: 'Inter, system-ui, sans-serif',
    Poppins: 'Poppins, Inter, sans-serif',
    Outfit: 'Outfit, Inter, sans-serif',
    'Space Grotesk': '"Space Grotesk", Inter, sans-serif',
    Montserrat: 'Montserrat, Inter, sans-serif',
    Caveat: 'Caveat, cursive',
    Serif: 'Georgia, serif',
    Mono: 'ui-monospace, monospace',
    System: 'system-ui, sans-serif'
  }[font] || 'Inter';
  let fontSize = size === 'story' ? 68 : 58, rows;
  do { ctx.font = `${weight} ${fontSize}px ${family}`;rows = lines.flatMap(line => wrapText(ctx, String(line).slice(0, 250), width));if (rows.length * fontSize * 1.3 <= h - 450) break;fontSize -= 2; } while (fontSize > 24);
  ctx.font = `${weight} ${fontSize}px ${family}`;ctx.fillStyle = ink;ctx.textAlign = align;
  const x = align === 'center' ? 540 : align === 'right' ? 992 : margin, y = Math.max(210, (h - 230 - rows.length * fontSize * 1.3) / 2 + fontSize);
  rows.forEach((row, index) => ctx.fillText(row, x, y + index * fontSize * 1.3));
  if (image) { ctx.save();ctx.beginPath();ctx.roundRect(88, h - 210, 100, 100, 20);ctx.clip();cover(ctx, image, 88, h - 210, 100, 100);ctx.restore(); }
  const metaX = image ? 214 : 88, metaWidth = image ? 778 : 904;
  text(ctx, track.title || 'Lirik', metaX, h - 168, metaWidth, { size: 35, weight: 700, color: ink, max: 1 });text(ctx, track.artist || '', metaX, h - 122, metaWidth, { size: 27, color: ink, max: 1 });try {
    const logoImg = await loadImage("/icons/zutify-logo.png");
    if (logoImg) {
      ctx.drawImage(logoImg, 88, h - 68, 32, 32);
      text(ctx, 'Zutify \u00b7 lirik yang menemanimu', 130, h - 48, 862, { size: 21, color: ink, max: 1 });
    } else text(ctx, 'Zutify \u00b7 lirik yang menemanimu', 88, h - 48, 904, { size: 21, color: ink, max: 1 });
  } catch { text(ctx, 'Zutify \u00b7 lirik yang menemanimu', 88, h - 48, 904, { size: 21, color: ink, max: 1 }); }
  return { blob: await blobOf(canvas), width: 1080, height: h, missingArtwork: !image };
}
export async function renderRecapImage({ summary, periodLabel, size = 'story' }) {
  await document.fonts?.ready;
  const { canvas, ctx, height: h } = await base(size, 'gradient'), shortTime = summary.totalSeconds < 60, timeValue = Math.floor(summary.totalSeconds / (shortTime ? 1 : 60)), top = summary.topSongs.slice(0, 5);
  text(ctx, 'MUSIC RECAP', 80, 104, 920, { size: 25, weight: 700 });text(ctx, periodLabel, 80, 178, 920, { size: 55, weight: 800 });
  text(ctx, String(timeValue), 80, 390, 920, { size: 170, weight: 800 });text(ctx, `${shortTime ? 'detik' : 'menit'} bersama musik`, 88, 446, 920, { size: 34 });
  text(ctx, `${summary.uniqueTracks} lagu · ${summary.topArtists.length} artis · ${summary.totalPlays} putaran`, 88, 510, 904, { size: 26 });
  let y = size === 'story' ? 690 : 618;
  for (let i = 0; i < top.length; i++) { const t = top[i];text(ctx, String(i + 1).padStart(2, '0'), 88, y, 70, { size: 25 });text(ctx, t.title, 160, y, 832, { size: size === 'story' ? 39 : 29, weight: 700, max: 1 });text(ctx, t.artist, 160, y + 43, 832, { size: 24, color: '#d3dce6', max: 1 });y += size === 'story' ? 143 : 78; }
  if (size === 'story') { text(ctx, 'ARTIS FAVORIT', 88, 1560, 904, { size: 24, color: '#c9e4e7' });text(ctx, summary.topArtists[0]?.name || 'Belum ada data', 88, 1625, 904, { size: 51, weight: 700, max: 2 }); }
  try {
    const logoImg2 = await loadImage("/icons/zutify-logo.png");
    if (logoImg2) {
      ctx.drawImage(logoImg2, 88, h - 72, 32, 32);
      text(ctx, 'Zutify · semua fitur gratis', 130, h - 55, 862, { size: 24 });
    } else text(ctx, 'Zutify · semua fitur gratis', 88, h - 55, 904, { size: 24 });
  } catch { text(ctx, 'Zutify · semua fitur gratis', 88, h - 55, 904, { size: 24 }); }return { blob: await blobOf(canvas), width: 1080, height: h };
}
export async function deliverImage(blob, name, share = false) {
  const file = new File([blob], name, { type: 'image/png' });
  if (share && navigator.canShare?.({ files: [file] }) && navigator.share) { await navigator.share({ files: [file], title: 'Zutify' });return 'Gambar dibagikan.'; }
  const url = URL.createObjectURL(blob), a = document.createElement('a');a.href = url;a.download = name;document.body.appendChild(a);a.click();a.remove();setTimeout(() => URL.revokeObjectURL(url), 30000);return 'Gambar PNG diunduh.';
}
