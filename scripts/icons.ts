// Generates the PWA icons and iOS launch images from the prototype palette. No dependencies.
// Run: npm run icons   (writes web/public/icons/*.png, web/public/apple-touch-icon.png, web/public/icons/icon.svg)
// Navy ground (#16213A to #0E1626), amber breathing circle (#F0C978, #C98F3A, #8A5E25), a soft amber halo and ring.
import { deflateSync, crc32 } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const NAVY = hex("#0E1626");
const NAVY_HI = hex("#16213A");
const AMBER = hex("#E2B25A");
const DISC: Array<[number, Rgb]> = [
  [0, hex("#F0C978")],
  [0.6, hex("#C98F3A")],
  [1, hex("#8A5E25")],
];

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
function stops(s: Array<[number, Rgb]>, t: number): Rgb {
  t = clamp01(t);
  for (let i = 1; i < s.length; i++) {
    const [t1, c1] = s[i]!;
    const [t0, c0] = s[i - 1]!;
    if (t <= t1) return mix(c0, c1, (t - t0) / (t1 - t0));
  }
  return s[s.length - 1]![1];
}

/**
 * Draw the mark. `unit` is the icon size the mark is scaled to (the full width for icons, a smaller box for launch images).
 * The ring sits at 0.38 of `unit`, inside the 0.40 maskable safe zone, so one design serves "any" and "maskable".
 */
function render(w: number, h: number, unit: number, gradientGround: boolean): Uint8Array {
  const px = new Uint8Array(w * h * 3);
  const cx = w / 2;
  const cy = h / 2;
  const R = 0.25 * unit;
  const ringR = 0.38 * unit;
  const ringW = Math.max(1, 0.012 * unit);
  const fx = cx - R + 0.8 * R;
  const fy = cy - R + 0.7 * R;
  const fr = Math.hypot(1.2 * R, 1.3 * R);
  const groundR = Math.hypot(unit / 2, unit / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const X = x + 0.5;
      const Y = y + 0.5;
      const d = Math.hypot(X - cx, Y - cy);
      let c: Rgb = gradientGround ? mix(NAVY_HI, NAVY, clamp01(d / (0.7 * groundR))) : d < groundR ? mix(NAVY_HI, NAVY, clamp01(d / (0.7 * groundR))) : NAVY;
      // Halo: soft amber glow just outside the disc (the prototype's box-shadow pulse, at rest).
      const halo = 0.22 * Math.exp(-(((d - R) / (0.09 * unit)) ** 2));
      if (d > R - 1) c = mix(c, AMBER, halo);
      // Thin outer ring (Stillpoint .st-breath-circle).
      const ring = clamp01(ringW / 2 - Math.abs(d - ringR) + 0.5) * 0.42;
      c = mix(c, AMBER, ring);
      // Disc with anti-aliased edge.
      const cover = clamp01(R - d + 0.5);
      if (cover > 0) c = mix(c, stops(DISC, Math.hypot(X - fx, Y - fy) / fr), cover);
      const i = (y * w + x) * 3;
      px[i] = Math.round(c[0]);
      px[i + 1] = Math.round(c[1]);
      px[i + 2] = Math.round(c[2]);
    }
  }
  return px;
}

function png(w: number, h: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB, no alpha (iOS home screen icons must be opaque)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/** iPhone launch images: [css width, css height, pixel ratio]. Portrait only (the app is portrait). */
export const LAUNCH_SCREENS: Array<[number, number, number]> = [
  [440, 956, 3], // 16 Pro Max
  [402, 874, 3], // 16 Pro
  [430, 932, 3], // 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
  [393, 852, 3], // 14 Pro, 15, 15 Pro, 16
  [428, 926, 3], // 12 Pro Max, 13 Pro Max, 14 Plus
  [390, 844, 3], // 12, 12 Pro, 13, 13 Pro, 14
  [375, 812, 3], // X, XS, 11 Pro, 12 mini, 13 mini
  [414, 896, 2], // XR, 11
  [414, 896, 3], // XS Max, 11 Pro Max
  [375, 667, 2], // SE 2nd and 3rd gen, 8
];

export const ICON_SIZES = [32, 120, 152, 167, 180, 192, 512];

function main() {
  const root = join(import.meta.dirname, "..", "web", "public");
  const dir = join(root, "icons");
  mkdirSync(dir, { recursive: true });
  for (const s of ICON_SIZES) writeFileSync(join(dir, `icon-${s}.png`), png(s, s, render(s, s, s, true)));
  writeFileSync(join(root, "apple-touch-icon.png"), png(180, 180, render(180, 180, 180, true)));
  for (const [cw, ch, r] of LAUNCH_SCREENS) {
    const w = cw * r;
    const h = ch * r;
    writeFileSync(join(dir, `launch-${w}x${h}.png`), png(w, h, render(w, h, Math.round(w * 0.4), false)));
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs><radialGradient id="g" cx="50%" cy="50%" r="70.7%"><stop offset="0" stop-color="#16213A"/><stop offset=".7" stop-color="#0E1626"/></radialGradient>
<radialGradient id="d" cx="40%" cy="35%" r="88%"><stop offset="0" stop-color="#F0C978"/><stop offset=".6" stop-color="#C98F3A"/><stop offset="1" stop-color="#8A5E25"/></radialGradient>
<radialGradient id="h"><stop offset=".6" stop-color="#E2B25A" stop-opacity=".22"/><stop offset="1" stop-color="#E2B25A" stop-opacity="0"/></radialGradient></defs>
<rect width="512" height="512" fill="url(#g)"/><circle cx="256" cy="256" r="210" fill="url(#h)"/>
<circle cx="256" cy="256" r="194.5" fill="none" stroke="#E2B25A" stroke-opacity=".42" stroke-width="6"/>
<circle cx="256" cy="256" r="128" fill="url(#d)"/></svg>
`;
  writeFileSync(join(dir, "icon.svg"), svg);
  console.log(`Wrote ${ICON_SIZES.length + 1} icons and ${LAUNCH_SCREENS.length} launch images to web/public.`);
}

if (process.argv[1] && import.meta.filename === process.argv[1]) main();
