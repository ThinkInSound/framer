import './style.css';
import { DEFAULTS, FONTS, HOLD, JOIN } from './defaults.js';
import { PATTERNS, PROFILES, CORNERS } from './ornaments.js';
import { makeOutline, clipLeft } from './shapes.js';
import { build3MF, buildSTLZip, buildTemplateSVG } from './export.js';
import { createViewer } from './viewer.js';

const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('framer.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('framer.' + k, JSON.stringify(v)); return true; } catch { return false; } },
};
// Designs saved before `hold` existed used two switches instead.
const dated = o => ('panel' in o && !('hold' in o) ? { ...o, hold: o.panel ? 'panel' : o.nubs ? 'ridges' : 'none' } : o);
const known = o => Object.fromEntries(Object.entries(dated(o)).filter(([k, v]) => k in DEFAULTS && typeof v === typeof DEFAULTS[k]));

let state = { ...DEFAULTS, ...known(store.get('current', {})) };
let unit = store.get('unit', 'mm');
let design = null, stale = true;

// ---------- option lists ----------
const SHAPES = { rect: 'Rectangle', oval: 'Oval', circle: 'Circle', arch: 'Arch', gothic: 'Gothic arch', hexagon: 'Hexagon', octagon: 'Octagon', heart: 'Heart' };
const SIZES = [['4 × 6 in', 101.6, 152.4], ['5 × 7 in', 127, 177.8], ['8 × 10 in', 203.2, 254], ['8.5 × 11 in', 215.9, 279.4], ['11 × 14 in', 279.4, 355.6], ['Square 6 in', 152.4, 152.4], ['Instax Mini', 54, 86], ['A6', 105, 148], ['A5', 148, 210], ['A4', 210, 297]];
const HANG = { keyhole: 'Keyhole slot', sawtooth: 'Sawtooth hanger', peg: 'Nail pocket', hole: 'Hang hole, right through', loop: 'Loop on top', dring: 'Screw holes for D-rings and wire', magnets: 'Magnet pockets', none: 'Flat back, for adhesive strips' };
const EDGE = { plain: 'Straight', scallop: 'Scalloped', wave: 'Wavy', points: 'Pointed' };
const STYLE = { raised: 'Raised', engraved: 'Engraved', inlay: 'Flush inlay' };
const labels = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.label]));
const off = { hang: 'keyhole', hangCount: 1, pattern: 'none', corner: 'none', text: '', edge: 'plain', outerRadius: 0, openingRadius: 0, patternStyle: 'raised', patternPos: 0.5 };
const STARTERS = {
  'Greek key': { ...off, shape: 'rect', profile: 'channel', face: 27, depth: 17, drop: 3, pattern: 'greek', patternSize: 11, patternHeight: 1.2, corner: 'rosetteBlock', cornerSize: 21, bodyColor: '#2F4A43', accentColor: '#D9A441' },
  'Plain gallery': { ...off, hang: 'sawtooth', shape: 'rect', profile: 'flat', face: 18, depth: 20, bodyColor: '#23262A', accentColor: '#8A8F94' },
  'Laurel oval': { ...off, shape: 'oval', profile: 'ogee', face: 28, depth: 18, drop: 5, pattern: 'laurel', patternSize: 13, patternHeight: 2, bodyColor: '#F1EADB', accentColor: '#B08A3C' },
  'Rope': { ...off, shape: 'rect', profile: 'round', face: 24, depth: 17, drop: 4, outerRadius: 10, pattern: 'rope', patternSize: 9, patternHeight: 2.4, bodyColor: '#7A4B2A', accentColor: '#D8C3A0' },
  'Scalloped': { ...off, shape: 'rect', profile: 'bevelIn', face: 24, depth: 17, drop: 4, edge: 'scallop', edgeAmp: 5, edgePitch: 22, pattern: 'beads', patternSize: 5, patternHeight: 2, patternPos: 0.72, bodyColor: '#C9788A', accentColor: '#FBEFE6' },
  'Gothic vine': { ...off, shape: 'gothic', profile: 'steps', face: 28, depth: 18, drop: 5, pattern: 'vine', patternSize: 13, patternHeight: 1.4, bodyColor: '#4A4F57', accentColor: '#A9B8A0' },
};

