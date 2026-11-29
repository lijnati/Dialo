// Procedural 16-bit scenes, ported from the pixel-meadow-ui skill's assets/pixel-scene.js (presets meadow
// and highland: the two this site uses). Draws into a low-res buffer and upscales with `image-rendering: pixelated`.
// Browser-only: call from an effect, never during render.

type RGB = [number, number, number];
type Rand = () => number;
export type Preset = "meadow" | "highland";
export type SceneOptions = { preset: Preset; seed: number; pixel?: number; sky?: string[]; sunX?: number; sunY?: number; textSafe?: boolean };

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const bayer = (x: number, y: number) => BAYER[(y & 3) * 4 + (x & 3)]!;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const hex = (h: string): RGB => {
  h = h.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
const hexes = (a: string[]) => a.map(hex);
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function rng(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(x: number, y: number, s: number) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695040)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function sampleStops(stops: RGB[], t: number): RGB {
  t = clamp(t, 0, 1) * (stops.length - 1);
  const i = Math.min(Math.floor(t), stops.length - 2);
  return mix(stops[i]!, stops[i + 1]!, t - i);
}

class Buf {
  d: Uint8ClampedArray<ArrayBuffer>;
  constructor(
    readonly w: number,
    readonly h: number
  ) {
    this.d = new Uint8ClampedArray(w * h * 4);
  }
  set(x: number, y: number, c: RGB) {
    x = x | 0;
    y = y | 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.d[i] = c[0];
    this.d[i + 1] = c[1];
    this.d[i + 2] = c[2];
    this.d[i + 3] = 255;
  }
  get(x: number, y: number): RGB {
    const i = (clamp(y | 0, 0, this.h - 1) * this.w + clamp(x | 0, 0, this.w - 1)) * 4;
    return [this.d[i]!, this.d[i + 1]!, this.d[i + 2]!];
  }
}

// Banded, ordered-dithered vertical gradient: the classic 16-bit sky.
function sky(b: Buf, stops: RGB[], L: number) {
  for (let y = 0; y < b.h; y++) {
    const v = (y / (b.h - 1)) * (L - 1);
    const base = Math.floor(v),
      frac = v - base;
    for (let x = 0; x < b.w; x++) b.set(x, y, sampleStops(stops, (base + (frac > bayer(x, y) ? 1 : 0)) / (L - 1)));
  }
}

function sun(b: Buf, cx: number, cy: number, r: number, core: RGB, halo: RGB) {
  const R = r * 4.2;
  for (let y = Math.floor(cy - R); y <= cy + R; y++) {
    for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r) {
        b.set(x, y, d > r - 1.2 ? mix(core, halo, 0.35) : core);
        continue;
      }
      if (d > R) continue;
      const q = Math.floor(Math.pow(1 - (d - r) / (R - r), 1.8) * 0.75 * 4 + bayer(x, y)) / 4;
      if (q > 0) b.set(x, y, mix(b.get(x, y), halo, q));
    }
  }
}

// Puffy cumulus from overlapping circles with a flat base and crunchy edges.
function cloud(b: Buf, cx: number, cy: number, w: number, h: number, pal: RGB[], R: Rand, seed: number) {
  const n = 3 + Math.floor(w / (h * 0.9));
  const puffs: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    const pr = h * (0.42 + 0.58 * Math.sin(Math.PI * u)) * (0.78 + R() * 0.4);
    puffs.push({ x: cx - w / 2 + u * w + (R() - 0.5) * w * 0.08, y: cy - pr * 0.25 + (R() - 0.5) * h * 0.2, r: pr });
  }
  const base = cy + h * 0.32,
    top = cy - h * 1.3;
  for (let y = Math.floor(top); y <= base; y++) {
    for (let x = Math.floor(cx - w / 2 - h); x <= cx + w / 2 + h; x++) {
      let best = -1,
        bp = puffs[0]!;
      for (const p of puffs) {
        const depth = p.r - Math.hypot(x - p.x, y - p.y) + (hash(x, y, seed) - 0.5) * 1.6;
        if (depth > best) {
          best = depth;
          bp = p;
        }
      }
      if (best < 0) continue;
      const vt = (y - top) / (base - top);
      const lit = ((y - bp.y) / bp.r) * 0.55 + ((x - bp.x) / bp.r) * -0.15;
      let s = 0.5 * vt + 0.5 * (lit * 0.5 + 0.5) + (bayer(x, y) - 0.5) * 0.14;
      if (best < 1.2) s += 0.12;
      b.set(x, y, s < 0.48 ? pal[0]! : s < 0.7 ? pal[1]! : pal[2]!);
    }
  }
}

