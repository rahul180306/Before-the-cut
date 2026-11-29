import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const PUBLIC_DIR = path.join(process.cwd(), 'public');

// CRC32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // Filter type 0 (None)
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function renderBrandIcon(size, { maskable = false } = {}) {
  const rgba = Buffer.alloc(size * size * 4);

  // Brand palette
  const cream = [251, 248, 233, 255]; // #FBF8E9
  const ink = [30, 28, 26, 255];      // #1E1C1A
  const gold = [242, 189, 66, 255];   // #F2BD42
  const lilac = [238, 219, 255, 255]; // #EEDBFF

  // Safe zone scale: maskable keeps entire mark inside central 68% (16% padding per side)
  const scale = maskable ? 0.68 : 0.84;
  const cx = size / 2;
  const cy = size / 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let color = cream;

      // Normalized coords in [-1, 1] relative to artwork area
      const nx = (x - cx) / (size * 0.5 * scale);
      const ny = (y - cy) / (size * 0.5 * scale);

      // Rounded tailoring tag card background
      const cardW = 0.86;
      const cardH = 0.86;
      const r = 0.22;
      const qx = Math.abs(nx) - (cardW - r);
      const qy = Math.abs(ny) - (cardH - r);
      const sdfCard =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;

      if (sdfCard <= 0) {
        color = ink;
      } else if (sdfCard > 0 && !maskable) {
        // Subtle editorial gold drop offset inside card area
        const sx = nx - 0.07;
        const sy = ny - 0.07;
        const sqx = Math.abs(sx) - (cardW - r);
        const sqy = Math.abs(sy) - (cardH - r);
        const sdfShadow =
          Math.hypot(Math.max(sqx, 0), Math.max(sqy, 0)) + Math.min(Math.max(sqx, sqy), 0) - r;
        if (sdfShadow <= 0) {
          color = gold;
        }
      }

      if (sdfCard <= -0.05) {
        // Dashed cut line horizontally near bottom inside ink badge
        if (Math.abs(ny - 0.48) < 0.032 && Math.abs(nx) < 0.56) {
          const dash = Math.floor((nx + 1) * 9) % 2;
          if (dash === 0) color = lilac;
        }

        // Crossed tailor shears blades in marigold gold
        const dBlade1 = distToSegment(nx, ny, -0.34, 0.22, 0.44, -0.34);
        const dBlade2 = distToSegment(nx, ny, -0.34, -0.22, 0.44, 0.34);
        if (dBlade1 < 0.068 || dBlade2 < 0.068) {
          color = gold;
        }

        // Two circular finger loops on left
        const dLoop1 = Math.abs(Math.hypot(nx + 0.36, ny - 0.24) - 0.14);
        const dLoop2 = Math.abs(Math.hypot(nx + 0.36, ny + 0.24) - 0.14);
        if (dLoop1 < 0.048 || dLoop2 < 0.048) {
          color = cream;
        }

        // Pivot pin in cream
        if (Math.hypot(nx - 0.04, ny) < 0.045) {
          color = cream;
        }
      }

      const idx = (y * size + x) * 4;
      rgba[idx] = color[0];
      rgba[idx + 1] = color[1];
      rgba[idx + 2] = color[2];
      rgba[idx + 3] = color[3];
    }
  }

  return encodePng(size, size, rgba);
}

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#FBF8E9"/>
  <rect x="64" y="64" width="384" height="384" rx="72" fill="#1E1C1A"/>
  <line x1="156" y1="304" x2="366" y2="164" stroke="#F2BD42" stroke-width="28" stroke-linecap="round"/>
  <line x1="156" y1="208" x2="366" y2="348" stroke="#F2BD42" stroke-width="28" stroke-linecap="round"/>
  <circle cx="164" cy="310" r="34" fill="none" stroke="#FBF8E9" stroke-width="20"/>
  <circle cx="164" cy="202" r="34" fill="none" stroke="#FBF8E9" stroke-width="20"/>
  <circle cx="266" cy="256" r="11" fill="#FBF8E9"/>
  <line x1="130" y1="382" x2="382" y2="382" stroke="#EEDBFF" stroke-width="14" stroke-dasharray="26 22" stroke-linecap="round"/>
</svg>
`;

fs.writeFileSync(path.join(PUBLIC_DIR, 'icon.svg'), ICON_SVG, 'utf8');
fs.writeFileSync(path.join(PUBLIC_DIR, 'pwa-192x192.png'), renderBrandIcon(192));
fs.writeFileSync(path.join(PUBLIC_DIR, 'pwa-512x512.png'), renderBrandIcon(512));
fs.writeFileSync(
  path.join(PUBLIC_DIR, 'pwa-maskable-512x512.png'),
  renderBrandIcon(512, { maskable: true })
);
fs.writeFileSync(path.join(PUBLIC_DIR, 'apple-touch-icon.png'), renderBrandIcon(180));

console.log('[pwa] Generated public/icon.svg, pwa-192x192.png, pwa-512x512.png, pwa-maskable-512x512.png, and apple-touch-icon.png');
