import { buildFrame, createArena } from './geometry.js';

export function createEngine(wasm, fonts) {
  const arena = createArena(wasm);
  const data = m => { const g = m.getMesh(); return { pos: g.vertProperties.slice(), tri: g.triVerts.slice() }; };
  return function run(params, inspect) {
    try {
      const d = buildFrame(wasm, arena, params, fonts);
      const extra = inspect?.(d);
      return { ...d, extra, parts: d.parts.map(p => ({ ...p, body: data(p.body), accent: p.accent && data(p.accent) })) };
    } finally { arena.free(); }
  };
}
