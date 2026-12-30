import { BED } from './defaults.js';
import { makeOutline, patternRuns, cornerSpots, textPath, Path, clipLeft } from './shapes.js';
import { lockTools, SINK } from './locks.js';
import { PATTERNS, CORNERS, PROFILES } from './ornaments.js';

const EPS = 0.01;

// Manifold objects live in WASM memory and must be freed by hand. This records
// everything created during a build so it can be released in one go.
export function createArena(wasm) {
  const live = new Set();
  const note = r => {
    if (r instanceof wasm.Manifold || r instanceof wasm.CrossSection) live.add(r);
    else if (Array.isArray(r)) r.forEach(note);
    return r;
  };
  for (const C of [wasm.Manifold, wasm.CrossSection]) {
    for (const host of [C, C.prototype]) {
      for (const k of Object.getOwnPropertyNames(host)) {
        if (['constructor', 'prototype', 'delete', 'length', 'name'].includes(k)) continue;
        const d = Object.getOwnPropertyDescriptor(host, k);
        if (typeof d.value !== 'function' || !d.writable) continue;
        host[k] = function (...a) { return note(d.value.apply(this, a)); };
      }
    }
  }
  return { note, free() { for (const o of live) { try { o.delete(); } catch { /* already gone */ } } live.clear(); } };
}

