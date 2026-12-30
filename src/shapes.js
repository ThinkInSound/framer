// A frame outline is a closed loop of matched samples: P[i] on the opening edge,
// Q[i] on the outer edge. The moulding is ruled between them, so any profile can
// be swept and corners mitre by themselves.
const TAU = Math.PI * 2;
export const lerp = (a, b, t) => a + (b - a) * t;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function miters(pts) {
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const l1 = dist(a, p), l2 = dist(p, b);
    const n1 = [(p[1] - a[1]) / l1, -(p[0] - a[0]) / l1];
    const n2 = [(b[1] - p[1]) / l2, -(b[0] - p[0]) / l2];
    const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    return [(n1[0] + n2[0]) / k, (n1[1] + n2[1]) / k];
  });
}

const arc = (cx, cy, rx, ry, a0, a1, n) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = lerp(a0, a1, i / n);
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });

// Curves are CCW and start at the bottom. `brk` marks true corners.
function baseCurve(shape, A, B) {
  switch (shape) {
    case 'oval':
    case 'circle': {
      const pts = arc(0, 0, A, B, -Math.PI / 2, Math.PI * 1.5, 240).slice(0, -1);
      return { pts, brk: [0], corners: [0, 60, 120, 180] };
    }
    case 'arch': {
      const ry = Math.min(A, B * 1.2), y = B - ry;
      const top = arc(0, y, A, ry, 0, Math.PI, 120);
      return { pts: [[-A, -B], [A, -B], ...top], brk: [0, 1], corners: [0, 1, 62] };
    }
    case 'gothic': {
      const ry = Math.min(A * Math.sqrt(3), B * 1.3), y = B - ry, k = ry / (A * Math.sqrt(3));
      const right = arc(-A, 0, 2 * A, 2 * A * k, 0, Math.PI / 3, 60).map(p => [p[0], p[1] + y]);
      const left = right.slice(0, -1).reverse().map(p => [-p[0], p[1]]);
      return { pts: [[-A, -B], [A, -B], ...right, ...left], brk: [0, 1, 62], corners: [0, 1, 62] };
    }
    case 'hexagon': {
      const c = Math.min(A * 0.5, B * 0.577);
      const pts = [[-A + c, -B], [A - c, -B], [A, 0], [A - c, B], [-A + c, B], [-A, 0]];
      return { pts, brk: [0, 1, 2, 3, 4, 5], corners: [0, 1, 2, 3, 4, 5] };
    }
    case 'octagon': {
      const c = Math.min(A, B) * 0.5858;
      const pts = [[-A + c, -B], [A - c, -B], [A, -B + c], [A, B - c], [A - c, B], [-A + c, B], [-A, B - c], [-A, -B + c]];
      return { pts, brk: [0, 1, 2, 3, 4, 5, 6, 7], corners: [0, 1, 2, 3, 4, 5, 6, 7] };
    }
    case 'heart': {
      // Left half only, continued past x = 0 as a convex loop; the builder trims
      // it at x = 0 and mirrors it, which mitres the cleft and the tip.
      const c = 0.55, t = 1.9, D = Math.hypot(c, t);
      const end = Math.atan2(-t, c) - Math.acos(1 / D) + TAU;
      const a = arc(-c, 0, 1, 1, Math.PI / 6, end, 150);
      const last = a[a.length - 1];
      const slope = (-t - last[1]) / (0 - last[0]);
      const E = 1.3;
      const raw = [...a, [0, -t], [E, -t + slope * E]];
      const sx = A / (1 + c), sy = (2 * B) / (1 + t);
      const pts = raw.map(([x, y]) => [x * sx, (y + (t - 1) / 2) * sy]);
      return { pts, brk: [0, 151], corners: [], half: true };
    }
  }
  throw new Error('Unknown shape ' + shape);
}

function rectSamples(A, B, L, F, ri, ro) {
  const a = A - L, b = B - L, X = a + F, Y = b + F;
  const n = ri > 0 || ro > 0 ? 16 : 0;
  const P = [], Q = [], brk = [], corners = [];
  [[-1, -1, Math.PI], [1, -1, Math.PI * 1.5], [1, 1, 0], [-1, 1, Math.PI / 2]].forEach(([sx, sy, a0]) => {
    for (let i = 0; i <= n; i++) {
      const g = n ? a0 + (Math.PI / 2) * (i / n) : 0, c = Math.cos(g), s = Math.sin(g);
      if (i === n / 2) { brk.push(P.length); corners.push(P.length); }
      P.push([sx * (a - ri) + ri * c, sy * (b - ri) + ri * s]);
      Q.push([sx * (X - ro) + ro * c, sy * (Y - ro) + ro * s]);
    }
  });
  return { P, Q, brk, corners, insert: [[-A, -B], [A, -B], [A, B], [-A, B]] };
}