// ---------- little pictures for the pickers, drawn from the real geometry ----------
const pathOf = pts => 'M' + pts.map(q => q.map(v => v.toFixed(2)).join(' ')).join('L') + 'Z';
const svg = (box, body) => `<svg viewBox="${box}" aria-hidden="true">${body}</svg>`;
function clean(loop, half) {
  if (!half) return loop;
  const l = clipLeft(loop);
  return [...l, ...l.map(q => [-q[0], q[1]]).reverse()];
}
const pics = {
  shape: k => {
    const s = makeOutline({ ...DEFAULTS, shape: k, edge: 'plain', face: 7, lip: 1 }, k === 'circle' ? 13 : 11, k === 'heart' ? 11 : 13);
    const f = l => pathOf(clean(l, s.half).map(q => [q[0], -q[1]]));
    return svg('-21 -21 42 42', `<path fill-rule="evenodd" d="${f(s.Q)}${f(s.P)}"/>`);
  },
  profile: k => svg('-1 -1 32 19', `<path d="${pathOf([[0, 17], ...PROFILES[k].pts(27).map(([t, f]) => [t * 30, 9 - 8 * f]), [30, 17]])}"/>`),
  pattern: k => {
    const p = PATTERNS[k];
    if (k === 'none') return svg('0 0 60 20', '<path d="M4 10H56" stroke="currentColor" stroke-width="1"/>');
    const n = Math.ceil(3.6 / p.pitch); let b = '';
    for (let i = 0; i < n; i++) {
      if (p.flat) for (const f of p.flat()) b += `<path d="${pathOf(f.map(q => [q[0] + i * p.pitch, -q[1]]))}"/>`;
      else for (const e of p.solid()) {
        const t = `translate(${e.x + i * p.pitch} ${-e.y}) rotate(${-((e.rot ?? 0) * 180) / Math.PI})`;
        b += e.stud ? `<path transform="${t}" d="M-.5-.5H.5V.5H-.5Z"/>` : `<ellipse transform="${t}" rx="${e.a / 2 - 0.02}" ry="${e.b / 2 - 0.02}"/>`;
      }
    }
    return svg('0 -0.62 3.5 1.24', b);
  },
  corner: k => {
    const c = CORNERS[k];
    if (k === 'none') return svg('0 0 20 20', '<path d="M4 16V4H16" fill="none" stroke="currentColor"/>');
    const q = c.scale ?? 1; let b = c.block ? '<path d="M-.5-.5H.5V.5H-.5Z" opacity=".35"/>' : '';
    for (const f of c.flat?.() ?? []) b += `<path d="${pathOf(f)}"/>`;
    for (const e of c.solid?.() ?? []) b += `<ellipse transform="rotate(-45) scale(${q}) translate(${e.x} ${-e.y}) rotate(${-((e.rot ?? 0) * 180) / Math.PI})" rx="${e.a / 2 - 0.015}" ry="${e.b / 2 - 0.015}"/>`;
    return svg('-.7 -.7 1.4 1.4', b);
  },
};

// ---------- controls ----------
const updaters = [];
let nextId = 0;
const uid = () => 'c' + nextId++;
const when = (node, show) => { if (show) updaters.push(() => { node.hidden = !show(state); }); return node; };
const change = patch => { Object.assign(state, patch); refresh(); };

function slider(key, label, min, max, step, o = {}) {
  const id = uid(), len = o.len, f = () => (len && unit === 'in' ? 25.4 : 1), k = o.scale ?? 1;
  const range = el('input', { type: 'range', id }), box = el('input', { type: 'number', ariaLabel: label });
  const u = el('span', { className: 'unit' });
  const show = v => +(v * k / f()).toFixed(f() === 1 ? 2 : 3);
  const set = v => { if (Number.isFinite(v)) change({ [key]: Math.min(max, Math.max(min, v)) }); };
  range.oninput = () => set((range.value * f()) / k);
  box.onchange = () => { box.value === '' ? refresh() : set((box.value * f()) / k); };
  updaters.push(() => {
    for (const n of [range, box]) { n.min = show(min); n.max = show(max); n.step = f() === 1 ? step * k : 'any'; }
    range.value = show(state[key]);
    if (document.activeElement !== box) box.value = show(state[key]);
    u.textContent = o.unit ?? (f() === 1 ? 'mm' : 'in');
  });
  return when(el('div', { className: 'row' }, el('label', { htmlFor: id, textContent: label }), el('div', { className: 'slide' }, range, box, u)), o.show);
}
function select(key, label, options, show) {
  const id = uid(), s = el('select', { id }, ...Object.entries(options).map(([v, t]) => el('option', { value: v, textContent: t })));
  s.onchange = () => change({ [key]: typeof DEFAULTS[key] === 'number' ? +s.value : s.value });
  updaters.push(() => { s.value = state[key]; });
  return when(el('div', { className: 'row' }, el('label', { htmlFor: id, textContent: label }), s), show);
}
function picker(key, label, options, show) {
  const buttons = Object.entries(options).map(([v, t]) => {
    const b = el('button', { type: 'button', title: t, ariaLabel: t, onclick: () => change({ [key]: v }) });
    b.innerHTML = pics[key](v); b.append(el('span', { textContent: t })); b.dataset.v = v; return b;
  });
  updaters.push(() => buttons.forEach(b => b.setAttribute('aria-pressed', b.dataset.v === state[key])));
  return when(el('div', { className: `picker ${key}`, role: 'group', ariaLabel: label }, ...buttons), show);
}
function toggle(key, label, show) {
  const c = el('input', { type: 'checkbox', onchange: () => change({ [key]: c.checked }) });
  updaters.push(() => { c.checked = state[key]; });
  return when(el('label', { className: 'check' }, c, label), show);
}
function textbox(key, label, max) {
  const id = uid(), t = el('input', { id, type: 'text', maxLength: max, placeholder: 'e.g. Summer 2026', oninput: () => change({ [key]: t.value }) });
  updaters.push(() => { if (document.activeElement !== t) t.value = state[key]; });
  return el('div', { className: 'row' }, el('label', { htmlFor: id, textContent: label }), t);
}
function colour(key, label, show) {
  const id = uid(), c = el('input', { id, type: 'color', oninput: () => change({ [key]: c.value }) });
  updaters.push(() => { c.value = state[key]; });
  return when(el('div', { className: 'row inline' }, el('label', { htmlFor: id, textContent: label }), c), show);
}
const note = (text, show) => when(el('p', { className: 'note', textContent: text }), show);
const section = (title, open, ...kids) => el('details', { open }, el('summary', { textContent: title }), el('div', { className: 'body' }, ...kids));

