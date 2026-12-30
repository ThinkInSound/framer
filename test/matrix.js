import test from 'node:test';
import assert from 'node:assert/strict';
import { check } from './check.js';
import { PATTERNS, PROFILES, CORNERS } from '../src/ornaments.js';

// Walks every profile, pattern, corner, hanger, edge and style on each shape.
export function matrix(shape, half) {
  const pats = Object.keys(PATTERNS), profs = Object.keys(PROFILES), cors = Object.keys(CORNERS);
  const hangs = ['none', 'keyhole', 'sawtooth', 'peg', 'hole', 'dring', 'magnets', 'loop'], edges = ['plain', 'scallop', 'wave', 'points'], styles = ['raised', 'engraved', 'inlay'];
  test(`${shape}: all options, half ${half + 1}`, () => {
    for (let i = half; i < 39; i += 2) {
      const o = { shape, w: 150, h: 200, pattern: pats[i % pats.length], profile: profs[i % profs.length], corner: cors[i % cors.length], hang: hangs[i % hangs.length], edge: edges[(i >> 1) % 4], patternStyle: styles[i % 3],
        accent: i % 4 !== 0, hold: ['twist', 'panel', 'clips', 'twist', 'ridges', 'twist', 'none'][(i >> 1) % 7], join: i % 3 ? 'twist' : 'key', hangCount: 1 + (i % 2), text: i % 5 === 0 ? 'Est. 2026' : '', textPos: i % 10 ? 'top' : 'bottom', textStyle: styles[(i + 1) % 3], outerRadius: i % 3 ? 0 : 12, openingRadius: i % 4 ? 0 : 10, chamferLip: i % 7 !== 0, split: ['auto', 'auto', 'two', 'auto', 'four'][i % 5] };
      const d = check(o);
      if (o.pattern !== 'none') assert.ok(!d.warnings.some(w => /pattern does not fit/.test(w)), `no pattern: ${JSON.stringify(o)}`);
    }
  });
}