// Straight stretches need extra samples before the outer edge can be modulated.
function densify(s, step) {
  const P = [], Q = [], map = [];
  const n = s.P.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    map[i] = P.length;
    const k = Math.max(1, Math.ceil(dist(s.Q[i], s.Q[j]) / step));
    for (let m = 0; m < k; m++) {
      const t = m / k;
      P.push([lerp(s.P[i][0], s.P[j][0], t), lerp(s.P[i][1], s.P[j][1], t)]);
      Q.push([lerp(s.Q[i][0], s.Q[j][0], t), lerp(s.Q[i][1], s.Q[j][1], t)]);
    }
  }
  return { ...s, P, Q, brk: s.brk.map(i => map[i]), corners: s.corners.map(i => map[i]) };
}

const WAVES = {
  scallop: x => Math.abs(Math.sin(Math.PI * x)),
  wave: x => 0.5 - 0.5 * Math.cos(TAU * x),
  points: x => 1 - Math.abs((((x % 1) + 1) % 1) * 2 - 1),
};

function modulateEdge(s, kind, amp, pitch) {
  s = densify(s, Math.min(1.2, pitch / 10));
  const n = s.Q.length, Q = s.Q.map(q => [...q]);
  s.brk.forEach((start, b) => {
    const stop = s.brk[(b + 1) % s.brk.length] + (b + 1 >= s.brk.length ? n : 0);
    const at = [0];
    for (let i = start; i < stop; i++) at.push(at[at.length - 1] + dist(s.Q[i % n], s.Q[(i + 1) % n]));
    const total = at[at.length - 1];
    const quad = s.brk.length === 1 ? 4 : 1; // keep smooth shapes symmetrical
    const count = Math.max(1, Math.round(total / pitch / quad)) * quad;
    for (let i = start + 1; i < stop; i++) {
      const u = s.Q[(i - 1) % n], v = s.Q[(i + 1) % n], l = dist(u, v);
      if (!l) continue;
      const d = amp * WAVES[kind]((at[i - start] / total) * count);
      Q[i % n] = [s.Q[i % n][0] + ((v[1] - u[1]) / l) * d, s.Q[i % n][1] - ((v[0] - u[0]) / l) * d];
    }
  });
  return { ...s, Q, Q0: s.Q };
}

export function makeOutline(p, A, B) {
  let s;
  if (p.shape === 'rect') {
    s = rectSamples(A, B, p.lip, p.face, p.openingRadius, p.outerRadius);
  } else {
    const c = baseCurve(p.shape, A, B), m = miters(c.pts), o = p.face - p.lip;
    s = {
      ...c, insert: c.pts,
      P: c.pts.map((q, i) => [q[0] - m[i][0] * p.lip, q[1] - m[i][1] * p.lip]),
      Q: c.pts.map((q, i) => [q[0] + m[i][0] * o, q[1] + m[i][1] * o]),
    };
  }
  return p.edge === 'plain' ? s : modulateEdge(s, p.edge, p.edgeAmp, p.edgePitch);
}

// A polyline you can walk by arc length, with smoothed directions.
export class Path {
  constructor(pts, closed) {
    this.pts = pts.filter((q, i) => i === 0 || dist(q, pts[i - 1]) > 1e-4);
    if (closed && dist(this.pts[0], this.pts[this.pts.length - 1]) < 1e-4) this.pts.pop();
    this.closed = closed;
    const P = this.pts, n = P.length, segs = closed ? n : n - 1;
    this.at = [0];
    const dir = [];
    for (let i = 0; i < segs; i++) {
      const a = P[i], b = P[(i + 1) % n], l = dist(a, b);
      dir.push([(b[0] - a[0]) / l, (b[1] - a[1]) / l]);
      this.at.push(this.at[i] + l);
    }
    this.length = this.at[segs];
    this.tan = P.map((_, i) => {
      const u = i > 0 ? dir[i - 1] : closed ? dir[segs - 1] : dir[0];
      const v = i < segs ? dir[i] : dir[segs - 1];
      const l = Math.hypot(u[0] + v[0], u[1] + v[1]) || 1;
      return [(u[0] + v[0]) / l, (u[1] + v[1]) / l];
    });
    this.segs = segs;
  }
  // Point at distance s, moved v to the left of travel (inwards on a CCW loop).
  point(s, v = 0) {
    if (this.closed) s = ((s % this.length) + this.length) % this.length;
    let lo = 0, hi = this.segs - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.at[m] <= s) lo = m; else hi = m - 1; }
    const n = this.pts.length, a = this.pts[lo], b = this.pts[(lo + 1) % n];
    const t = (s - this.at[lo]) / (this.at[lo + 1] - this.at[lo]);
    const ta = this.tan[lo], tb = this.tan[(lo + 1) % n], tt = Math.min(1, Math.max(0, t));
    let tx = lerp(ta[0], tb[0], tt), ty = lerp(ta[1], tb[1], tt);
    const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    return { x: lerp(a[0], b[0], t) - ty * v, y: lerp(a[1], b[1], t) + tx * v, angle: Math.atan2(ty, tx) };
  }
}

