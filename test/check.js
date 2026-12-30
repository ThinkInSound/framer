import assert from 'node:assert/strict';
import { build, openEdges, wasm } from './setup.js';
import { BED } from '../src/defaults.js';

// Builds a design and checks everything that would spoil a print.
export function check(o, extra) {
  const d = build(o, r => {
    const { w, h } = r.info.resolved;
    const frame = wasm.Manifold.union(r.parts.filter(q => q.kind === 'frame').map(q => q.body));
    const picture = wasm.CrossSection.nonZero([r.insert]).offset(-r.info.resolved.clearance, 'Miter', 3), back = r.info.back;
    const clips = r.parts.filter(q => q.kind === 'clip').map(q => {
      const m = q.body.rotate([0, 0, q.at.angle]).translate([q.at.x, q.at.y, q.at.z]);
      return { grip: m.intersect(frame).volume(), press: m.intersect(picture.extrude(r.info.rabbet - back).translate([0, 0, back])).volume(), hold: m.project().intersect(picture).area() };
    });
    const locks = r.parts.filter(q => q.at?.turn).map(q => {
      const { x, y, z, angle, turn } = q.at, pose = (t = 0, dz = 0) => q.body.rotate([0, 0, angle + t]).translate([x, y, z + dz]);
      const hit = m => m.intersect(frame).volume(), a = (angle * Math.PI) / 180;
      return { name: q.name, kind: q.kind, rest: hit(pose()), entry: Math.max(...[0, 1, 2.5, 4, 6].map(k => hit(pose(-turn, -k)))),
        turning: Math.max(...[-75, -60, -45, -30, -15].map(t => hit(pose(t)))), pull: hit(pose(0, -1)), over: hit(pose(20)),
        press: pose().intersect(picture.extrude(r.info.rabbet - back).translate([0, 0, back])).volume(), cover: pose().project().intersect(picture).area(),
        apart: hit(pose().translate([Math.cos(a) * 0.8, Math.sin(a) * 0.8, 0])) };
    });
    return { more: extra?.(r), locks, clips, parts: r.parts.map(q => {
      const all = q.accent ? q.body.add(q.accent) : q.body;
      return { ok: q.body.status() === 'NoError' && (!q.accent || q.accent.status() === 'NoError'), pieces: all.decompose().filter(m => m.volume() > 0.01).length,
        clash: q.accent ? q.body.intersect(q.accent).volume() : 0, box: all.boundingBox(), kind: q.kind,
        // the stack of glass, picture and backing must drop in behind the lip
        blocked: q.kind === 'frame' && r.info.resolved.shape === 'rect' ? q.body.intersect(wasm.Manifold.cube([w, h, r.info.rabbet - r.info.nubH - 0.02], true).translate([0, 0, r.info.nubH + (r.info.rabbet - r.info.nubH) / 2])).volume() : 0 };
    }) };
  });
  const tag = JSON.stringify(o);
  for (const l of d.extra.locks) {
    const at = `${l.name}: ${JSON.stringify(l)} ${tag}`;
    assert.ok(l.rest < 0.6, `rubs when locked, ${at}`); // the click dome and the snug bore may just touch
    assert.ok(l.entry < 0.6, `cannot drop in, ${at}`);
    assert.ok(l.turning < 1.5, `jams while turning, ${at}`);
    assert.ok(l.pull > 3, `falls out when locked, ${at}`);
    assert.ok(l.over > 1, `turns too far, ${at}`);
    if (l.kind === 'latch') { assert.ok(l.press > 0.01 && l.press < 4, `picture pressure, ${at}`); assert.ok(l.cover > 15, `misses the picture, ${at}`); }
    else assert.ok(l.apart > 3, `does not hold the seam, ${at}`);
  }
  for (const c of d.extra.clips) {
    assert.ok(c.grip > 0.05 && c.grip < 6, `clip grip is ${c.grip} mm3: ${tag}`); // only the crush ribs may bite
    assert.ok(c.press < 12, `clip runs into the picture by ${c.press} mm3: ${tag}`);
    assert.ok(c.hold > 5, `clip misses the picture: ${tag}`);
  }
  d.extra.parts.forEach((q, i) => {
    const p = d.parts[i], at = `${tag} ${p.name}`;
    assert.ok(q.ok, `invalid solid: ${at}`);
    assert.equal(openEdges(p.body), 0, `leaky mesh: ${at}`);
    if (p.accent) assert.equal(openEdges(p.accent), 0, `leaky ornament: ${at}`);
    assert.equal(q.pieces, 1, `${q.pieces} loose pieces: ${at}`);
    assert.ok(q.clash < 0.05, `ornament overlaps body by ${q.clash}: ${at}`);
    assert.ok(q.blocked < 0.05, `picture is blocked by ${q.blocked} mm3: ${at}`);
    assert.ok(Math.abs(q.box.min[2]) < 0.01, `not flat on the bed: ${at}`);
    const c = p.place;
    if (!d.warnings.some(w => /too big|bigger than/.test(w))) assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= BED.x && c.y + c.h <= BED.y, `off the plate: ${at}`);
  });
  return d;
}
