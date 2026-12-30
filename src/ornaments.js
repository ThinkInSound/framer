// Pattern tiles. Coordinates are in units of the band width: x runs along the
// frame from 0 to `pitch`, y runs across it from -0.5 (outside) to 0.5 (inside).
//  flat:  polygons, applied as relief that follows the moulding
//  solid: rounded or faceted studs sitting on the surface
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const TAU = Math.PI * 2;

function ribbon(f, x0, x1, w, n = 24) {
  const up = [], dn = [];
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n, y = f(x), d = (f(x + 1e-3) - f(x - 1e-3)) / 2e-3, l = Math.hypot(1, d);
    dn.push([x + (d / l) * w / 2, y - w / 2 / l]);
    up.push([x - (d / l) * w / 2, y + w / 2 / l]);
  }
  return [...dn, ...up.reverse()];
}
function lens(cx, cy, len, wid, a, n = 8) {
  const pts = [];
  for (let i = 0; i < 2 * n; i++) {
    const s = i < n ? 1 : -1, k = (i % n) / n, x = s * (0.5 - k) * len, y = s * Math.sin(Math.PI * k) * wid / 2;
    pts.push([cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)]);
  }
  return pts;
}
const disc = (x, y, r, n = 20) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(TAU * i / n), y + r * Math.sin(TAU * i / n)]);
const g = (...r) => rect(...r.map((v, i) => (i % 2 ? v / 7 - 0.5 : v / 7)));

export const PATTERNS = {
  none: { label: 'None' },
  greek: { label: 'Greek key', pitch: 8 / 7, whole: true,
    flat: () => [g(0, 0, 8, 1), g(0, 0, 1, 7), g(0, 6, 7, 7), g(6, 2, 7, 7), g(2, 2, 7, 3), g(2, 2, 3, 5), g(2, 4, 5, 5)] },
  braid: { label: 'Braid', pitch: 1.6, whole: true,
    flat: () => [ribbon(x => 0.36 * Math.sin(TAU * x / 1.6), 0, 1.6, 0.2), ribbon(x => -0.36 * Math.sin(TAU * x / 1.6), 0, 1.6, 0.2), disc(0.4, 0, 0.13), disc(1.2, 0, 0.13)] },
  wave: { label: 'Wave', pitch: 1.4, whole: true,
    flat: () => [ribbon(x => 0.33 * Math.sin(TAU * x / 1.4), 0, 1.4, 0.26)] },
  vine: { label: 'Vine and leaves', pitch: 1.8, whole: true,
    flat: () => [ribbon(x => 0.2 * Math.sin(TAU * x / 1.8), 0, 1.8, 0.13), lens(0.52, -0.2, 0.62, 0.3, -0.75), lens(1.42, 0.2, 0.62, 0.3, 0.75), disc(0.95, 0.32, 0.09), disc(0.05, -0.32, 0.09)] },
  dentil: { label: 'Dentil blocks', pitch: 0.7, flat: () => [rect(0.13, -0.5, 0.57, 0.5)] },
  flutes: { label: 'Reeded bars', pitch: 0.36, flat: () => [lens(0.18, 0, 1, 0.24, Math.PI / 2)] },
  chevron: { label: 'Chevrons', pitch: 0.5, flat: () => [[[0, -0.5], [0.24, -0.5], [0.54, 0], [0.24, 0.5], [0, 0.5], [0.3, 0]]] },
  beads: { label: 'Beads', pitch: 1.06, solid: () => [{ x: 0.53, y: 0, a: 1, b: 1 }] },
  beadReel: { label: 'Bead and reel', pitch: 1.75, solid: () => [{ x: 0.52, y: 0, a: 1, b: 1 }, { x: 1.2, y: 0, a: 0.24, b: 0.8 }, { x: 1.52, y: 0, a: 0.24, b: 0.8 }] },
  rope: { label: 'Twisted rope', pitch: 0.42, solid: () => [{ x: 0.21, y: 0, a: 1.15, b: 0.52, rot: 0.75 }] },
  laurel: { label: 'Laurel', pitch: 0.55, solid: () => [{ x: 0.3, y: 0.23, a: 0.72, b: 0.3, rot: 0.6 }, { x: 0.3, y: -0.23, a: 0.72, b: 0.3, rot: -0.6 }] },
  studs: { label: 'Diamond studs', pitch: 1.08, solid: () => [{ x: 0.54, y: 0, a: 1, b: 1, stud: true }] },
};

