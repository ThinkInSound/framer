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
    return { more: extra?.(r), clips, parts: r.parts.map(q => {
      const all = q.accent ? q.body.add(q.accent) : q.body;
      return { ok: q.body.status() === 'NoError' && (!q.accent || q.accent.status() === 'NoError'), pieces: all.decompose().filter(m => m.volume() > 0.01).length,
        clash: q.accent ? q.body.intersect(q.accent).volume() : 0, box: all.boundingBox(), kind: q.kind,
        // the stack of glass, picture and backing must drop in behind the lip
        blocked: q.kind === 'frame' && r.info.resolved.shape === 'rect' ? q.body.intersect(wasm.Manifold.cube([w, h, r.info.rabbet - r.info.nubH - 0.02], true).translate([0, 0, r.info.nubH + (r.info.rabbet - r.info.nubH) / 2])).volume() : 0 };
    }) };
  });
  const tag = JSON.stringify(o);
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