function sizeControls() {
  const id = uid();
  const preset = el('select', { id }, el('option', { value: '', textContent: 'Custom size' }), ...SIZES.map(([t], i) => el('option', { value: i, textContent: t })));
  const near = (a, b) => Math.abs(a - b) < 0.35;
  preset.onchange = () => { if (preset.value === '') return; const [, a, b] = SIZES[preset.value]; change(state.w > state.h ? { w: b, h: a } : { w: a, h: b }); };
  updaters.push(() => { const i = SIZES.findIndex(([, a, b]) => (near(state.w, a) && near(state.h, b)) || (near(state.w, b) && near(state.h, a))); preset.value = i < 0 ? '' : i; });
  const swap = when(el('button', { type: 'button', className: 'small', textContent: 'Turn sideways', onclick: () => change({ w: state.h, h: state.w }) }), s => s.shape !== 'circle');
  const mm = el('button', { type: 'button', textContent: 'mm' }), inch = el('button', { type: 'button', textContent: 'in' });
  for (const [b, u] of [[mm, 'mm'], [inch, 'in']]) { b.onclick = () => { unit = u; store.set('unit', u); refresh(); }; updaters.push(() => b.setAttribute('aria-pressed', unit === u)); }
  return [
    el('div', { className: 'row' }, el('label', { htmlFor: id, textContent: 'Picture size' }), preset),
    slider('w', 'Width', 30, 600, 0.5, { len: true }), slider('h', 'Height', 30, 600, 0.5, { len: true, show: s => s.shape !== 'circle' }),
    el('div', { className: 'split' }, swap, el('div', { className: 'seg', role: 'group', ariaLabel: 'Units' }, mm, inch)),
  ];
}

function savedDesigns() {
  const name = el('input', { type: 'text', placeholder: 'Name this design', ariaLabel: 'Design name', maxLength: 40 }), list = el('ul', { className: 'saved' });
  const draw = () => {
    const all = store.get('saved', {});
    list.replaceChildren(...Object.keys(all).map(k => el('li', {},
      el('button', { type: 'button', className: 'open', textContent: k, onclick: () => { state = { ...DEFAULTS, ...known(all[k]) }; name.value = k; refresh(); } }),
      el('button', { type: 'button', className: 'small', textContent: 'Delete', ariaLabel: `Delete ${k}`, onclick: () => { if (confirm(`Delete the saved design "${k}"?`)) { delete all[k]; store.set('saved', all); draw(); } } }))));
  };
  const save = () => {
    const k = name.value.trim(); if (!k) return name.focus();
    const all = store.get('saved', {});
    if (all[k] && !confirm(`Replace the saved design "${k}"?`)) return;
    if (!store.set('saved', { ...all, [k]: state })) alert('This browser refused to save the design.');
    draw();
  };
  name.onkeydown = e => { if (e.key === 'Enter') save(); };
  draw();
  return [el('div', { className: 'split' }, name, el('button', { type: 'button', className: 'small', textContent: 'Save', onclick: save })), list];
}