type Layer = { base: number; waves: [number, number, number][]; colors: RGB[]; rim?: number; trees?: number; treeColor?: RGB; mesa?: [number, number, number]; slopeK?: number };
type Ridge = (x: number) => number;

function hill(b: Buf, layer: Layer, seed: number): Ridge {
  const ridge: Ridge = (x) => {
    let y = layer.base;
    for (const [amp, freq, ph] of layer.waves) y += amp * Math.sin(x * freq + ph);
    if (layer.mesa) {
      // flat-topped table mountains (ambas)
      const [hgt, freq, ph] = layer.mesa;
      y -= hgt * clamp((Math.sin(x * freq + ph) + Math.sin(x * freq * 2.3 + ph * 1.7) * 0.35 + 0.1) * 2.6, 0, 1);
    }
    return Math.round(y);
  };
  const [rim, light, body, dark] = layer.colors as [RGB, RGB, RGB, RGB];
  for (let x = 0; x < b.w; x++) {
    const ry = ridge(x);
    const slope = ridge(x + 2) - ridge(x - 2);
    for (let y = Math.max(0, ry); y < b.h; y++) {
      const depth = y - ry;
      if (depth < (layer.rim ?? 2)) {
        b.set(x, y, rim);
        continue;
      }
      const dn = depth / Math.max(8, b.h - ry);
      let v = 0.32 + slope * (layer.slopeK ?? 0.18) + dn * 0.55 + (hash(x, y >> 1, seed) - 0.5) * 0.28;
      v += (bayer(x, y) - 0.5) * 0.18;
      let c = v < 0.38 ? light : v < 0.7 ? body : dark;
      const h = hash(x, y, seed + 9);
      if (h > 0.975) c = light;
      else if (h < 0.02) c = dark;
      b.set(x, y, c);
    }
  }
  if (layer.trees) {
    const R = rng(seed + 3);
    for (let x = 0; x < b.w; x++) {
      if (R() > layer.trees) continue;
      const ry = ridge(x),
        th = 2 + Math.floor(R() * 4),
        tw = 1 + Math.floor(R() * 2);
      for (let yy = 0; yy < th; yy++)
        for (let xx = -tw; xx <= tw; xx++) if (Math.abs(xx) <= tw - (yy === th - 1 ? 1 : 0)) b.set(x + xx, ry - yy, layer.treeColor ?? dark);
    }
  }
  return ridge;
}

type FlowerPal = { white: RGB; yellow: RGB; center: RGB; centerDark?: RGB; shade: RGB; stem: RGB; yellowChance?: number };

// Small meadow flowers. Size grows toward the viewer.
function meadowFlowers(b: Buf, ridge: Ridge, density: number, horizon: number, pal: FlowerPal, R: Rand) {
  const count = Math.round(b.w * (b.h - horizon) * density);
  for (let i = 0; i < count; i++) {
    const x = Math.floor(R() * b.w);
    const ry = ridge(x) + 2;
    const y = Math.floor(ry + Math.pow(R(), 0.7) * (b.h - ry));
    if (y >= b.h) continue;
    const s = (y - horizon) / (b.h - horizon);
    const petal = R() < (pal.yellowChance ?? 0.12) ? pal.yellow : pal.white;
    if (s < 0.3) {
      b.set(x, y, petal);
      continue;
    }
    if (s < 0.62) {
      b.set(x, y, pal.center);
      b.set(x - 1, y, petal);
      b.set(x + 1, y, petal);
      b.set(x, y - 1, petal);
      b.set(x, y + 1, pal.shade);
      continue;
    }
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const m = Math.abs(dx) + Math.abs(dy);
        if (m === 0 || (m === 1 && (dx === 1 || dy === 1))) b.set(x + dx, y + dy, m === 0 ? pal.center : (pal.centerDark ?? pal.center));
        else if (m <= 2 && !(Math.abs(dx) === 2 && Math.abs(dy) === 2)) b.set(x + dx, y + dy, dy > 0 ? pal.shade : petal);
      }
    b.set(x, y + 3, pal.stem);
  }
}

