// Membuat ikon APK dari logo PWA tanpa dependensi gambar tambahan.
//
// Sumber: public/icons/zutify-v1-512.png (PNG, 8-bit, RGBA).
// Output: android/app/src/main/res/mipmap-*/ic_launcher.png,
//         ic_launcher_round.png (lingkaran), dan
//         drawable-*/splash.png (latar gelap + logo di tengah).
//
// Jalankan: node scripts/make-app-icons.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = resolve(root, 'public/icons/zutify-v1-512.png');
const RES = resolve(root, 'android/app/src/main/res');
const BG = [11, 15, 23];

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
const crc32 = (buffer) => {
  let crc = -1;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
};

function decodePng(buffer) {
  if (buffer.readUInt32BE(0) !== 0x89504e47) throw new Error('Bukan PNG');
  let offset = 8;
  let width = 0, height = 0, depth = 0, colorType = 0;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      depth = data[8]; colorType = data[9];
      if (depth !== 8 || (colorType !== 6 && colorType !== 2)) throw new Error('PNG harus 8-bit RGB/RGBA');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  const channels = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(width * height * 4);
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const current = Buffer.alloc(stride);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? current[x - channels] : 0;
      const up = previous[x];
      const upLeft = x >= channels ? previous[x - channels] : 0;
      let value = line[x];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
        value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      current[x] = value & 0xff;
    }
    for (let x = 0; x < width; x += 1) {
      const from = x * channels, to = (y * width + x) * 4;
      pixels[to] = current[from]; pixels[to + 1] = current[from + 1]; pixels[to + 2] = current[from + 2];
      pixels[to + 3] = channels === 4 ? current[from + 3] : 255;
    }
    previous = current;
  }
  return { width, height, pixels };
}

function encodePng(width, height, pixels) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const chunk = (type, data) => {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(data.length, 0);
    header.write(type, 4, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([header.subarray(4, 8), data])), 0);
    return Buffer.concat([header, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

                                                                   
function resize({ width, height, pixels }, size) {
  const out = Buffer.alloc(size * size * 4);
  const scaleX = width / size, scaleY = height / size;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const x0 = x * scaleX, y0 = y * scaleY;
      const x1 = Math.min(width - 1, Math.floor(x0)), y1 = Math.min(height - 1, Math.floor(y0));
      const x2 = Math.min(width - 1, x1 + 1), y2 = Math.min(height - 1, y1 + 1);
      const fx = x0 - x1, fy = y0 - y1;
      const to = (y * size + x) * 4;
      for (let c = 0; c < 4; c += 1) {
        const a = pixels[(y1 * width + x1) * 4 + c] * (1 - fx) + pixels[(y1 * width + x2) * 4 + c] * fx;
        const b = pixels[(y2 * width + x1) * 4 + c] * (1 - fx) + pixels[(y2 * width + x2) * 4 + c] * fx;
        out[to + c] = Math.round(a * (1 - fy) + b * fy);
      }
    }
  }
  return { width: size, height: size, pixels: out };
}

function onBackground(image, background = BG) {
  const out = Buffer.alloc(image.pixels.length);
  for (let i = 0; i < image.pixels.length; i += 4) {
    const alpha = image.pixels[i + 3] / 255;
    for (let c = 0; c < 3; c += 1) out[i + c] = Math.round(image.pixels[i + c] * alpha + background[c] * (1 - alpha));
    out[i + 3] = 255;
  }
  return { width: image.width, height: image.height, pixels: out };
}

function round(image) {
  const { width, height, pixels } = image;
  const out = Buffer.from(pixels);
  const center = (width - 1) / 2;
  const radius = width / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const distance = Math.hypot(x - center, y - center);
      const alpha = Math.max(0, Math.min(1, radius - distance));
      out[(y * width + x) * 4 + 3] = Math.round(255 * alpha);
    }
  }
  return {
    width, height, pixels: out,
  };
}

                                                   
function splash(logo, size) {
  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < out.length; i += 4) { out[i] = BG[0]; out[i + 1] = BG[1]; out[i + 2] = BG[2]; out[i + 3] = 255; }
  const logoSize = Math.round(size * 0.38);
  const scaled = resize(logo, logoSize);
  const offset = Math.round((size - logoSize) / 2);
  for (let y = 0; y < logoSize; y += 1) {
    for (let x = 0; x < logoSize; x += 1) {
      const from = (y * logoSize + x) * 4;
      const to = ((y + offset) * size + x + offset) * 4;
      const alpha = scaled.pixels[from + 3] / 255;
      for (let c = 0; c < 3; c += 1) out[to + c] = Math.round(scaled.pixels[from + c] * alpha + BG[c] * (1 - alpha));
      out[to + 3] = 255;
    }
  }
  return { width: size, height: size, pixels: out };
}

const source = decodePng(readFileSync(SOURCE));
const solid = onBackground(source);
const launchSizes = { 'mipmap-mdpi': 48, 'mipmap-hdpi': 72, 'mipmap-xhdpi': 96, 'mipmap-xxhdpi': 144, 'mipmap-xxxhdpi': 192 };
const splashSizes = {
  'drawable-port-mdpi': [320, 480], 'drawable-port-hdpi': [480, 800], 'drawable-port-xhdpi': [720, 1280],
  'drawable-port-xxhdpi': [960, 1600], 'drawable-port-xxxhdpi': [1280, 1920],
  'drawable-land-mdpi': [480, 320], 'drawable-land-hdpi': [800, 480], 'drawable-land-xhdpi': [1280, 720],
  'drawable-land-xxhdpi': [1600, 960], 'drawable-land-xxxhdpi': [1920, 1280],
  'drawable-mdpi': [320, 480], 'drawable-hdpi': [480, 800], 'drawable-xhdpi': [720, 1280],
  'drawable-xxhdpi': [960, 1600], 'drawable-xxxhdpi': [1280, 1920],
};

for (const [folder, size] of Object.entries(launchSizes)) {
  const target = resolve(RES, folder);
  mkdirSync(target, { recursive: true });
  const square = resize(solid, size);
  writeFileSync(resolve(target, 'ic_launcher.png'), encodePng(size, size, square.pixels));
  writeFileSync(resolve(target, 'ic_launcher_round.png'), encodePng(size, size, round(square).pixels));
  writeFileSync(resolve(target, 'ic_launcher_foreground.png'), encodePng(size, size, resize(source, size).pixels));
}

for (const [folder, [width, height]] of Object.entries(splashSizes)) {
  const target = resolve(RES, folder);
  mkdirSync(target, { recursive: true });
  const side = Math.min(width, height);
  const base = splash(solid, side);
  // Kanvas persegi -> kanvas sesuai rasio layar, logo tetap di tengah.
  const canvas = Buffer.alloc(width * height * 4);
  const offsetX = Math.round((width - side) / 2);
  const offsetY = Math.round((height - side) / 2);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const to = (y * width + x) * 4;
      const sx = Math.min(side - 1, Math.max(0, x - offsetX));
      const sy = Math.min(side - 1, Math.max(0, y - offsetY));
      const from = (sy * side + sx) * 4;
      canvas[to] = base.pixels[from];
      canvas[to + 1] = base.pixels[from + 1];
      canvas[to + 2] = base.pixels[from + 2];
      canvas[to + 3] = 255;
    }
  }
  writeFileSync(resolve(target, 'splash.png'), encodePng(width, height, canvas));
}
writeFileSync(resolve(RES, 'drawable/splash.png'), encodePng(512, 512, splash(solid, 512).pixels));
console.log('Ikon Android dibuat.');