const hasPattern = s => s.pattern !== 'none', hasCorner = s => s.corner !== 'none', hasText = s => !!s.text.trim();
$('#controls').append(
  section('Start from', true, el('div', { className: 'starters' }, ...Object.entries(STARTERS).map(([k, v]) => {
    const b = el('button', { type: 'button', textContent: k, onclick: () => change(v) });
    b.style.setProperty('--a', v.bodyColor); b.style.setProperty('--b', v.accentColor); return b;
  }))),
  section('Picture and shape', true, picker('shape', 'Shape', SHAPES), ...sizeControls(),
    note('Your picture and glass need cutting to this shape. Download the cutting guide below.', s => s.shape !== 'rect')),
  section('Frame', true,
    slider('face', 'Frame width', 6, 70, 0.5), slider('depth', 'Frame depth, front to back', 8, 45, 0.5),
    picker('profile', 'Moulding profile', labels(PROFILES)), slider('drop', 'Profile relief', 0.5, 12, 0.5, { show: s => s.profile !== 'flat' }),
    slider('outerRadius', 'Outer corner radius', 0, 60, 1, { show: s => s.shape === 'rect' }), slider('openingRadius', 'Opening corner radius', 0, 60, 1, { show: s => s.shape === 'rect' }),
    select('edge', 'Outer edge', EDGE), slider('edgeAmp', 'Edge size', 1, 15, 0.5, { show: s => s.edge !== 'plain' }), slider('edgePitch', 'Edge spacing', 6, 60, 1, { show: s => s.edge !== 'plain' })),
  section('Border pattern', true, picker('pattern', 'Border pattern', labels(PATTERNS)),
    select('patternStyle', 'Style', STYLE, hasPattern), slider('patternSize', 'Pattern size', 3, 40, 0.5, { show: hasPattern }), slider('patternHeight', 'Height or depth', 0.4, 5, 0.1, { show: hasPattern }),
    slider('patternPos', 'Position, inner to outer', 0, 1, 0.01, { show: hasPattern, unit: '%', scale: 100 }), slider('patternGap', 'Spacing', 1, 3, 0.05, { show: s => hasPattern(s) && !PATTERNS[s.pattern].whole, unit: '×' })),
  section('Corner ornaments', false, picker('corner', 'Corner ornament', labels(CORNERS)), slider('cornerSize', 'Size', 6, 60, 0.5, { show: hasCorner }), slider('cornerHeight', 'Height', 0.4, 5, 0.1, { show: hasCorner })),
  section('Lettering', false, textbox('text', 'Text on the frame', 60), select('font', 'Font', FONTS, hasText), select('textPos', 'Position', { bottom: 'Bottom', top: 'Top' }, hasText), select('textStyle', 'Style', STYLE, hasText),
    slider('textSize', 'Letter height', 3, 30, 0.5, { show: hasText }), slider('textHeight', 'Height or depth', 0.4, 4, 0.1, { show: hasText })),
  section('Hanging and standing', true, select('hang', 'Hang with', HANG), select('hangCount', 'How many', { 1: 'One, centred', 2: 'Two, spread apart' }, s => ['keyhole', 'sawtooth', 'peg', 'hole', 'loop'].includes(s.hang)),
    slider('nailHead', 'Nail or screw head diameter', 4, 14, 0.5, { show: s => ['keyhole', 'peg'].includes(s.hang) }), slider('nailShank', 'Nail or screw shank diameter', 1.5, 8, 0.5, { show: s => ['keyhole', 'hole', 'loop'].includes(s.hang) }),
    slider('magnetD', 'Magnet diameter', 4, 25, 0.5, { show: s => s.hang === 'magnets' }), slider('magnetH', 'Magnet thickness', 1, 8, 0.5, { show: s => s.hang === 'magnets' }),
    toggle('stand', 'Add a pair of tabletop stand feet'), slider('standAngle', 'Lean back', 5, 25, 1, { show: s => s.stand, unit: '°' })),
  section('Holding the picture', true, select('hold', 'Hold it in with', HOLD), slider('glass', 'Glass or acrylic thickness', 0, 6, 0.1), slider('photo', 'Picture and mat thickness', 0.2, 8, 0.1), slider('backing', 'Backing thickness', 1, 6, 0.2, { show: s => !['clips', 'twist'].includes(s.hold) }),
    slider('lip', 'Lip over the picture edge', 2, 15, 0.5), slider('clearance', 'Gap around the picture', 0.2, 2, 0.1),
    toggle('chamferLip', 'Slope the lip so it prints without supports')),
  section('Colours', false, toggle('accent', 'Ornament in a second colour (AMS)'), colour('bodyColor', 'Frame'), colour('accentColor', 'Ornament', s => s.accent)),
  section('Splitting for the bed', false, select('split', 'Split the frame', { auto: 'Only if it is too big', none: 'Never', two: 'Always in two', four: 'Always in four' }), select('join', 'Join the pieces with', JOIN, s => s.split !== 'none')),
  section('Saved designs', false, ...savedDesigns(), el('button', { type: 'button', className: 'small', textContent: 'Reset everything', onclick: () => { if (confirm('Reset all options to the starting design?')) { state = { ...DEFAULTS }; refresh(); } } })),
);

