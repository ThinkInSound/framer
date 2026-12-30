import Module from 'manifold-3d';
import { readFileSync } from 'node:fs';
import * as ot from 'opentype.js';
import { createEngine } from '../src/engine.js';
import { DEFAULTS, FONTS } from '../src/defaults.js';

const parse = ot.parse ?? ot.default.parse;
export const wasm = await Module(); wasm.setup();
const fonts = {};
for (const f of Object.keys(FONTS)) {
  const b = readFileSync(new URL(`../public/fonts/${f}.woff`, import.meta.url));
  fonts[f] = parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}
const run = createEngine(wasm, fonts);
export const build = (o = {}, inspect) => run({ ...DEFAULTS, ...o }, inspect);

// Independent watertightness check: every directed edge has exactly one partner.
export function openEdges({ tri }) {
  const e = new Map();
  for (let i = 0; i < tri.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = tri[i + k], b = tri[i + (k + 1) % 3], key = a < b ? a * 1e7 + b : b * 1e7 + a;
    e.set(key, (e.get(key) || 0) + (a < b ? 1 : -1));
  }
  let bad = 0; for (const v of e.values()) if (v) bad++;
  return bad;
}
