// Generates the PWA icons in public/icons with no dependencies: node scripts/make-icons.mjs
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");
mkdirSync(out, { recursive: true });

const INDIGO = [0x2e, 0x2f, 0x8f];
const WHITE = [0xff, 0xff, 0xff];
const ORANGE = [0xff, 0x7a, 0x1a];
const INK = [0x19, 0x1a, 0x3a];

/** Signed distance to a rounded rectangle (unit coordinates). */
function rrect(x, y, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const hx = (x1 - x0) / 2 - r, hy = (y1 - y0) / 2 - r;
  const dx = Math.abs(x - cx) - hx, dy = Math.abs(y - cy) - hy;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

/** Layers: [distanceFn, colour]. Painted in order with 1-px antialiasing. */
function layers({ round, scale }) {
  const s = (v) => 0.5 + (v - 0.5) * scale;
  const R = (x0, y0, x1, y1, r) => (x, y) => rrect(x, y, s(x0), s(y0), s(x1), s(y1), r * scale);
  return [
    [round ? (x, y) => rrect(x, y, 0, 0, 1, 1, 0.22) : () => -1, INDIGO],
    [R(0.24, 0.29, 0.76, 0.77, 0.07), WHITE],
    [R(0.24, 0.29, 0.76, 0.43, 0.07), INK],
    [R(0.24, 0.39, 0.76, 0.43, 0), INK],
    [R(0.335, 0.22, 0.385, 0.35, 0.025), WHITE],
    [R(0.615, 0.22, 0.665, 0.35, 0.025), WHITE],
    [R(0.31, 0.5, 0.45, 0.6, 0.025), [0xcd, 0xce, 0xf2]],
    [R(0.55, 0.5, 0.69, 0.6, 0.025), ORANGE],
    [R(0.31, 0.64, 0.45, 0.72, 0.025), [0xcd, 0xce, 0xf2]],
  ];
}

function render(size, opts) {
  const ls = layers(opts);
  const px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5) / size, y = (j + 0.5) / size;
      let r = 0, g = 0, b = 0, a = 0;
      for (const [d, c] of ls) {
        const cov = Math.min(1, Math.max(0, 0.5 - d(x, y) * size));
        if (cov <= 0) continue;
        r = r * (1 - cov) + c[0] * cov;
        g = g * (1 - cov) + c[1] * cov;
        b = b * (1 - cov) + c[2] * cov;
        a = a * (1 - cov) + cov;
      }
      const o = (j * size + i) * 4;
      // un-premultiply
      px[o] = a ? Math.round(r / Math.max(a, 1e-6)) : 0;
      px[o + 1] = a ? Math.round(g / Math.max(a, 1e-6)) : 0;
      px[o + 2] = a ? Math.round(b / Math.max(a, 1e-6)) : 0;
      px[o + 3] = Math.round(a * 255);
    }
  }
  return png(size, size, px);
}

/** Monochrome badge (white on transparent) for Android's status bar. */
function badge(size) {
  const ls = layers({ round: false, scale: 1.25 }).slice(1, 6);
  const px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i + 0.5) / size, y = (j + 0.5) / size;
    const inside = Math.min(...ls.map(([d]) => d(x, y)));
    const cov = Math.min(1, Math.max(0, 0.5 - inside * size));
    const o = (j * size + i) * 4;
    px.fill(255, o, o + 3);
    px[o + 3] = Math.round(cov * 255);
  }
  return png(size, size, px);
}

function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

writeFileSync(join(out, "icon-192.png"), render(192, { round: true, scale: 1 }));
writeFileSync(join(out, "icon-512.png"), render(512, { round: true, scale: 1 }));
writeFileSync(join(out, "maskable-512.png"), render(512, { round: false, scale: 0.8 }));
writeFileSync(join(out, "apple-touch-icon.png"), render(180, { round: false, scale: 0.9 }));
writeFileSync(join(out, "badge-96.png"), badge(96));
writeFileSync(
  join(out, "icon.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#11704A"/><rect x="24" y="29" width="52" height="48" rx="7" fill="#fff"/><path d="M31 29h38a7 7 0 0 1 7 7v7H24v-7a7 7 0 0 1 7-7z" fill="#15211B"/><rect x="33.5" y="22" width="5" height="13" rx="2.5" fill="#fff"/><rect x="61.5" y="22" width="5" height="13" rx="2.5" fill="#fff"/><rect x="31" y="50" width="14" height="10" rx="2.5" fill="#CFE3D7"/><rect x="55" y="50" width="14" height="10" rx="2.5" fill="#F5C542"/><rect x="31" y="64" width="14" height="8" rx="2.5" fill="#CFE3D7"/></svg>\n`,
);
console.log("icons written to", out);