export function buildFrame(wasm, arena, input, fonts = {}) {
  const { Manifold, CrossSection, Mesh } = wasm;
  const p = { ...input };
  const warnings = [], notes = [];
  const warn = m => { if (!warnings.includes(m)) warnings.push(m); };
  const mm = v => `${+v.toFixed(1)} mm`;
  const poly = pts => CrossSection.nonZero(pts.length && typeof pts[0][0] === 'number' ? [pts] : pts);
  const circle = (r, x = 0, y = 0, n = 40) => CrossSection.circle(r, n).translate([x, y]);
  const box2 = (x0, y0, x1, y1) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
  const prism = (cs, z0, z1) => cs.extrude(z1 - z0).translate([0, 0, z0]);

  // ---------- resolve sizes that depend on each other ----------
  if (p.shape === 'circle') p.h = p.w;
  const A = p.w / 2 + p.clearance, B = p.h / 2 + p.clearance;
  if (p.lip > Math.min(A, B) * 0.4) { p.lip = Math.min(A, B) * 0.4; warn(`Lip reduced to ${mm(p.lip)} so the opening stays open.`); }
  if (p.face < p.lip + 4) { p.face = p.lip + 4; warn(`Frame width raised to ${mm(p.face)}: the lip needs at least 4 mm of wall behind it.`); }
  if (p.shape === 'rect') {
    p.openingRadius = Math.min(p.openingRadius, Math.min(A, B) - p.lip - 0.5);
    const wall = p.face - p.lip;
    const maxR = Math.min((Math.SQRT2 * wall - 2.5) / (Math.SQRT2 - 1), Math.min(A, B) - p.lip + p.face);
    if (p.outerRadius > maxR) { p.outerRadius = Math.max(0, maxR); warn(`Outer corner radius limited to ${mm(p.outerRadius)}: any rounder and the picture's corner would break through.`); }
  }
  const prof = PROFILES[p.profile];
  const pts = prof.pts(p.face).map(q => [...q]);
  p.drop = Math.min(p.drop, prof.maxDrop ?? Infinity);
  const nubProud = p.clearance + 0.5;
  const clips = p.hold === 'clips', twist = p.hold === 'twist', ridges = p.hold === 'panel' || p.hold === 'ridges';
  const CLIP = { neck: 4, wide: 6.5, reach: 8, sink: 0.2, room: 3 }; // half widths, tongue length, recess, space behind the picture
  const locks = lockTools(wasm);
  const latch = locks.bracket(Math.min(7, Math.min(p.w, p.h) / 6));
  const nubH = clips ? CLIP.room : twist ? latch.room : ridges ? 2 * nubProud + 0.4 : 0.6;
  const rabbet = nubH + (clips || twist ? 0 : p.backing) + p.photo + p.glass;
  const lipT = p.lip / p.face;
  const profileAt = t => {
    for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) {
      const [a, fa] = pts[i - 1], [b, fb] = pts[i];
      return b === a ? Math.min(fa, fb) : fa + (fb - fa) * (t - a) / (b - a);
    }
    return pts[pts.length - 1][1];
  };
  let need = 0;
  for (let i = 0; i <= 20; i++) {
    const t = (lipT * i) / 20;
    const under = rabbet + (p.chamferLip ? p.lip * (1 - i / 20) : 0);
    need = Math.max(need, under + 1.2 + p.drop * (1 - profileAt(t)));
  }
  need = Math.max(need, p.drop + 3);
  if (p.depth < need - 1e-6) {
    p.depth = Math.ceil(need * 2) / 2;
    warn(`Frame depth raised to ${mm(p.depth)} to fit everything that sits behind this profile.`);
  }
  const T = p.depth;
  if (p.edge !== 'plain' && p.edgePitch < p.edgeAmp) p.edgePitch = p.edgeAmp;

  // ---------- outline and moulding ----------
  const s = makeOutline(p, A, B);
  const whole = loop => {
    const cs = poly(loop);
    if (!s.half) return cs;
    const left = cs.intersect(box2(-1e4, -1e4, 0, 1e4));
    return left.add(left.mirror([1, 0])).simplify(1e-4);
  };
  const outline = whole(s.Q), opening = whole(s.P), insert = whole(s.insert);
  const biggest = cs => cs.toPolygons().reduce((a, b) => (Math.abs(area(b)) > Math.abs(area(a)) ? b : a));
  const outlinePoly = biggest(outline), openingPoly = biggest(opening), insertPoly = biggest(insert);
  const ring = outline.subtract(opening);
  let solid = outline.subtract(insert); // footprint with nothing hollowed out behind it

  const section = [[0, 0], ...pts.map(([t, f]) => [t, T - p.drop * (1 - f)]), [1, 0]];
  let mould = sweep(Manifold, Mesh, arena, s.P, s.Q, section);
  if (s.half) {
    const left = mould.trimByPlane([-1, 0, 0], 0);
    mould = Manifold.union([left, left.mirror([1, 0, 0])]);
  }
  const ceiling = T + 12;
  const surfaceZ = (x, y) => {
    const hit = mould.rayCast([x, y, ceiling], [x, y, -1])[0];
    return hit ? hit.position[2] : null;
  };

  // ---------- ornament ----------
  const add = [], cut = [], fill = []; // raised, engraved, inlaid
  const keepOut = [];
  const relief = (cs, h, style) => {
    const pr = prism(cs.intersect(ring), 0, ceiling);
    if (style === 'raised') add.push(pr.intersect(mould.translate([0, 0, h])));
    else {
      const tool = pr.subtract(mould.translate([0, 0, -h]));
      (style === 'inlay' ? fill : cut).push(tool);
    }
  };
  const ball = Manifold.sphere(1, 20), gem = Manifold.cylinder(1, Math.SQRT2, 0, 4).rotate([0, 0, 45]);
  const studs = (list, h, style) => {
    if (!list.length) return;
    const made = list.map(e => {
      const z = surfaceZ(e.x, e.y);
      if (z === null) return null;
      const k = (e.up ?? 1) * h;
      const unit = e.stud
        ? Manifold.union([gem.scale([e.a / 2, e.b / 2, k]), gem.scale([e.a / 2, e.b / 2, -k])])
        : ball.scale([e.a / 2, e.b / 2, k]);
      return unit.rotate([0, 0, (e.rot * 180) / Math.PI]).translate([e.x, e.y, z]);
    }).filter(Boolean);
    const u = Manifold.union(made).intersect(prism(ring, 0.6, ceiling));
    if (style === 'raised') add.push(u);
    else (style === 'inlay' ? fill : cut).push(u);
  };

  const corner = CORNERS[p.corner];
  const spots = p.corner === 'none' ? [] : cornerSpots(s);
  const cs = Math.min(p.cornerSize, p.face);
  if (spots.length) {
    for (const c of spots) {
      keepOut.push({ x: c.x, y: c.y, r: cs / 2 });
      // Blocks sit square to the frame at right-angled corners.
      const deg = (c.angle * 180) / Math.PI, rectCorner = p.shape === 'rect';
      const at = q => q.rotate(deg).translate([c.x, c.y]);
      if (corner.block) {
        const sq = CrossSection.square([cs, cs], true).rotate(rectCorner ? 0 : deg).translate([c.x, c.y]).intersect(ring);
        const top = T + 0.6;
        add.push(prism(sq, 0, top).subtract(mould));
        c.top = top;
      }
      if (corner.flat) relief(at(poly(corner.flat().map(f => f.map(q => [q[0] * cs, q[1] * cs])))), p.cornerHeight, 'raised');
      if (corner.solid) {
        const k = cs * (corner.scale ?? 1), ca = Math.cos(c.angle), sa = Math.sin(c.angle);
        const items = corner.solid().map(e => ({
          ...e, x: c.x + (e.x * ca - e.y * sa) * k, y: c.y + (e.x * sa + e.y * ca) * k,
          a: e.a * k, b: e.b * k, rot: (e.rot ?? 0) + c.angle,
        }));
        if (c.top) {
          const u = Manifold.union(items.map(e => ball.scale([e.a / 2, e.b / 2, (e.up ?? 1) * p.cornerHeight])
            .rotate([0, 0, (e.rot * 180) / Math.PI]).translate([e.x, e.y, c.top])));
          add.push(u.intersect(prism(ring, c.top - 0.4, ceiling + 10)));
        } else studs(items, p.cornerHeight, 'raised');
      }
    }
  }

  const text = (p.text || '').trim();
  if (text && fonts[p.font]) {
    const size = Math.min(p.textSize, p.face - 4);
    const tc = s.half ? null : textPath(s, 0.5, p.textPos === 'top');
    if (!tc || (p.shape === 'gothic' && p.textPos === 'top')) warn('Lettering is left out: this shape comes to a point where the text would go. Try the other position or another shape.');
    else {
      const { loops, width, cap } = glyphs(fonts[p.font], text, size);
      const straight = p.shape === 'rect' ? p.w - 2 * p.lip + p.face - (spots.length ? cs : 0)
        : p.shape === 'hexagon' || p.shape === 'octagon' ? edgeAtBottom(s) : tc.length * 0.4;
      if (!loops.length) warn('None of those characters exist in this font, so no lettering was added.');
      else if (width > straight) warn(`Lettering is left out: it is ${mm(width)} long and only ${mm(straight)} fits. Shorten it or make it smaller.`);
      else {
        const bent = loops.map(l => l.map(([x, y]) => { const q = tc.point(x - width / 2, y - cap / 2); return [q.x, q.y]; }));
        relief(poly(bent), p.textHeight, p.textStyle);
        for (let x = -width / 2; ; x += size / 2) {
          const q = tc.point(Math.min(x, width / 2), 0);
          keepOut.push({ x: q.x, y: q.y, r: size * 0.7 });
          if (x >= width / 2) break;
        }
      }
    }
  }

  const pat = PATTERNS[p.pattern];
  if (p.pattern !== 'none') {
    let band = Math.min(p.patternSize, p.face - 1);
    const half = band / 2 + 0.5;
    const centre = Math.min(p.face - half, Math.max(half, p.patternPos * p.face));
    const tileLen = pat.pitch * band * (pat.whole ? 1 : p.patternGap);
    const extra = spots.length && !s.half ? cs / 2 + 1 : 0;
    const flat = [], solids = [];
    for (const run of patternRuns(s, centre / p.face, band, extra)) {
      const n = Math.max(1, Math.round(run.length / tileLen)), step = run.length / n;
      if (step > tileLen * 1.9 || step < tileLen * 0.45) continue;
      const k = step / (pat.pitch * band); // stretch along the run so tiles land exactly
      const gapped = pat.whole ? k : Math.min(k, 1);
      for (let i = 0; i < n; i++) {
        const mid = run.point((i + 0.5) * step);
        const reach = Math.min(step, band) * 0.5;
        if (keepOut.some(o => Math.hypot(o.x - mid.x, o.y - mid.y) < o.r + reach * 0.8)) continue;
        const along = x => (i + 0.5) * step + (x - pat.pitch / 2) * band * gapped;
        if (pat.flat) for (const f of pat.flat()) {
          flat.push(subdivide(f, 0.25).map(([x, y]) => { const q = run.point(along(x), y * band); return [q.x, q.y]; }));
        } else for (const e of pat.solid()) {
          const q = run.point(along(e.x), e.y * band);
          solids.push({ x: q.x, y: q.y, a: e.a * band * (e.rot ? 1 : Math.min(1, gapped)), b: e.b * band, rot: q.angle + (e.rot ?? 0), stud: e.stud });
        }
      }
    }
    if (s.half) { // both halves of the heart carry the same pattern, mirrored
      flat.push(...flat.map(f => f.map(q => [-q[0], q[1]]).reverse()));
      solids.push(...solids.map(e => ({ ...e, x: -e.x, rot: Math.PI - e.rot })));
    }
    if (!flat.length && !solids.length) warn('The pattern does not fit on this frame. Make it smaller.');
    if (flat.length) relief(poly(flat), p.patternHeight, p.patternStyle);
    studs(solids, p.patternHeight, p.patternStyle);
    if (band * (p.pattern === 'greek' ? 1 / 7 : p.pattern === 'vine' || p.pattern === 'braid' ? 0.13 : 0.2) < 0.8) warn('Pattern lines are thinner than two 0.4 mm walls and may print rough. Make the pattern bigger, or use a 0.2 mm nozzle.');
  }

  // ---------- hollow out the back ----------
  let cavity = prism(insert, -1, rabbet);
  if (p.chamferLip) {
    const cone = (lo, hi) => Manifold.hull([...lo.map(q => [q[0], q[1], rabbet - EPS]), ...hi.map(q => [q[0], q[1], rabbet + p.lip])]);
    if (s.half) {
      const half = c => biggest(c.intersect(box2(-1e4, -1e4, 0, 1e4)));
      const left = cone(half(insert), half(opening));
      cavity = Manifold.union([cavity, left, left.mirror([1, 0, 0])]);
    } else cavity = cavity.add(cone(insertPoly, openingPoly));
    if (p.shape === 'rect' && p.openingRadius > 15) warn('Large opening corners leave a wide overhang behind them. Turn on supports for those corners.');
  } else notes.push('The flat lip needs supports in the slicer.');

  const depthCut = p.patternStyle === 'raised' && p.textStyle === 'raised' ? 0 : Math.max(p.patternHeight, p.textHeight);
  const fits = (foot, depth, margin = 1.2) => {
    const grown = foot.offset(margin, 'Round', 2, 24);
    if (grown.subtract(solid).area() > 0.05) return false;
    return prism(grown, 0.1, depth + 1 + depthCut).subtract(mould).volume() < 0.5;
  };
  const claim = foot => { solid = solid.subtract(foot.offset(1.2, 'Round', 2, 24)); };
  // As fits(), for something that may open into the picture recess.
  const fitsOpen = (foot, depth) => {
    const grown = foot.offset(1, 'Round', 2, 24).subtract(insert);
    return grown.subtract(solid).area() < 0.05 && prism(grown, 0.1, depth + 1 + depthCut).subtract(mould).volume() < 0.5;
  };
  // Puts a quarter-turn lock at a pivot if there is room, and cuts its socket.
  const seat = (lock, x, y, angle) => {
    const put = cs => cs.rotate(angle).translate([x, y]);
    if (!fitsOpen(put(lock.core), lock.coreDepth) || !fitsOpen(put(lock.swept), lock.sweptDepth)) return null;
    backCuts.push(lock.socket.rotate([0, 0, angle]).translate([x, y, 0])); claim(put(lock.core.add(lock.swept)));
    return { x, y, z: SINK, angle, turn: 90 };
  };
  const backCuts = [], extras = [], parts = [];
  let loops = null;

  // ---------- does it fit the bed, and where does it split? ----------
  const ob = outline.bounds();
  const useX = BED.x - 2 * BED.margin, useY = BED.y - 2 * BED.margin;
  const bedOK = (w, h) => (w <= useX && h <= useY) || (h <= useX && w <= useY);
  const W = ob.max[0] - ob.min[0], loopUp = p.hang === 'loop' ? 13 : 0, H = ob.max[1] - ob.min[1] + loopUp;
  let splitX = false, splitY = false;
  if (!bedOK(W, H)) {
    if (p.split === 'none') warn(`At ${Math.round(W)} × ${Math.round(H)} mm this is bigger than the H2S bed (340 × 320 mm). Turn on splitting or make it smaller.`);
    else if (bedOK(W, H / 2 + loopUp)) splitY = true;
    else if (bedOK(W / 2, H)) splitX = true;
    else { splitX = splitY = true; if (!bedOK(W / 2, H / 2 + loopUp)) warn('Even in four pieces this is too big for the H2S bed. Make it smaller.'); }
  } else if (p.split === 'two') { if (W >= H) splitX = true; else splitY = true; }
  else if (p.split === 'four') splitX = splitY = true;

  // Butterfly keys let into the back hold split frames together.
  const joints = [];
  const crossing = (loop, ax, sign) => {
    let best = 0;
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length], u = a[ax], v = b[ax];
      if ((u <= 0) !== (v <= 0)) { const y = a[1 - ax] + ((b[1 - ax] - a[1 - ax]) * u) / (u - v); if (y * sign > best * sign) best = y; }
    });
    return best;
  };
  let ringCount = 0;
  const joint = (ax, sign) => {
    const i = crossing(insertPoly, ax, sign), o = crossing(outlinePoly, ax, sign), room = Math.abs(o - i);
    if (p.join === 'twist') {
      const R = Math.min(9, (room - 2.4) / 2), mid = (i + o) / 2, angle = ax === 0 ? (sign > 0 ? 0 : 180) : sign > 0 ? -90 : 90;
      if (R >= 7) {
        const ring = locks.joint(R), at = seat(ring, ax === 0 ? 0 : mid, ax === 0 ? mid : 0, angle);
        if (at) { extras.push({ name: `Twist joint ${++ringCount}`, kind: 'lock', body: ring.body, at }); return; }
      }
      notes.push('One of the splits is too slim for a twist joint, so it has a joining key instead.');
    }
    const hw = Math.min(8, (room - 3.4) / 2), c = (i + o) / 2;
    const bow = (g, l) => {
      const q = [[-l, -hw - g], [0, -hw * 0.5 - g], [l, -hw - g], [l, hw + g], [0, hw * 0.5 + g], [-l, hw + g]];
      return poly(ax === 0 ? q.map(([x, y]) => [x, y + c]) : q.map(([x, y]) => [c - y, x]));
    };
    if (hw >= 2) for (const d of [T * 0.5, T * 0.35, 4, 3]) if (d >= 3 && fits(bow(0, 13), d)) {
      backCuts.push(prism(bow(0, 13), -1, d)); claim(bow(0, 13)); joints.push({ hw, d }); return;
    }
    warn('The frame is too slim for joining keys at one of the splits. Glue that joint, or widen the frame.');
  };
  if (splitX) { joint(0, 1); joint(0, -1); }
  if (splitY) { joint(1, 1); joint(1, -1); }
  joints.forEach(({ hw, d }, k) => {
    const g = 0.15;
    const q = [[-13 + g, -hw + g], [0, -hw * 0.5 + g], [13 - g, -hw + g], [13 - g, hw - g], [0, hw * 0.5 - g], [-13 + g, hw - g]];
    extras.push({ name: `Joining key ${k + 1}`, kind: 'key', body: prism(poly(q), 0, d - 0.4) });
  });
  if (ringCount) notes.push('Twist joints: hold the pieces together face down, drop each ring in with its handle pointing at the picture, then turn it clockwise until it clicks.');
  if (joints.length) notes.push('Push the joining keys into the back with a little glue.');

  // ---------- hanging ----------
  const placeUp = (x, foot, depth) => { // best height for a fitting at this x, near the top
    const ok = [];
    for (let y = ob.max[1]; y > ob.max[1] * 0.15; y -= 0.25) if (fits(foot.translate([x, y]), depth)) ok.push(y); else if (ok.length) break;
    return ok.length ? ok[ok.length >> 1] : null;
  };
  const pair = p.hangCount === 2 || splitX;
  const xs = pair ? [0.27, 0.22, 0.32, 0.17] : [0];
  const hangAt = (foot, depth, make, failure) => {
    for (const f of xs) {
      const list = pair ? [-f * W, f * W] : [0];
      const ys = list.map(x => placeUp(x, foot, depth));
      if (ys.every(y => y !== null)) {
        list.forEach((x, i) => { backCuts.push(make().translate([x, ys[i], 0])); claim(foot.translate([x, ys[i]])); });
        return true;
      }
    }
    warn(failure); return false;
  };
  const r1 = p.nailHead / 2 + 0.6, r2 = p.nailShank / 2 + 0.4;
  let hangOK = true;
  if (p.hang === 'keyhole') {
    const up = r1 + r2 + 1.5, y0 = -up / 2;
    const headPath = CrossSection.hull([circle(r1, 0, y0), circle(r1, 0, y0 + up)]);
    const slot = circle(r1, 0, y0).add(CrossSection.hull([circle(r2, 0, y0), circle(r2, 0, y0 + up)]));
    hangOK = hangAt(headPath, 5.4, () => prism(slot, -1, 2.21).add(prism(headPath, 2.2, 5.4)),
      `Keyhole left out: it needs about ${mm(r1 * 2 + up + 2.4 + p.lip)} of frame width. Widen the frame, use a smaller nail head, or choose another hanger.`);
  } else if (p.hang === 'sawtooth') {
    const n = 7, w = Math.min(34, W * 0.3), teeth = [];
    for (let i = 0; i <= n * 2; i++) teeth.push([w / 2 - (w * i) / (2 * n), i % 2 ? 3 : 1.4]);
    const mouth = poly([[-w / 2, -4], [w / 2, -4], ...teeth]);
    const behind = box2(-w / 2, -4, w / 2, 5.5);
    hangOK = hangAt(behind, 5, () => prism(mouth, -1, 2.21).add(prism(behind, 2.2, 5)),
      'Sawtooth hanger left out: this frame is too slim or too curved for it. Widen the frame or choose another hanger.');
  } else if (p.hang === 'peg') {
    const c = circle(r1);
    hangOK = hangAt(c, 7, () => prism(c, -1, 7), 'Nail pocket left out: widen or deepen the frame to fit it.');
  } else if (p.hang === 'hole') {
    const c = circle(r2);
    hangOK = hangAt(c, 0.5, () => prism(c, -1, ceiling + 12), 'Hang hole left out: widen the frame to fit it.');
  } else if (p.hang === 'dring') {
    const c = circle(1.1, 0, 0, 20);
    for (const sx of [-1, 1]) {
      const y = B * 0.4, ok = [];
      for (let x = 0; x < ob.max[0]; x += 0.75) if (fits(c.translate([sx * x, y]), 8)) ok.push(x);
      if (!ok.length) { hangOK = false; warn('D-ring screw holes left out: widen or deepen the frame to fit them.'); break; }
      const f = c.translate([sx * ok[ok.length >> 1], y]);
      backCuts.push(prism(f, -1, 8)); claim(f);
    }
    if (hangOK) notes.push('Pilot holes suit 3 mm wood screws up to 8 mm long.');
  } else if (p.hang === 'magnets') {
    const c = circle(p.magnetD / 2 + 0.1), d = p.magnetH + 0.2;
    const o = 0.5 + (p.lip / p.face) / 2; // middle of the solid part of the rail
    const mid = s.P.map((a, i) => [a[0] + (s.Q[i][0] - a[0]) * o, a[1] + (s.Q[i][1] - a[1]) * o]);
    const track = s.half ? new Path(clipLeft(mid), false) : textPath(s, o, false);
    const place = f0 => {
      for (let k = 0; k < 40; k++) {
        const q = track.point(track.length * f0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 2);
        if (fits(c.translate([q.x, q.y]), d)) return [[q.x, q.y]];
      }
      return [];
    };
    const where = s.half ? [0.25, 0.7].flatMap(place).flatMap(q => [q, [-q[0], q[1]]]) : [0.125, 0.375, 0.625, 0.875].flatMap(place);
    for (const q of where) { const f = c.translate(q); backCuts.push(prism(f, -1, d)); claim(f); }
    if (where.length < 4) { hangOK = where.length > 1; warn(`Only ${where.length} of 4 magnet pockets fit. Widen the frame or use smaller magnets.`); }
  } else if (p.hang === 'loop') {
    const xsl = pair ? [-W * 0.27, W * 0.27] : [0], tabs = [], holes = [];
    for (const x of xsl) {
      let y = ob.max[1];
      while (y > 0 && outline.intersect(box2(x - 5, y - 1, x + 5, y)).area() < 9.9) y -= 0.5;
      const tab = CrossSection.hull([circle(8, x, y + 5), box2(x - 8, y - 2, x + 8, y - 1)]);
      tabs.push(prism(tab, 0, 5)); holes.push(prism(circle(Math.max(2.5, r2), x, y + 5), -1, 6));
    }
    loops = { tabs: Manifold.union(tabs).subtract(prism(insert, -1, 20)), holes: Manifold.union(holes) };
  }

  // ---------- holding the picture ----------
  // Spreads holders round the picture edge, mirrored left to right, moving each
  // one along until `place` accepts it. The angle turns +y to face outwards.
  const aroundPicture = (span, seam, apart, place, what) => {
    const n = insertPoly.length, base = insertPoly.findIndex((a, i) => { const b = insertPoly[(i + 1) % n]; return a[0] <= 0 && b[0] > 0 && a[1] < 0; });
    const a = insertPoly[base], b = insertPoly[(base + 1) % n];
    const start = [0, a[1] + ((b[1] - a[1]) * a[0]) / (a[0] - b[0])];
    const track = new Path([start, ...insertPoly.slice(base + 1), ...insertPoly.slice(0, base + 1)], true);
    const count = Math.min(16, Math.max(4, Math.round(track.length / 220) * 2)), placed = [];
    for (let k = 0; k < count; k++) {
      const mirror = k < count / 2 ? 1 : -1;
      for (let j = 0; j < 80; j++) {
        const at = (track.length * (k + 0.5)) / count + mirror * (j % 2 ? 1 : -1) * Math.ceil(j / 2);
        const q = track.point(at), l = track.point(at - span), r = track.point(at + span);
        const len = Math.hypot(r.x - l.x, r.y - l.y);
        const sag = Math.abs((r.x - l.x) * (l.y - q.y) - (l.x - q.x) * (r.y - l.y)) / len;
        if (sag > 0.9 || len < span * 1.94 || (splitX && Math.abs(q.x) < seam) || (splitY && Math.abs(q.y) < seam)) continue;
        if (placed.some(o => Math.hypot(o.x - q.x, o.y - q.y) < apart)) continue;
        const done = place(q, (Math.atan2(l.x - r.x, r.y - l.y) * 180) / Math.PI - 90);
        if (done) { placed.push(done); break; }
      }
    }
    if (placed.length < 2) warn(`The frame is too slim for ${what}. Widen it, or choose another way to hold the picture.`);
    else if (placed.length < count) warn(`Only ${placed.length} of ${count} ${what} fit. Widen the frame for a firmer hold.`);
    return placed;
  };

  if (twist) {
    const placed = aroundPicture(7, 17, 24, (q, angle) => {
      const a = (angle * Math.PI) / 180;
      return seat(latch, q.x - Math.sin(a) * latch.off, q.y + Math.cos(a) * latch.off, angle);
    }, 'twist brackets');
    placed.forEach((at, i) => extras.push({ name: `Twist bracket ${i + 1}`, kind: 'latch', body: latch.body, at }));
    if (placed.length) notes.push('Twist brackets: lay the picture in, drop each bracket in with its arm along the frame, then turn it clockwise with a coin until the arm clicks over the picture.');
  }

  // A dovetail foot presses into the back of the frame; its tongue holds the picture.
  // Clip drawings use x along the edge and y outwards from the edge of the recess.
  if (clips) {
    const reach = Math.min(CLIP.reach, Math.min(p.w, p.h) / 5), long = Math.min(7, p.face - p.lip - 1.6);
    const tail = (g, y0) => {
      const at = y => CLIP.neck + ((CLIP.wide - CLIP.neck) * Math.max(0, y)) / long;
      const y1 = Math.max(0, y0); // straight neck up to the edge of the recess, then the flare
      return poly([[-at(y0) + g, y0], [at(y0) - g, y0], [at(y1) - g, y1], [CLIP.wide - g, long - g], [g - CLIP.wide, long - g], [g - at(y1), y1]]);
    };
    const depth = 4;
    const placed = aroundPicture(7, 10, 16, (q, angle) => {
      const put = cs => cs.rotate(angle).translate([q.x, q.y]);
      if (long < 4 || !fits(put(tail(0, 2.2)), depth)) return null;
      backCuts.push(prism(put(tail(0, -3)), -1, depth)); claim(put(tail(0, 0)));
      return { x: q.x, y: q.y, z: CLIP.sink, angle };
    }, 'push-in clips');
    const thick = CLIP.room - CLIP.sink + 0.1; // a touch over, so it presses on the picture
    const foot = prism(tail(0.1, -0.5), 0, depth - 0.3);
    const ribs = prism(CrossSection.union([-1, 1].flatMap(e => [0.35, 0.75].map(f => circle(0.5, e * (CLIP.neck + (CLIP.wide - CLIP.neck) * f - 0.32), long * f, 16)))), 0, depth - 1.3);
    const w = CLIP.neck - 0.1, step = -reach * 0.6;
    const tongue = prism(box2(-w, step, w, 0), 0, thick)
      .add(prism(poly([[-w, step], [-w + 1.5, -reach], [w - 1.5, -reach], [w, step]]), 0, thick - 1)); // thin tip leaves room to pry it out
    const clip = Manifold.union([foot, ribs, tongue]);
    placed.forEach((at, i) => extras.push({ name: `Clip ${i + 1}`, kind: 'clip', body: clip, at }));
    if (placed.length) notes.push('Lay the picture in from the back, then press the clips into their slots. Lift a clip by its thin tip to take it out.');
  }

  // ---------- assemble ----------
  const raised = add.length ? Manifold.union(add) : null;
  let body = mould, accent = null;
  if (cut.length) body = body.subtract(Manifold.union(cut));
  if (fill.length) {
    const f = Manifold.union(fill).intersect(body);
    if (p.accent) { body = body.subtract(f); accent = f; }
  }
  if (loops) body = body.add(loops.tabs);
  if (raised) {
    if (p.accent) { const r = raised.subtract(mould); accent = accent ? accent.add(r) : r; body = body.subtract(accent); }
    else body = body.add(raised);
  }
  let hollow = Manifold.union([cavity, ...backCuts, ...(loops ? [loops.holes] : [])]);
  body = body.subtract(hollow);
  if (ridges) body = body.add(makeNubs().intersect(prism(outline.offset(-1, 'Miter', 3), 0, 20)));
  if (accent) accent = accent.subtract(hollow);

  function makeNubs() {
    const track = new Path(insertPoly, true), nubs = [];
    const len = Math.min(14, Math.min(p.w, p.h) / 5);
    for (let k = 0; k < 8; k++) {
      for (let j = 0; j < 60; j++) {
        const at = track.length * (k + 0.5) / 8 + (j % 2 ? 1 : -1) * Math.ceil(j / 2) * 1.5;
        const q = track.point(at), a = track.point(at - len * 0.7), b = track.point(at + len * 0.7);
        const l = Math.hypot(b.x - a.x, b.y - a.y);
        const sag = Math.abs((b.x - a.x) * (a.y - q.y) - (a.x - q.x) * (b.y - a.y)) / l;
        if (sag > Math.max(0.35, len * len * 0.0035) || Math.abs(q.x) < len || Math.abs(q.y) < len) continue;
        const ux = (b.x - a.x) / l, uy = (b.y - a.y) / l;
        const at3 = (t, v, z) => [q.x + ux * t - uy * v, q.y + uy * t + ux * v, z];
        const pr = nubProud;
        nubs.push(Manifold.hull([-1, 1].flatMap(e => [
          at3(e * len / 2, -1.2, 0), at3(e * len / 2, -1.2, 2 * pr + 0.4), at3(e * len / 2, 0, 0), at3(e * len / 2, 0, 2 * pr + 0.4),
          at3(e * (len / 2 - pr), pr, pr + 0.1), at3(e * (len / 2 - pr), pr, pr + 0.3)])));
        break;
      }
    }
    return Manifold.union(nubs);
  }

  // A split can shave slivers off an ornament; drop anything too small to print.
  const tidy = m => {
    const bits = m.decompose(), keep = bits.filter(q => q.volume() > 1);
    return keep.length === bits.length || !keep.length ? m : Manifold.union(keep);
  };
  const cutUp = m => {
    let list = [m];
    if (splitX) list = list.flatMap(q => q.splitByPlane([-1, 0, 0], 0));
    if (splitY) list = list.flatMap(q => q.splitByPlane([0, 1, 0], 0));
    return list.length > 1 ? list.map(tidy) : list;
  };
  const bodies = cutUp(body), accents = accent ? cutUp(accent) : [];
  const labels = splitX && splitY ? ['top left', 'bottom left', 'top right', 'bottom right'] : splitX ? ['left', 'right'] : ['top', 'bottom'];
  bodies.forEach((b, i) => parts.push({
    name: bodies.length > 1 ? `Frame, ${labels[i]}` : 'Frame', kind: 'frame', body: b,
    accent: accents[i] && accents[i].volume() > 0.5 ? accents[i] : null,
  }));

  if (p.hold === 'panel') {
    let cs2 = insert.offset(-0.3, 'Miter', 3);
    const pb = cs2.bounds();
    const px = pb.max[0] - pb.min[0], py = pb.max[1] - pb.min[1];
    // Finger notch, kept off the centre line of a split panel.
    const yn = crossing(insertPoly, 0, -1);
    cs2 = cs2.subtract(circle(Math.min(9, p.w / 8), 0, yn));
    const panels = bedOK(px, py) ? [cs2] : bedOK(px / 2, py)
      ? [cs2.intersect(box2(-1e4, -1e4, -0.1, 1e4)), cs2.intersect(box2(0.1, -1e4, 1e4, 1e4))]
      : bedOK(px, py / 2)
        ? [cs2.intersect(box2(-1e4, 0.1, 1e4, 1e4)), cs2.intersect(box2(-1e4, -1e4, 1e4, -0.1))]
        : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => cs2.intersect(box2(Math.min(0, u * 1e4) + 0.1, Math.min(0, v * 1e4) + 0.1, Math.max(0, u * 1e4) - 0.1, Math.max(0, v * 1e4) - 0.1)));
    if (panels.length > 1) notes.push('The backing prints in pieces. Tape them together, or cut one from card or hardboard.');
    panels.forEach((c, i) => parts.push({ name: panels.length > 1 ? `Backing ${i + 1}` : 'Backing', kind: 'panel', body: prism(c, 0, p.backing), lift: nubH }));
  }
  parts.push(...extras);

  if (p.stand) {
    const top = Math.max(T, accent ? accent.boundingBox().max[2] : 0, body.boundingBox().max[2]);
    const slot = top + 0.8, a = (p.standAngle * Math.PI) / 180, S = Math.sin(a), C = Math.cos(a);
    const rest = Math.max(30, Math.min(110, (p.h + 2 * p.face) * 0.35));
    const o = [9, 4 + slot * S], f = [o[0] + slot * C, o[1] - slot * S], at = (q, k) => [q[0] + S * k, q[1] + C * k];
    const lipH = Math.min(9, p.face * 0.6), len = f[0] + Math.max(rest * S + 22, rest * 0.75);
    const foot = CrossSection.union([
      CrossSection.hull([poly([[0, 0], o, at(o, lipH), [at(o, lipH)[0] - 4, at(o, lipH)[1] - 1]])]),
      poly([[0, 0], [len, 0], [len, 4], f, o]),
      CrossSection.hull([poly([f, [len, 4], [len, 0], [f[0], 0], [at(f, rest)[0] + 4, at(f, rest)[1]], at(f, rest)])]),
    ]).subtract(poly([o, f, at(f, 400), at(o, 400)]));
    for (const side of ['left', 'right']) parts.push({ name: `Stand foot, ${side}`, kind: 'stand', body: prism(foot, 0, 14) });
    if (p.shape === 'oval' || p.shape === 'circle' || p.shape === 'heart') warn('Stand feet want a straight bottom edge. On this shape the frame can roll or tip.');
  }

  // ---------- report ----------
  const topZ = Math.max(...parts.filter(q => q.kind === 'frame').map(q => Math.max(q.body.boundingBox().max[2], q.accent ? q.accent.boundingBox().max[2] : 0)));
  const plates = pack(parts);
  if (parts.some(q => q.accent && Math.max(q.place.w, q.place.h) > 240)) notes.push('Two colours on a piece this big: in Bambu Studio, drag the prime tower into the empty middle of the frame before slicing.');
  return {
    parts, plates, warnings, notes,
    outline: outlinePoly, opening: openingPoly, insert: insertPoly,
    info: { width: W, height: ob.max[1] - ob.min[1], depth: topZ, rabbet, nubH, back: rabbet - p.glass - p.photo, resolved: p, hangOK,
      volume: parts.reduce((v, q) => v + q.body.volume() + (q.accent ? q.accent.volume() : 0), 0) / 1000 },
  };

  function edgeAtBottom(o) { return Math.hypot(o.P[1][0] - o.P[0][0], o.P[1][1] - o.P[0][1]); }
}

