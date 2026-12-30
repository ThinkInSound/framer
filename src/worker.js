import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { parse } from 'opentype.js';
import { createEngine } from './engine.js';
import { FONTS } from './defaults.js';

const ready = (async () => {
  const wasm = await Module({ locateFile: () => wasmUrl });
  wasm.setup();
  const fonts = {};
  await Promise.all(Object.keys(FONTS).map(async f => {
    const r = await fetch(new URL(`fonts/${f}.woff`, self.name));
    if (r.ok) fonts[f] = parse(await r.arrayBuffer());
  }));
  return createEngine(wasm, fonts);
})();

self.onmessage = async ({ data: { id, params } }) => {
  try {
    const design = (await ready)(params);
    const buffers = design.parts.flatMap(p => [p.body, p.accent].filter(Boolean).flatMap(m => [m.pos.buffer, m.tri.buffer]));
    self.postMessage({ id, design }, buffers);
  } catch (e) {
    console.error(e);
    self.postMessage({ id, error: String(e?.message ?? e) });
  }
};