// Ornament follows the plain outline, not the scallops of a shaped edge.
const centreline = (s, t) => { const Q = s.Q0 ?? s.Q; return s.P.map((p, i) => [lerp(p[0], Q[i][0], t), lerp(p[1], Q[i][1], t)]); };

export function clipLeft(pts) { // part of a heart half-loop with x <= 0, open, cleft to tip
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    if (a[0] <= 0) out.push(a);
    if (a[0] * b[0] < 0) { const t = a[0] / (a[0] - b[0]); out.push([0, lerp(a[1], b[1], t)]); }
  }
  return out;
}

// Runs a repeating pattern of width `band` can follow without folding over itself.
export function patternRuns(s, t, band, extraTrim) {
  if (s.half) {
    const p = new Path(clipLeft(centreline(s, t)), false);
    const e = band * 0.62;
    return [subPath(p, e, p.length - e)];
  }
  const loop = new Path(centreline(s, t), true);
  const { pts } = loop, n = pts.length;
  const turn = i => {
    const a = pts[(i + n - 1) % n], q = pts[i], b = pts[(i + 1) % n];
    const x = Math.atan2(b[1] - q[1], b[0] - q[0]) - Math.atan2(q[1] - a[1], q[0] - a[0]);
    return { th: Math.abs(Math.atan2(Math.sin(x), Math.cos(x))), l: Math.min(dist(a, q), dist(q, b)) };
  };
  const info = pts.map((_, i) => {
    const { th, l } = turn(i), sharp = th > 0.35, r = sharp ? 0 : th > 1e-4 ? l / th : Infinity;
    return { th, r, corner: sharp || r < band * 0.7 };
  });
  // Corner samples belong together only when they sit on one tight bend.
  const joined = i => info[i].corner && info[(i + n - 1) % n].corner && dist(pts[i], pts[(i + n - 1) % n]) < band * 0.3;
  const first = info.findIndex((c, i) => c.corner && !joined(i));
  if (first < 0) return [loop];
  const groups = [];
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n;
    if (!info[i].corner) continue;
    const g = groups[groups.length - 1];
    if (g && joined(i)) { g.end = k; g.th += info[i].th; g.r = Math.min(g.r, info[i].r); }
    else groups.push({ start: k, end: k, th: info[i].th, r: info[i].r });
  }
  const trim = g => Math.max(Math.max(0, band / 2 - g.r) * Math.tan(Math.min(g.th, 2.1) / 2), extraTrim);
  return groups.map((g, i) => {
    const h = groups[(i + 1) % groups.length], to = h.start + (i + 1 === groups.length ? n : 0);
    const seg = [];
    for (let k = g.end; k <= to; k++) seg.push(pts[(first + k) % n]);
    if (seg.length < 2) return null;
    const p = new Path(seg, false), a = trim(g), b = p.length - trim(h);
    return b - a > 1 ? subPath(p, a, b) : null;
  }).filter(Boolean);
}

function subPath(p, a, b) {
  const pt = s => { const q = p.point(s); return [q.x, q.y]; };
  const mid = p.pts.filter((_, i) => p.at[i] > a + 1e-3 && p.at[i] < b - 1e-3);
  return new Path([pt(a), ...mid, pt(b)], false);
}

export function cornerSpots(s, t = 0.5) {
  if (s.half) {
    const c = clipLeft(centreline(s, t)), a = c[0], b = c[c.length - 1];
    return [{ x: a[0], y: a[1], angle: Math.PI / 2 }, { x: b[0], y: b[1], angle: -Math.PI / 2 }];
  }
  return s.corners.map(i => {
    const p = s.P[i], q = (s.Q0 ?? s.Q)[i];
    return { x: lerp(p[0], q[0], t), y: lerp(p[1], q[1], t), angle: Math.atan2(q[1] - p[1], q[0] - p[0]) };
  });
}

// Whole centreline starting mid-bottom (or mid-top, reversed) for lettering.
export function textPath(s, t, top) {
  let pts = new Path(centreline(s, t), true).pts;
  if (top) pts = [...pts].reverse();
  const n = pts.length;
  let best = null;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    if (a[0] <= 0 && b[0] > 0) {
      const y = lerp(a[1], b[1], a[0] / (a[0] - b[0]));
      if (!best || (top ? y > best.y : y < best.y)) best = { i, y };
    }
  }
  const out = [[0, best.y]];
  for (let k = 1; k <= n; k++) out.push(pts[(best.i + k) % n]);
  return new Path(out, true);
}