const area = l => l.reduce((a, q, i) => { const r = l[(i + 1) % l.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0) / 2;

function subdivide(loop, step) {
  const out = [];
  loop.forEach((a, i) => {
    const b = loop[(i + 1) % loop.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  return out;
}

// Closed (t, z) section swept round the loop. Coincident points are welded so
// sharp corners inside rounded ones stay watertight.
function sweep(Manifold, Mesh, arena, P, Q, section) {
  const n = P.length, m = section.length, verts = [], ids = new Map(), idx = [];
  for (let i = 0; i < n; i++) for (const [t, z] of section) {
    const x = P[i][0] + (Q[i][0] - P[i][0]) * t, y = P[i][1] + (Q[i][1] - P[i][1]) * t;
    const key = `${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)}`;
    if (!ids.has(key)) { ids.set(key, verts.length / 3); verts.push(x, y, z); }
    idx.push(ids.get(key));
  }
  const tris = [];
  const tri = (a, b, c) => { if (a !== b && b !== c && a !== c) tris.push(a, b, c); };
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const i2 = (i + 1) % n, j2 = (j + 1) % m;
    const a = idx[i * m + j], b = idx[i2 * m + j], c = idx[i2 * m + j2], d = idx[i * m + j2];
    tri(a, b, c); tri(a, c, d);
  }
  let vol = 0;
  for (let k = 0; k < tris.length; k += 3) {
    const [a, b, c] = [tris[k] * 3, tris[k + 1] * 3, tris[k + 2] * 3];
    vol += verts[a] * (verts[b + 1] * verts[c + 2] - verts[b + 2] * verts[c + 1])
      - verts[a + 1] * (verts[b] * verts[c + 2] - verts[b + 2] * verts[c])
      + verts[a + 2] * (verts[b] * verts[c + 1] - verts[b + 1] * verts[c]);
  }
  if (vol < 0) for (let k = 0; k < tris.length; k += 3) [tris[k + 1], tris[k + 2]] = [tris[k + 2], tris[k + 1]];
  return arena.note(new Manifold(new Mesh({ numProp: 3, vertProperties: new Float32Array(verts), triVerts: new Uint32Array(tris) })));
}

function glyphs(font, text, capHeight) {
  const H = font.charToGlyph('H').getMetrics();
  const size = (capHeight * font.unitsPerEm) / (H.yMax || font.unitsPerEm * 0.7);
  const loops = [];
  let cur = [], x = 0, y = 0;
  const push = (a, b) => { x = a; y = b; cur.push([a, -b]); };
  const end = () => { if (cur.length > 2) loops.push(cur); cur = []; };
  for (const c of font.getPath(text, 0, 0, size).commands) {
    const x0 = x, y0 = y, n = 6;
    if (c.type === 'M') { end(); push(c.x, c.y); }
    else if (c.type === 'L') push(c.x, c.y);
    else if (c.type === 'Q') for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; push(u * u * x0 + 2 * u * t * c.x1 + t * t * c.x, u * u * y0 + 2 * u * t * c.y1 + t * t * c.y); }
    else if (c.type === 'C') for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; push(u ** 3 * x0 + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t ** 3 * c.x, u ** 3 * y0 + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t ** 3 * c.y); }
    else end();
  }
  end();
  const all = loops.flat(), lo = Math.min(...all.map(q => q[0])), hi = Math.max(...all.map(q => q[0]));
  // Break up long strokes so letters bend smoothly round curved frames.
  return { loops: loops.map(l => subdivide(l.map(q => [q[0] - lo, q[1]]), 1.5)), width: hi - lo, cap: capHeight };
}

// Shelf packing onto as many H2S plates as needed. Each part gets a plate, a
// rotation (0 or 90 degrees) and the bed position of its bounding-box corner.
export function pack(parts) {
  const gap = 5, X = BED.x - 2 * BED.margin, Y = BED.y - 2 * BED.margin, plates = [];
  const items = parts.map(part => {
    const b = part.body.boundingBox(), a = part.accent?.boundingBox();
    const min = [0, 1, 2].map(i => Math.min(b.min[i], a ? a.min[i] : Infinity)), max = [0, 1, 2].map(i => Math.max(b.max[i], a ? a.max[i] : -Infinity));
    part.box = { min, max };
    let w = max[0] - min[0], h = max[1] - min[1], rot = 0;
    if (h > w && h <= X) { [w, h] = [h, w]; rot = 90; }
    if (h > Y && w <= Y) { [w, h] = [h, w]; rot = 90 - rot; }
    return { part, w, h, rot };
  }).sort((a, b) => b.h - a.h);
  for (const it of items) {
    let spot = null;
    for (const pl of plates) {
      for (const sh of pl.shelves) if (sh.x + it.w <= X + 0.01 && it.h <= sh.h + 0.01) { spot = [pl, sh]; break; }
      if (!spot && pl.y + it.h <= Y + 0.01) { const sh = { x: 0, y: pl.y, h: it.h }; pl.shelves.push(sh); pl.y += it.h + gap; spot = [pl, sh]; }
      if (spot) break;
    }
    if (!spot) { const sh = { x: 0, y: 0, h: it.h }, pl = { shelves: [sh], y: it.h + gap, items: [] }; plates.push(pl); spot = [pl, sh]; }
    const [pl, sh] = spot;
    it.x = sh.x; it.y = sh.y; sh.x += it.w + gap; pl.items.push(it);
  }
  plates.forEach((pl, i) => {
    const w = Math.max(...pl.items.map(q => q.x + q.w)), h = Math.max(...pl.items.map(q => q.y + q.h));
    for (const it of pl.items) it.part.place = { plate: i, rot: it.rot, x: it.x + (BED.x - w) / 2, y: it.y + (BED.y - h) / 2, w: it.w, h: it.h };
  });
  return plates.length;
}