// ---------- building ----------
const viewer = createViewer($('#canvas'));
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module', name: document.baseURI });
let job = 0, busy = false, queued = null, timer = 0, lastShape = '';
const COLOURS = ['bodyColor', 'accentColor'];

function refresh() {
  updaters.forEach(u => u());
  store.set('current', state);
  viewer.setColors(state.bodyColor, state.accent ? state.accentColor : state.bodyColor);
  const key = JSON.stringify(Object.fromEntries(Object.entries(state).filter(([k]) => !COLOURS.includes(k))));
  if (key === lastShape) return;
  lastShape = key; stale = true; document.body.classList.add('busy');
  clearTimeout(timer); timer = setTimeout(() => { queued = { ...state }; pump(); }, 120);
}
function pump() {
  if (busy || !queued) return;
  busy = true; worker.postMessage({ id: ++job, params: queued }); queued = null;
}
worker.onmessage = ({ data }) => {
  busy = false;
  if (data.error) { design = null; showMessages([`This combination could not be built (${data.error}). Change the last option you touched.`]); drawFooter(); }
  else { design = data.design; viewer.setDesign(design); showMessages(design.warnings, design.notes); }
  stale = !!queued || JSON.stringify(Object.fromEntries(Object.entries(state).filter(([k]) => !COLOURS.includes(k)))) !== lastShape;
  if (queued) pump(); else { stale = false; document.body.classList.remove('busy'); }
  drawFooter();
};
worker.onerror = e => { busy = false; document.body.classList.remove('busy'); showMessages(['The geometry engine failed to start. Reload the page. ' + (e.message || '')]); };

function showMessages(warnings, notes = []) {
  $('#messages').replaceChildren(...warnings.map(t => el('p', { className: 'warn', textContent: t })), ...notes.map(t => el('p', { textContent: t })));
}

const size = v => (unit === 'in' ? (v / 25.4).toFixed(2) : Math.round(v * 10) / 10);
function save(bytes, name, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type })), a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function drawFooter() {
  const stats = $('#stats'), dl = $('#downloads');
  stats.replaceChildren(); dl.replaceChildren();
  if (!design) return;
  const i = design.info, base = `frame-${state.shape}-${Math.round(state.w)}x${Math.round(i.resolved.h)}`;
  const grams = i.volume * 1.24 * 0.42; // matches Bambu Studio slices at 15% infill, 2 walls
  for (const [k, v] of [['Outside', `${size(i.width)} × ${size(i.height)} × ${size(i.depth)} ${unit}`], ['Plates', design.plates], ['PLA, roughly', `${Math.round(grams / 5) * 5} g`]]) stats.append(el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v })));
  const button = (text, fn, main) => { const b = el('button', { type: 'button', className: main ? 'main' : '', textContent: text, onclick: fn }); b.disabled = stale; return b; };
  const mf = plate => () => save(build3MF(design, { title: base, bodyColor: state.bodyColor, accentColor: state.accentColor, plate }), plate === null || design.plates === 1 ? `${base}.3mf` : `${base}-plate-${plate + 1}.3mf`, 'model/3mf');
  if (design.plates === 1) dl.append(button('Download 3MF', mf(0), true));
  else for (let p = 0; p < design.plates; p++) dl.append(button(`3MF plate ${p + 1}`, mf(p), true));
  dl.append(button('STL files', () => save(buildSTLZip(design), `${base}-stl.zip`, 'application/zip')));
  if (state.shape !== 'rect') dl.append(button('Cutting guide', () => save(buildTemplateSVG(design, i.resolved.clearance), `${base}-cutting-guide.svg`, 'image/svg+xml')));
}
updaters.push(drawFooter);

document.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => {
  document.querySelectorAll('[data-view]').forEach(q => q.setAttribute('aria-pressed', q === b)); viewer.setView(b.dataset.view);
}; });
$('#photo').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { await viewer.setPhoto(f); } catch { alert('That file could not be opened as a picture.'); }
};
refresh();
