import test from 'node:test';
import assert from 'node:assert/strict';
import { check } from './check.js';
import { build } from './setup.js';

test('lettering changes the model in every font and style', () => {
  for (const font of ['cinzel', 'playfair', 'oswald', 'dancing']) for (const textStyle of ['raised', 'engraved', 'inlay']) {
    const a = check({ font, textStyle, text: 'Smith & Co', pattern: 'none' }), b = build({ pattern: 'none' });
    const n = d => d.parts[0].body.tri.length + d.parts[0].accent.tri.length;
    assert.ok(n(a) > n(b) + 100, font + textStyle);
  }
  assert.match(check({ text: 'far too long to ever fit along the bottom of this frame' }).warnings.join(), /Lettering is left out/);
});