const petals = (n, r, a, b, off = 0) => Array.from({ length: n }, (_, i) => {
  const t = off + (TAU * i) / n;
  return { x: r * Math.cos(t), y: r * Math.sin(t), a, b, rot: t };
});
const star = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 ? 0.21 : 0.5, t = (TAU * i) / 10;
  return [r * Math.cos(t), r * Math.sin(t)];
});

const rosette = () => [...petals(8, 0.29, 0.4, 0.21), { x: 0, y: 0, a: 0.27, b: 0.27, up: 1.35 }];

// Corner pieces: unit size, with +x pointing at the outer corner.
export const CORNERS = {
  none: { label: 'None' },
  rosetteBlock: { label: 'Rosette on block', block: true, solid: rosette, scale: 0.86 },
  rosette: { label: 'Rosette', solid: rosette },
  block: { label: 'Plain block', block: true },
  fan: { label: 'Shell fan', solid: () => [-1.1, -0.55, 0, 0.55, 1.1].map(t => ({ x: 0.36 - 0.42 * Math.cos(t), y: 0.42 * Math.sin(t), a: 0.72, b: 0.2, rot: Math.PI - t })).concat({ x: 0.4, y: 0, a: 0.24, b: 0.24, up: 1.3 }) },
  quatrefoil: { label: 'Quatrefoil', flat: () => [disc(0.22, 0, 0.25), disc(-0.22, 0, 0.25), disc(0, 0.22, 0.25), disc(0, -0.22, 0.25)] },
  star: { label: 'Star', flat: () => [star] },
};

// Moulding profiles: [t, f] from the opening (t = 0) to the outer edge (t = 1);
// f = 1 is full depth, f = 0 is full depth minus the profile relief.
const curve = (f, n = 20) => Array.from({ length: n + 1 }, (_, i) => [i / n, f(i / n)]);
const land = (f, a, b) => t => f(Math.min(1, Math.max(0, (t - a) / (b - a))));
export const PROFILES = {
  flat: { label: 'Flat', pts: W => [[0, 0], [1 / W, 1], [1 - 1 / W, 1], [1, 0]], maxDrop: 1 },
  channel: { label: 'Channel', pts: () => {
    const rim = (c, r) => Array.from({ length: 9 }, (_, i) => { const a = Math.PI * (1 - i / 8); return [c + r * Math.cos(a), 0.35 + 0.65 * Math.sin(a)]; });
    return [[0, 0.35], ...rim(0.075, 0.06), ...rim(0.925, 0.06), [1, 0.35]];
  } },
  bevelIn: { label: 'Bevel towards picture', pts: () => [[0, 0], [0.86, 1], [1, 1]] },
  bevelOut: { label: 'Bevel towards wall', pts: () => [[0, 1], [0.14, 1], [1, 0]] },
  round: { label: 'Half round', pts: () => curve(t => Math.sin(Math.PI * (0.08 + 0.84 * t))) },
  cove: { label: 'Cove', pts: () => curve(land(t => 1 - Math.sqrt(1 - t * t), 0.05, 0.88)) },
  ogee: { label: 'Ogee', pts: () => curve(land(t => 0.5 - 0.5 * Math.cos(Math.PI * t), 0.12, 0.85)) },
  scoop: { label: 'Scoop', pts: () => curve(land(t => 1 - Math.sin(Math.PI * t), 0.1, 0.9)) },
  steps: { label: 'Steps', pts: () => [[0, 0], [0.3, 0], [0.3, 0.5], [0.62, 0.5], [0.62, 1], [1, 1]] },
};