function grassTufts(b: Buf, ridge: Ridge, count: number, pal: [RGB, RGB], R: Rand) {
  for (let i = 0; i < count; i++) {
    const x = Math.floor(R() * b.w);
    const ry = ridge(x);
    const y = Math.floor(ry + 3 + R() * (b.h - ry));
    const hgt = 2 + Math.floor(R() * 3);
    const c = R() > 0.5 ? pal[0] : pal[1];
    for (let k = 0; k < hgt; k++) b.set(x + (k === hgt - 1 && R() > 0.5 ? 1 : 0), y - k, c);
  }
}

type TreePal = { trunk: RGB; trunkDark: RGB; leaf: RGB; leafLight: RGB; leafDark: RGB };

// Flat-crowned acacia: thin forked trunk and a wide layered umbrella canopy.
function acacia(b: Buf, x: number, y: number, s: number, P: TreePal, R: Rand) {
  const th = Math.round(s * 1.05),
    cw = s * 1.5,
    ch = Math.max(2, s * 0.34);
  const top = y - th;
  const n = s > 10 ? 5 : 3;
  const clumps: { x: number; y: number; rx: number; ry: number }[] = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1) - 0.5;
    clumps.push({ x: x + u * cw * 1.1 + (R() - 0.5) * s * 0.2, y: top - ch * 0.4 + Math.abs(u) * ch * 0.5 + (R() - 0.5) * ch * 0.4, rx: cw * (0.32 + R() * 0.12), ry: ch * (0.55 + R() * 0.2) });
  }
  for (let k = 0; k < th * 0.55; k++) {
    b.set(x, y - k, P.trunk);
    if (s > 7) b.set(x + 1, y - k, P.trunkDark);
  }
  const fork = y - th * 0.55;
  for (const c of clumps) {
    const steps = Math.ceil(Math.hypot(c.x - x, c.y - fork));
    for (let t = 0; t <= steps; t++) b.set(x + ((c.x - x) * t) / steps, fork + ((c.y - fork) * t) / steps, P.trunk);
  }
  for (const c of clumps)
    for (let yy = Math.floor(c.y - c.ry); yy <= c.y + c.ry; yy++)
      for (let xx = Math.floor(c.x - c.rx); xx <= c.x + c.rx; xx++) {
        const d = ((xx - c.x) / c.rx) ** 2 + ((yy - c.y) / c.ry) ** 2 + (hash(xx, yy, 21) - 0.5) * 0.35;
        if (d > 1) continue;
        const v = (yy - (c.y - c.ry)) / (2 * c.ry) + (hash(xx, yy, 4) - 0.5) * 0.3;
        b.set(xx, yy, v < 0.3 ? P.leafLight : v < 0.75 ? P.leaf : P.leafDark);
      }
}

type HutPal = { wall: RGB; wallDark: RGB; door: RGB; roof: RGB; roofDark: RGB };

// Round hut with a conical thatched roof (tukul).
function hut(b: Buf, x: number, y: number, s: number, P: HutPal) {
  const w = Math.max(4, Math.round(s)),
    wh = Math.max(3, Math.round(s * 0.55)),
    rh = Math.max(3, Math.round(s * 0.75));
  for (let yy = 0; yy < wh; yy++) for (let xx = -w / 2; xx <= w / 2; xx++) b.set(x + xx, y - yy, xx > w * 0.15 ? P.wallDark : P.wall);
  for (let yy = 0; yy < Math.max(2, wh * 0.7); yy++) {
    b.set(x - 1, y - yy, P.door);
    b.set(x, y - yy, P.door);
  }
  for (let yy = 0; yy < rh; yy++) {
    const half = (w / 2 + 1.5) * (1 - yy / rh);
    for (let xx = -half; xx <= half; xx++) b.set(x + xx, y - wh - yy, (yy % 2 === 0 && xx > 0) || xx > half * 0.4 ? P.roofDark : P.roof);
  }
  b.set(x, y - wh - rh, P.roofDark);
}

