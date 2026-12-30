import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { check } from './check.js';
import { build } from './setup.js';
import { build3MF, buildSTL } from '../src/export.js';

const vol = o => build({ corner: 'none', pattern: 'none', accent: false, ...o }, r => r.parts[0].body.volume()).extra;

test('every hanger really cuts or adds material on a standard frame', () => {
  const plain = vol({ hang: 'none' });
  for (const hang of ['keyhole', 'sawtooth', 'peg', 'hole', 'dring', 'magnets']) {
    const d = check({ hang }); assert.ok(d.info.hangOK, hang); assert.deepEqual(d.warnings, [], hang);
    assert.ok(vol({ hang }) < plain - 20, hang);
  }
  assert.ok(vol({ hang: 'loop' }) > plain + 100);
});
test('rounded picture corners never break through', () => { for (const outerRadius of [5, 20, 60, 500]) for (const openingRadius of [0, 20, 500]) check({ outerRadius, openingRadius }); });
test('tiny, huge and silly sizes', () => {
  for (const o of [{ w: 50, h: 50, face: 15, corner: 'none', patternSize: 6 }, { w: 30, h: 40, face: 10 }, { w: 406, h: 508 }, { w: 279, h: 356 }, { w: 250, h: 600 }, { w: 210, h: 297 }, { w: 100, h: 300, shape: 'heart' }, { w: 300, h: 60, shape: 'oval' }, { w: 300, h: 60, shape: 'arch' }, { w: 127, h: 178, face: 6 }, { w: 127, h: 178, depth: 4 }, { w: 127, h: 178, lip: 15 }]) check(o);
});
test('oversized frames split into pieces that fit', () => {
  const d = check({ w: 406, h: 508 });
  assert.equal(d.parts.filter(p => p.kind === 'frame').length, 4);
  assert.equal(d.parts.filter(p => p.kind === 'lock').length, 4);
  assert.equal(check({ w: 406, h: 508, join: 'key' }).parts.filter(p => p.kind === 'key').length, 4);
});
test('too shallow a frame is deepened, with a warning', () => { const d = check({ depth: 5 }); assert.ok(d.info.resolved.depth > 9); assert.match(d.warnings.join(), /depth raised/); });
test('3MF holds named two-colour parts, inside the bed', () => {
  const d = build({ stand: true }), z = unzipSync(build3MF(d, { bodyColor: '#112233', accentColor: '#445566', plate: 0 }));
  const m = strFromU8(z['3D/3dmodel.model']), c = strFromU8(z['Metadata/model_settings.config']);
  assert.match(m, /unit="millimeter"/); assert.match(m, /#112233FF/); assert.match(c, /Frame ornament"\/><metadata key="matrix"[^>]*><metadata key="extruder" value="2"/);
  assert.doesNotMatch(m, /NaN|undefined|Infinity/);
  const objs = Object.fromEntries([...m.matchAll(/<object id="(\d+)"[^>]*>(.*?)<\/object>/g)].map(q => [q[1], q[2]]));
  for (const it of m.matchAll(/<item objectid="(\d+)" transform="([^"]+)"/g)) {
    const t = it[2].split(' ').map(Number);
    for (const c of objs[it[1]].matchAll(/objectid="(\d+)"/g)) for (const v of objs[c[1]].matchAll(/x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)) {
      const [x, y, z] = v.slice(1).map(Number), X = x * t[0] + y * t[3] + t[9], Y = x * t[1] + y * t[4] + t[10];
      assert.ok(X >= 0 && X <= 340 && Y >= 0 && Y <= 320 && z + t[11] >= -0.001);
    }
  }
});
test('STL is well formed', () => { const m = build().parts[0].body, s = buildSTL(m); assert.equal(s.length, 84 + (m.tri.length / 3) * 50); });
test('twist brackets lock, release and stay clear of hangers on common frames', () => {
  for (const o of [{}, { shape: 'oval' }, { shape: 'heart', w: 150, h: 140 }, { shape: 'arch' }, { w: 279, h: 356 }, { w: 54, h: 86, face: 18, cornerSize: 12, hang: 'sawtooth' }, { hang: 'dring' }, { hang: 'magnets' }]) {
    const d = check(o);
    assert.ok(d.parts.filter(p => p.kind === 'latch').length >= 4, JSON.stringify(o));
    assert.ok(d.info.hangOK && !d.warnings.length, JSON.stringify(o) + d.warnings.join());
  }
});
test('clips replace the backing and fit every common frame', () => {
  for (const o of [{}, { shape: 'oval' }, { shape: 'heart', w: 150, h: 140 }, { shape: 'circle' }, { w: 279, h: 356 }, { w: 54, h: 86, face: 16, cornerSize: 12, hang: 'sawtooth' }, { hang: 'dring' }, { hang: 'magnets' }]) {
    const d = check({ ...o, hold: 'clips' }), clips = d.parts.filter(p => p.kind === 'clip');
    assert.ok(clips.length >= 4, `${clips.length} clips: ${JSON.stringify(o)}`);
    assert.ok(!d.parts.some(p => p.kind === 'panel')); assert.ok(d.info.hangOK, JSON.stringify(o));
    assert.ok(!d.warnings.some(w => /clip/.test(w)), d.warnings.join());
  }
  assert.match(check({ face: 8, hang: 'none', hold: 'clips' }).warnings.join(), /too slim for push-in clips/);
});