const PRESETS: Record<Preset, (b: Buf, R: Rand, seed: number, o: SceneOptions) => void> = {
  // Rolling green hills, warm sun, pastel clouds, daisies.
  meadow(b, R, seed, o) {
    const W = b.w,
      H = b.h;
    sky(b, hexes(o.sky ?? ["#3f7fc7", "#5f99d6", "#8fb6e2", "#d9c3c2", "#f2d2a8"]), 16);
    sun(b, W * (o.sunX ?? 0.87), H * (o.sunY ?? 0.13), Math.max(4, W * 0.032), hex("#fff3d6"), hex("#ffd98c"));
    const cpal = hexes(["#fbf3ea", "#ecc8bf", "#b8a6c9"]);
    const tall = H > W * 0.9;
    const nc = tall ? 4 : Math.round(W / 34);
    for (let i = 0; i < nc; i++) {
      const cw = W * (tall ? 0.35 + R() * 0.3 : 0.08 + R() * 0.16),
        ch = cw * (0.2 + R() * 0.12);
      let cx = R() * W * 1.1 - W * 0.05;
      const cy = H * (0.04 + Math.pow(R(), 1.4) * 0.36);
      // Keep the headline band clear.
      if (!tall && cy > H * 0.12 && Math.abs(cx - W / 2) < W * 0.3 + cw / 2) cx = cx < W / 2 ? W * (0.02 + R() * 0.14) - cw * 0.2 : W * (0.98 - R() * 0.14) + cw * 0.2;
      // textSafe (Dialo): no cloud behind centered copy at all, so white text keeps its contrast.
      if (o.textSafe && (tall || Math.abs(cx - W / 2) < W * 0.3 + cw / 2)) continue;
      cloud(b, cx, cy, cw, ch, cpal, R, seed + i);
    }
    const L: Layer[] = [
      { base: H * 0.5, waves: [[H * 0.03, 0.021, R() * 6], [H * 0.015, 0.06, R() * 6]], colors: hexes(["#9cc28a", "#88b07a", "#77a06e", "#6a9466"]), trees: 0.08, treeColor: hex("#4c7a4a") },
      { base: H * 0.58, waves: [[H * 0.06, 0.012, R() * 6], [H * 0.02, 0.04, R() * 6]], colors: hexes(["#c9e06a", "#9cc94a", "#79ad35", "#5f962b"]) },
      { base: H * 0.68, waves: [[H * 0.07, 0.009, R() * 6], [H * 0.02, 0.031, R() * 6]], colors: hexes(["#d7ea78", "#a6d24c", "#7cb534", "#5a9426"]) },
      { base: H * 0.8, waves: [[H * 0.06, 0.011, R() * 6], [H * 0.015, 0.05, R() * 6]], colors: hexes(["#bfe063", "#8cc23f", "#5f9a2a", "#3f7a1f"]) },
    ];
    const fpal: FlowerPal = { white: hex("#fbfbf2"), yellow: hex("#ffe36a"), center: hex("#f2c230"), centerDark: hex("#d79a1e"), shade: hex("#d9dccb"), stem: hex("#3c7420"), yellowChance: 0.08 };
    L.forEach((layer, i) => {
      const ridge = hill(b, layer, seed + i * 17);
      if (i >= 1) grassTufts(b, ridge, Math.round(W * (i * 0.6)), [hex("#4f8a26"), hex("#c6e36d")], R);
      if (i >= 2) meadowFlowers(b, ridge, 0.004 + i * 0.005, H * 0.6, fpal, R);
    });
  },

  // Golden-hour highlands: flat-topped table mountains, warm grass, acacias, round huts, yellow daisies.
  highland(b, R, seed, o) {
    const W = b.w,
      H = b.h,
      tall = H > W * 0.9;
    sky(b, hexes(o.sky ?? ["#3d86c6", "#6aa7d6", "#a9c9de", "#f1d3a1", "#f7b77a"]), 16);
    sun(b, W * (o.sunX ?? 0.2), H * (o.sunY ?? 0.3), Math.max(4, W * 0.03), hex("#fff4d6"), hex("#ffd38a"));
    const cpal = hexes(["#fff6ea", "#f2cfb0", "#c7a6b4"]);
    for (let i = 0; i < (tall ? 3 : 6); i++) {
      const cw = W * (tall ? 0.4 : 0.1 + R() * 0.12);
      let cx = R() * W;
      const cy = H * (0.05 + R() * 0.2);
      if (!tall && cy > H * 0.13 && Math.abs(cx - W / 2) < W * 0.3) cx = cx < W / 2 ? W * 0.12 * R() : W * (1 - 0.12 * R());
      if (o.textSafe && (tall || Math.abs(cx - W / 2) < W * 0.3 + cw / 2)) continue;
      cloud(b, cx, cy, cw, cw * 0.18, cpal, R, seed + i * 5);
    }
    const L: Layer[] = [
      { base: H * 0.58, waves: [[H * 0.008, 0.06, R() * 6]], mesa: [H * 0.085, 0.016, R() * 6], colors: hexes(["#c9b3c4", "#9c93b4", "#928aab", "#8981a2"]), rim: 1, slopeK: 0.05 },
      { base: H * 0.63, waves: [[H * 0.025, 0.018, R() * 6], [H * 0.01, 0.06, R() * 6]], colors: hexes(["#c8c98a", "#94a36a", "#8a9a62", "#7f915b"]), rim: 1, trees: 0.03, treeColor: hex("#5f7348") },
      { base: H * 0.67, waves: [[H * 0.035, 0.012, R() * 6], [H * 0.012, 0.05, R() * 6]], colors: hexes(["#f0d27a", "#d2b85a", "#b9a748", "#9c9a44"]) },
      { base: H * 0.76, waves: [[H * 0.05, 0.01, R() * 6], [H * 0.012, 0.045, R() * 6]], colors: hexes(["#d9d47a", "#9fb24a", "#7e9a35", "#5f7f27"]) },
    ];
    const tree: TreePal = { trunk: hex("#4a3426"), trunkDark: hex("#33241a"), leaf: hex("#5e7a2e"), leafLight: hex("#86a043"), leafDark: hex("#3f5a22") };
    const hutP: HutPal = { wall: hex("#c49a6c"), wallDark: hex("#a27b52"), door: hex("#4a3426"), roof: hex("#d9b56a"), roofDark: hex("#a9853f") };
    const fpal: FlowerPal = { white: hex("#fff3c4"), yellow: hex("#ffd23a"), center: hex("#e59a1c"), centerDark: hex("#b8730f"), shade: hex("#d7b44a"), stem: hex("#4f6b22"), yellowChance: 0.85 };
    L.forEach((layer, i) => {
      const ridge = hill(b, layer, seed + i * 13);
      if (i === 2) {
        for (let k = 0; k < (tall ? 2 : 4); k++) {
          const x = W * (k % 2 ? 0.62 + R() * 0.3 : 0.06 + R() * 0.28);
          acacia(b, x, ridge(x | 0) + 2, Math.max(5, W * 0.03), tree, R);
        }
        const hx = W * (0.74 + R() * 0.12);
        hut(b, hx, ridge(hx | 0) + 3, Math.max(5, W * 0.016), hutP);
        hut(b, hx + W * 0.03, ridge((hx + W * 0.03) | 0) + 3, Math.max(4, W * 0.012), hutP);
      }
      if (i === 3) {
        grassTufts(b, ridge, Math.round(W * 1.2), [hex("#5f7f27"), hex("#e3d77a")], R);
        const x = W * (tall ? 0.85 : 0.07 + R() * 0.05);
        acacia(b, x, ridge(x | 0) + 4, Math.max(9, W * 0.07), tree, R);
        meadowFlowers(b, ridge, 0.012, H * 0.66, fpal, R);
      }
    });
  },
};

/** Paints the scene for a canvas of css size cw x ch. Returns the low-res image. */
export function paint(cw: number, ch: number, o: SceneOptions): ImageData {
  const px = o.pixel ?? clamp(Math.round(cw / 340), 3, 6);
  const w = Math.max(40, Math.ceil(cw / px)),
    h = Math.max(30, Math.ceil(ch / px));
  const b = new Buf(w, h);
  PRESETS[o.preset](b, rng(o.seed), o.seed, o);
  return new ImageData(b.d, w, h);
}
